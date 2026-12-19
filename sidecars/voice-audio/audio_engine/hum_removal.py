"""Configurable mains-hum notch filtering."""

from collections.abc import Iterable

import numpy as np
from scipy import signal

from .audio_io import validate_samples


DEFAULT_HUM_FREQUENCIES = (50.0, 100.0, 150.0, 200.0)


def remove_hum(
    samples: np.ndarray,
    sample_rate: int,
    frequencies: Iterable[float] = DEFAULT_HUM_FREQUENCIES,
    q: float = 30.0,
) -> np.ndarray:
    array = validate_samples(samples, sample_rate)
    frequencies = tuple(float(freq) for freq in frequencies)
    if not frequencies:
        return array.copy()
    if not np.isfinite(q) or q <= 0:
        raise ValueError("Notch Q must be a finite positive number.")
    nyquist = sample_rate / 2.0
    if any(not np.isfinite(freq) or freq <= 0 or freq >= nyquist for freq in frequencies):
        raise ValueError("Each notch frequency must be finite and between 0 and Nyquist.")

    result = array.copy()
    for frequency in frequencies:
        b, a = signal.iirnotch(frequency, q, fs=sample_rate)
        sos = signal.tf2sos(b, a)
        try:
            result = signal.sosfiltfilt(sos, result, axis=0)
        except ValueError as exc:
            raise ValueError(
                "Audio is too short for zero-phase notch filtering."
            ) from exc
    return result
