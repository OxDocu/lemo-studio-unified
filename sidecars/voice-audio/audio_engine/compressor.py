"""Linked-channel RMS compressor with configurable attack and release."""

import numpy as np
from scipy import signal

from .audio_io import validate_samples


def compress(
    samples: np.ndarray,
    sample_rate: int,
    threshold_dbfs: float = -18.0,
    ratio: float = 3.0,
    attack_ms: float = 10.0,
    release_ms: float = 100.0,
    makeup_db: float = 0.0,
) -> np.ndarray:
    array = validate_samples(samples, sample_rate)
    if not np.isfinite(threshold_dbfs) or not -80 <= threshold_dbfs <= 0:
        raise ValueError("Compressor threshold must be between -80 and 0 dBFS.")
    if not np.isfinite(ratio) or not 1 <= ratio <= 20:
        raise ValueError("Compressor ratio must be between 1:1 and 20:1.")
    if not np.isfinite(attack_ms) or not 0.1 <= attack_ms <= 1000:
        raise ValueError("Attack time must be between 0.1 and 1000 ms.")
    if not np.isfinite(release_ms) or not 1 <= release_ms <= 5000:
        raise ValueError("Release time must be between 1 and 5000 ms.")
    if not np.isfinite(makeup_db) or not -24 <= makeup_db <= 24:
        raise ValueError("Makeup gain must be between -24 and +24 dB.")

    detector_power = np.mean(np.square(array), axis=1)
    attack_coefficient = np.exp(-1.0 / (sample_rate * attack_ms / 1000.0))
    release_coefficient = np.exp(-1.0 / (sample_rate * release_ms / 1000.0))
    attack_envelope = signal.lfilter(
        [1.0 - attack_coefficient], [1.0, -attack_coefficient], detector_power
    )
    release_envelope = signal.lfilter(
        [1.0 - release_coefficient], [1.0, -release_coefficient], detector_power
    )
    envelope = np.sqrt(np.maximum(attack_envelope, release_envelope))
    envelope_dbfs = 20.0 * np.log10(
        np.maximum(envelope, np.finfo(float).tiny)
    )
    above_threshold = np.maximum(envelope_dbfs - threshold_dbfs, 0.0)
    gain_db = makeup_db - above_threshold * (1.0 - 1.0 / ratio)
    gain = 10.0 ** (gain_db / 20.0)
    result = array * gain[:, np.newaxis]
    if not np.isfinite(result).all():
        raise ValueError("Compressor produced non-finite audio samples.")
    return result
