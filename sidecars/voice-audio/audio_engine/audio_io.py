"""Validated WAV input/output helpers."""

from dataclasses import dataclass
from pathlib import Path

import numpy as np
import soundfile as sf


SUPPORTED_SUBTYPES = {"PCM_16", "PCM_24"}


@dataclass(frozen=True)
class AudioBuffer:
    samples: np.ndarray
    sample_rate: int
    subtype: str


def read_wav(path: str | Path) -> AudioBuffer:
    source = Path(path)
    if not source.is_file():
        raise FileNotFoundError(f"Audio file does not exist: {source}")
    if source.suffix.lower() != ".wav":
        raise ValueError("Only WAV input files are supported.")

    try:
        info = sf.info(str(source))
    except RuntimeError as exc:
        raise ValueError(f"Unable to read WAV metadata: {exc}") from exc

    if info.format != "WAV":
        raise ValueError("Input must be a WAV file.")
    if info.subtype not in SUPPORTED_SUBTYPES:
        raise ValueError(
            f"Unsupported WAV subtype {info.subtype!r}; use PCM_16 or PCM_24."
        )
    if info.channels not in (1, 2):
        raise ValueError("Only mono and stereo WAV files are supported.")
    if info.frames <= 0 or info.samplerate <= 0:
        raise ValueError("WAV file must contain audio frames and a valid sample rate.")

    try:
        samples, sample_rate = sf.read(
            str(source), dtype="float64", always_2d=True
        )
    except RuntimeError as exc:
        raise ValueError(f"Unable to decode WAV audio: {exc}") from exc

    if not np.isfinite(samples).all():
        raise ValueError("WAV audio contains non-finite sample values.")
    return AudioBuffer(samples=samples, sample_rate=sample_rate, subtype=info.subtype)


def validate_samples(samples: np.ndarray, sample_rate: int) -> np.ndarray:
    array = np.asarray(samples, dtype=np.float64)
    if array.ndim == 1:
        array = array[:, np.newaxis]
    if array.ndim != 2 or array.shape[1] not in (1, 2):
        raise ValueError("Audio samples must be mono or stereo (frames x channels).")
    if array.shape[0] == 0:
        raise ValueError("Audio samples cannot be empty.")
    if not isinstance(sample_rate, (int, np.integer)) or sample_rate <= 0:
        raise ValueError("Sample rate must be a positive integer.")
    if not np.isfinite(array).all():
        raise ValueError("Audio samples must contain only finite values.")
    return array


def write_wav(
    path: str | Path,
    samples: np.ndarray,
    sample_rate: int,
    subtype: str = "PCM_16",
) -> Path:
    destination = Path(path)
    if destination.suffix.lower() != ".wav":
        raise ValueError("Output filename must use the .wav extension.")
    if subtype not in SUPPORTED_SUBTYPES:
        raise ValueError("Output subtype must be PCM_16 or PCM_24.")
    array = validate_samples(samples, sample_rate)
    if np.max(np.abs(array)) > 1.0:
        raise ValueError("Audio would clip when written as PCM; reduce its level first.")
    destination.parent.mkdir(parents=True, exist_ok=True)
    try:
        sf.write(
            str(destination),
            array,
            int(sample_rate),
            format="WAV",
            subtype=subtype,
        )
    except (OSError, RuntimeError) as exc:
        raise OSError(f"Unable to write WAV file {destination}: {exc}") from exc
    return destination
