"""Configurable peaking and shelf filters for voice-over equalization."""

from collections.abc import Iterable
from dataclasses import dataclass

import numpy as np
from scipy import signal

from .audio_io import validate_samples


@dataclass(frozen=True)
class EQBand:
    filter_type: str
    frequency_hz: float
    gain_db: float
    q: float = 1.0
    slope: float = 1.0


def _normalize_coefficients(
    numerator: np.ndarray, denominator: np.ndarray
) -> tuple[np.ndarray, np.ndarray]:
    a0 = denominator[0]
    return numerator / a0, denominator / a0


def _peaking_coefficients(
    sample_rate: int, frequency: float, gain_db: float, q: float
) -> tuple[np.ndarray, np.ndarray]:
    amplitude = 10.0 ** (gain_db / 40.0)
    omega = 2.0 * np.pi * frequency / sample_rate
    alpha = np.sin(omega) / (2.0 * q)
    cosine = np.cos(omega)
    numerator = np.array(
        [
            1.0 + alpha * amplitude,
            -2.0 * cosine,
            1.0 - alpha * amplitude,
        ]
    )
    denominator = np.array(
        [
            1.0 + alpha / amplitude,
            -2.0 * cosine,
            1.0 - alpha / amplitude,
        ]
    )
    return _normalize_coefficients(numerator, denominator)


def _shelf_coefficients(
    sample_rate: int,
    frequency: float,
    gain_db: float,
    slope: float,
    filter_type: str,
) -> tuple[np.ndarray, np.ndarray]:
    amplitude = 10.0 ** (gain_db / 40.0)
    omega = 2.0 * np.pi * frequency / sample_rate
    cosine = np.cos(omega)
    sine = np.sin(omega)
    alpha = sine / 2.0 * np.sqrt(
        (amplitude + 1.0 / amplitude) * (1.0 / slope - 1.0) + 2.0
    )
    beta = 2.0 * np.sqrt(amplitude) * alpha

    if filter_type == "low_shelf":
        numerator = amplitude * np.array(
            [
                (amplitude + 1.0) - (amplitude - 1.0) * cosine + beta,
                2.0 * ((amplitude - 1.0) - (amplitude + 1.0) * cosine),
                (amplitude + 1.0) - (amplitude - 1.0) * cosine - beta,
            ]
        )
        denominator = np.array(
            [
                (amplitude + 1.0) + (amplitude - 1.0) * cosine + beta,
                -2.0 * ((amplitude - 1.0) + (amplitude + 1.0) * cosine),
                (amplitude + 1.0) + (amplitude - 1.0) * cosine - beta,
            ]
        )
    else:
        numerator = amplitude * np.array(
            [
                (amplitude + 1.0) + (amplitude - 1.0) * cosine + beta,
                -2.0 * ((amplitude - 1.0) + (amplitude + 1.0) * cosine),
                (amplitude + 1.0) + (amplitude - 1.0) * cosine - beta,
            ]
        )
        denominator = np.array(
            [
                (amplitude + 1.0) - (amplitude - 1.0) * cosine + beta,
                2.0 * ((amplitude - 1.0) - (amplitude + 1.0) * cosine),
                (amplitude + 1.0) - (amplitude - 1.0) * cosine - beta,
            ]
        )
    return _normalize_coefficients(numerator, denominator)


def _band_coefficients(
    band: EQBand, sample_rate: int
) -> tuple[np.ndarray, np.ndarray]:
    if band.filter_type not in {"peak", "low_shelf", "high_shelf"}:
        raise ValueError(f"Unsupported EQ filter type: {band.filter_type!r}.")
    if (
        not np.isfinite(band.frequency_hz)
        or not 0 < band.frequency_hz < sample_rate / 2
    ):
        raise ValueError("EQ frequency must be below Nyquist.")
    if not np.isfinite(band.gain_db) or not -12 <= band.gain_db <= 12:
        raise ValueError("EQ band gain must be between -12 and +12 dB.")
    if band.filter_type == "peak":
        if not np.isfinite(band.q) or not 0.1 <= band.q <= 20:
            raise ValueError("Peaking EQ Q must be between 0.1 and 20.")
        return _peaking_coefficients(
            sample_rate, band.frequency_hz, band.gain_db, band.q
        )
    if not np.isfinite(band.slope) or not 0.1 <= band.slope <= 1:
        raise ValueError("Shelf slope must be between 0.1 and 1.")
    return _shelf_coefficients(
        sample_rate,
        band.frequency_hz,
        band.gain_db,
        band.slope,
        band.filter_type,
    )


def apply_peaking_eq(
    samples: np.ndarray,
    sample_rate: int,
    frequency: float,
    gain_db: float,
    q: float = 1.0,
) -> np.ndarray:
    array = validate_samples(samples, sample_rate)
    if not np.isfinite(frequency) or not 0 < frequency < sample_rate / 2:
        raise ValueError("EQ frequency must be below Nyquist.")
    if not np.isfinite(gain_db) or not -24 <= gain_db <= 24:
        raise ValueError("EQ gain must be between -24 and +24 dB.")
    if not np.isfinite(q) or q <= 0:
        raise ValueError("EQ Q must be a finite positive number.")
    if gain_db == 0:
        return array.copy()
    numerator, denominator = _peaking_coefficients(
        sample_rate, frequency, gain_db, q
    )
    return signal.lfilter(numerator, denominator, array, axis=0)


def apply_equalizer(
    samples: np.ndarray, sample_rate: int, bands: Iterable[EQBand]
) -> np.ndarray:
    array = validate_samples(samples, sample_rate)
    result = array.copy()
    for band in bands:
        numerator, denominator = _band_coefficients(band, sample_rate)
        if band.gain_db != 0:
            result = signal.lfilter(numerator, denominator, result, axis=0)
    if not np.isfinite(result).all():
        raise ValueError("EQ filter produced non-finite audio samples.")
    return result


def frequency_response(
    bands: Iterable[EQBand],
    sample_rate: int,
    points: int = 2048,
    min_frequency_hz: float = 20.0,
) -> tuple[np.ndarray, np.ndarray]:
    if not isinstance(points, int) or points < 16:
        raise ValueError("Frequency response requires at least 16 points.")
    max_frequency = sample_rate / 2.0
    if not 0 < min_frequency_hz < max_frequency:
        raise ValueError("Minimum response frequency must be below Nyquist.")
    frequencies = np.geomspace(min_frequency_hz, max_frequency, points)
    omega = 2.0 * np.pi * frequencies / sample_rate
    response = np.ones(points, dtype=np.complex128)
    for band in bands:
        numerator, denominator = _band_coefficients(band, sample_rate)
        _, band_response = signal.freqz(numerator, denominator, worN=omega)
        response *= band_response
    response_db = 20.0 * np.log10(
        np.maximum(np.abs(response), np.finfo(float).tiny)
    )
    return frequencies, response_db
