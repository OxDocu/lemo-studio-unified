"""Opt-in spectral-gate noise reduction for audio with detected quiet sections."""

import numpy as np
from scipy import ndimage, signal

from .audio_io import validate_samples


_FRAME_SIZE = 2048
_HOP_SIZE = 512
_MIN_QUIET_SECONDS = 0.15
_MIN_QUIET_FRAMES = 4


def _quiet_segments(mask: np.ndarray, frame_step_seconds: float) -> list[dict]:
    padded = np.concatenate(([False], mask, [False]))
    changes = np.diff(padded.astype(np.int8))
    starts = np.flatnonzero(changes == 1)
    ends = np.flatnonzero(changes == -1)
    return [
        {
            "start_seconds": float(start * frame_step_seconds),
            "end_seconds": float(end * frame_step_seconds),
            "duration_seconds": float((end - start) * frame_step_seconds),
        }
        for start, end in zip(starts, ends)
    ]


def _analyze_quiet_frames(
    samples: np.ndarray, sample_rate: int
) -> tuple[np.ndarray, list[np.ndarray], np.ndarray, np.ndarray, dict]:
    if sample_rate < 8000:
        raise ValueError("Noise Reduction requires a sample rate of at least 8 kHz.")
    if samples.shape[0] < 256:
        raise ValueError("Audio is too short for reliable noise-profile estimation.")

    frame_size = min(_FRAME_SIZE, samples.shape[0])
    hop_size = min(_HOP_SIZE, max(1, frame_size // 4))
    spectra = []
    frequencies = None
    for channel in range(samples.shape[1]):
        frequencies, _, spectrum = signal.stft(
            samples[:, channel],
            fs=sample_rate,
            window="hann",
            nperseg=frame_size,
            noverlap=frame_size - hop_size,
            boundary="zeros",
            padded=True,
        )
        spectra.append(spectrum)
    power = np.abs(np.stack(spectra, axis=-1)) ** 2
    nyquist = sample_rate / 2.0
    usable_top = nyquist * 0.95
    bands = (
        (100.0, min(3500.0, usable_top)),
        (min(3500.0, usable_top * 0.8), usable_top),
    )
    band_levels = []
    band_thresholds = []
    for low, high in bands:
        selected = (frequencies >= low) & (frequencies <= high)
        if not np.any(selected):
            raise ValueError(
                f"Sample rate {sample_rate} Hz cannot support quiet detection "
                f"in the {low:g}-{high:g} Hz band."
            )
        band_power = np.mean(power[selected, :, :], axis=(0, 2))
        levels_db = 10.0 * np.log10(
            np.maximum(band_power, np.finfo(np.float64).tiny)
        )
        threshold_db = float(np.percentile(levels_db, 20.0) + 4.0)
        band_levels.append(levels_db)
        band_thresholds.append(threshold_db)

    combined_levels = np.mean(np.stack(band_levels, axis=0), axis=0)
    dynamic_range_db = float(
        np.percentile(combined_levels, 90.0)
        - np.percentile(combined_levels, 10.0)
    )
    if dynamic_range_db < 6.0:
        raise ValueError(
            "No reliable quiet sections detected: the recording does not have "
            "enough level contrast to estimate a noise-only profile."
        )

    quiet = np.logical_and.reduce(
        [
            band_levels[index] <= band_thresholds[index]
            for index in range(len(band_levels))
        ]
    )
    quiet = ndimage.median_filter(quiet.astype(np.uint8), size=3).astype(bool)
    quiet = ndimage.binary_closing(quiet, structure=np.ones(3, dtype=bool))
    frame_step_seconds = hop_size / sample_rate
    minimum_frames = max(
        _MIN_QUIET_FRAMES,
        int(np.ceil(_MIN_QUIET_SECONDS / frame_step_seconds)),
    )
    for segment in _quiet_segments(quiet, frame_step_seconds):
        start = int(round(segment["start_seconds"] / frame_step_seconds))
        end = int(round(segment["end_seconds"] / frame_step_seconds))
        if end - start < minimum_frames:
            quiet[start:end] = False

    if int(np.count_nonzero(quiet)) < _MIN_QUIET_FRAMES:
        raise ValueError(
            "No reliable quiet sections detected; provide audio containing "
            "at least 150 ms of automatically detectable quiet."
        )

    segments = _quiet_segments(quiet, frame_step_seconds)
    diagnostics = {
        "quiet_detection_method": (
            "Automatic low-energy detection in 100-3500 Hz and upper speech "
            "bands; per-band threshold is the 20th percentile plus 4 dB; "
            "segments shorter than 150 ms are excluded."
        ),
        "quiet_band_thresholds_dbfs": {
            f"{bands[index][0]:g}-{bands[index][1]:g} Hz": band_thresholds[index]
            for index in range(len(bands))
        },
        "frame_dynamic_range_db": dynamic_range_db,
        "quiet_frame_count": int(np.count_nonzero(quiet)),
        "quiet_segment_count": len(segments),
        "quiet_segments": segments,
        "frame_size": frame_size,
        "hop_size": hop_size,
    }
    return frequencies, spectra, power, quiet, diagnostics


def _apply_high_pass(
    samples: np.ndarray, sample_rate: int, cutoff_hz: float
) -> np.ndarray:
    sos = signal.butter(
        2, cutoff_hz, btype="highpass", fs=sample_rate, output="sos"
    )
    try:
        return signal.sosfiltfilt(sos, samples, axis=0)
    except ValueError as exc:
        raise ValueError(
            "Audio is too short for the requested zero-phase high-pass filter."
        ) from exc


def process_noise_reduction(
    samples: np.ndarray,
    sample_rate: int,
    intensity: float = 0.5,
    high_pass_hz: float | None = None,
) -> tuple[np.ndarray, dict]:
    """Reduce estimated noise and return measurements used by the render report."""
    array = validate_samples(samples, sample_rate)
    if not np.isfinite(intensity) or not 0.0 <= intensity <= 1.0:
        raise ValueError("Noise-reduction intensity must be between 0 and 1.")
    if high_pass_hz is not None:
        if (
            not np.isfinite(high_pass_hz)
            or high_pass_hz <= 0
            or high_pass_hz >= sample_rate / 2.0
        ):
            raise ValueError("High-pass cutoff must be positive and below Nyquist.")

    maximum_reduction_db = 12.0 * float(intensity)
    if maximum_reduction_db == 0.0:
        output = array.copy()
        if high_pass_hz is not None:
            output = _apply_high_pass(output, sample_rate, high_pass_hz)
        return output, {
            "intensity": float(intensity),
            "maximum_reduction_db": 0.0,
            "high_pass_hz": high_pass_hz,
            "quiet_frame_count": 0,
            "quiet_segment_count": 0,
            "quiet_segments": [],
            "quiet_detection_method": "Bypassed at zero intensity.",
        }

    frequencies, spectra, power, quiet, diagnostics = _analyze_quiet_frames(
        array, sample_rate
    )
    profile = np.percentile(power[:, quiet, :], 70.0, axis=1)
    profile = np.maximum(profile, np.finfo(np.float64).tiny)
    floor_gain = 10.0 ** (-maximum_reduction_db / 20.0)
    snr_db = 10.0 * np.log10(
        np.maximum(power, np.finfo(np.float64).tiny)
        / profile[:, np.newaxis, :]
    )
    knee = np.clip((snr_db - 2.0) / 6.0, 0.0, 1.0)
    knee = knee * knee * (3.0 - 2.0 * knee)
    spectral_gain = floor_gain + (1.0 - floor_gain) * knee
    spectral_gain = ndimage.gaussian_filter(
        spectral_gain, sigma=(1.0, 1.25, 0.0), mode="nearest"
    )
    quiet_weight = ndimage.gaussian_filter1d(
        quiet.astype(np.float64), sigma=1.25, mode="nearest"
    )
    gain = 1.0 - quiet_weight[np.newaxis, :, np.newaxis] * (
        1.0 - spectral_gain
    )
    gain = np.clip(gain, floor_gain, 1.0)

    output = np.empty_like(array)
    for channel in range(array.shape[1]):
        _, reconstructed = signal.istft(
            spectra[channel] * gain[:, :, channel],
            fs=sample_rate,
            window="hann",
            nperseg=diagnostics["frame_size"],
            noverlap=diagnostics["frame_size"] - diagnostics["hop_size"],
            input_onesided=True,
            boundary=True,
        )
        if reconstructed.size < array.shape[0]:
            reconstructed = np.pad(
                reconstructed, (0, array.shape[0] - reconstructed.size)
            )
        output[:, channel] = reconstructed[: array.shape[0]]

    if high_pass_hz is not None:
        output = _apply_high_pass(output, sample_rate, high_pass_hz)

    diagnostics.update(
        {
            "intensity": float(intensity),
            "maximum_reduction_db": float(maximum_reduction_db),
            "noise_profile_percentile": 70.0,
            "time_frequency_smoothing": {
                "frequency_sigma_bins": 1.0,
                "time_sigma_frames": 1.25,
            },
            "high_pass_hz": (
                None if high_pass_hz is None else float(high_pass_hz)
            ),
            "noise_profile_frequency_bins": int(frequencies.size),
        }
    )
    return output, diagnostics


def reduce_noise(
    samples: np.ndarray,
    sample_rate: int,
    intensity: float = 0.5,
    high_pass_hz: float | None = None,
) -> np.ndarray:
    """Apply conservative noise reduction; high-pass filtering is opt-in."""
    output, _ = process_noise_reduction(
        samples,
        sample_rate,
        intensity=intensity,
        high_pass_hz=high_pass_hz,
    )
    return output
