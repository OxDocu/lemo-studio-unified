"""Audio measurements for supported mono and stereo signals."""

import numpy as np

from .audio_io import validate_samples


def _dbfs(value: float) -> float | None:
    if value <= 0:
        return None
    return float(20.0 * np.log10(value))


def analyze_audio(
    samples: np.ndarray, sample_rate: int, clipping_threshold: float = 0.999
) -> dict[str, float | int | None]:
    array = validate_samples(samples, sample_rate)
    if not 0 < clipping_threshold <= 1:
        raise ValueError("Clipping threshold must be greater than 0 and at most 1.")

    peak = float(np.max(np.abs(array)))
    rms = float(np.sqrt(np.mean(np.square(array))))
    window_size = max(1, int(round(sample_rate * 0.02)))
    window_levels = []
    for start in range(0, array.shape[0], window_size):
        window = array[start : start + window_size]
        window_levels.append(float(np.sqrt(np.mean(np.square(window)))))
    noise_floor = float(np.percentile(window_levels, 10))

    return {
        "sample_rate": int(sample_rate),
        "channels": int(array.shape[1]),
        "duration_seconds": float(array.shape[0] / sample_rate),
        "peak_linear": peak,
        "peak_dbfs": _dbfs(peak),
        "rms_linear": rms,
        "rms_dbfs": _dbfs(rms),
        "clipping_threshold": float(clipping_threshold),
        "clipped_samples": int(np.count_nonzero(np.abs(array) >= clipping_threshold)),
        "clipping_detected": bool(np.any(np.abs(array) >= clipping_threshold)),
        "noise_floor_method": "10th percentile of 20 ms window RMS",
        "noise_floor_dbfs": _dbfs(noise_floor),
    }
