"""Optional peak-safe output level adjustment."""

import numpy as np
import pyloudnorm as pyln
from scipy.ndimage import maximum_filter1d
from scipy.signal import resample_poly

from .audio_io import validate_samples


TRUE_PEAK_OVERSAMPLE = 4
TRUE_PEAK_SAFETY_MARGIN_DB = 0.05
LIMITER_SAMPLE_PEAK_MARGIN_DB = 0.75
LIMITER_LOOKAHEAD_MS = 5.0
LIMITER_ATTACK_MS = 1.0
LIMITER_RELEASE_MS = 25.0
MAX_LIMITER_REDUCTION_DB = 9.0


def master_peak(
    samples: np.ndarray, sample_rate: int, target_peak_dbfs: float = -1.0
) -> np.ndarray:
    array = validate_samples(samples, sample_rate)
    if not np.isfinite(target_peak_dbfs) or not -24 <= target_peak_dbfs < 0:
        raise ValueError("Target peak must be at least -24 dBFS and below 0 dBFS.")
    peak = float(np.max(np.abs(array)))
    if peak == 0:
        return array.copy()
    target_peak = 10.0 ** (target_peak_dbfs / 20.0)
    return array * (target_peak / peak)


def integrated_loudness(samples: np.ndarray, sample_rate: int) -> float:
    array = validate_samples(samples, sample_rate)
    loudness = float(pyln.Meter(sample_rate).integrated_loudness(array))
    if not np.isfinite(loudness):
        raise ValueError("Integrated loudness cannot be measured for silent audio.")
    return loudness


def measure_true_peak_dbtp(
    samples: np.ndarray, sample_rate: int, oversample: int = TRUE_PEAK_OVERSAMPLE
) -> float:
    array = validate_samples(samples, sample_rate)
    if not isinstance(oversample, (int, np.integer)) or not 2 <= oversample <= 16:
        raise ValueError("True-peak oversampling must be an integer from 2 to 16.")
    oversampled = resample_poly(array, int(oversample), 1, axis=0)
    peak = float(np.max(np.abs(oversampled)))
    if peak == 0:
        return float("-inf")
    return float(20.0 * np.log10(peak))


def _limit_sample_peaks(
    samples: np.ndarray,
    sample_rate: int,
    max_true_peak_dbtp: float,
    max_reduction_db: float = MAX_LIMITER_REDUCTION_DB,
) -> tuple[np.ndarray, float]:
    ceiling = 10.0 ** (
        (max_true_peak_dbtp - LIMITER_SAMPLE_PEAK_MARGIN_DB) / 20.0
    )
    lookahead_frames = max(1, int(round(sample_rate * LIMITER_LOOKAHEAD_MS / 1000)))
    peak = np.max(np.abs(samples), axis=1)
    window_size = lookahead_frames + 1
    future_peak = maximum_filter1d(
        peak,
        size=window_size,
        origin=-(window_size // 2),
        mode="nearest",
    )
    target_gain = np.minimum(
        1.0, ceiling / np.maximum(future_peak, np.finfo(float).tiny)
    )
    target_gain = np.maximum(target_gain, 10.0 ** (-max_reduction_db / 20.0))
    attack = np.exp(-1.0 / (sample_rate * LIMITER_ATTACK_MS / 1000.0))
    release = np.exp(-1.0 / (sample_rate * LIMITER_RELEASE_MS / 1000.0))
    gain = np.empty_like(target_gain)
    previous = 1.0
    for index, desired in enumerate(target_gain):
        coefficient = attack if desired < previous else release
        previous = desired + coefficient * (previous - desired)
        gain[index] = previous
    limited = samples * gain[:, np.newaxis]
    reduction = float(-20.0 * np.log10(max(float(np.min(gain)), np.finfo(float).tiny)))
    return limited, reduction


def master_loudness(
    samples: np.ndarray,
    sample_rate: int,
    target_lufs: float = -14.0,
    max_true_peak_dbtp: float = -1.0,
) -> tuple[np.ndarray, dict[str, float | bool]]:
    array = validate_samples(samples, sample_rate)
    if not np.isfinite(target_lufs) or not -70 <= target_lufs <= -5:
        raise ValueError("Target loudness must be between -70 and -5 LUFS.")
    if (
        not np.isfinite(max_true_peak_dbtp)
        or not -24 <= max_true_peak_dbtp < 0
    ):
        raise ValueError("Maximum true peak must be between -24 and 0 dBTP.")

    before_lufs = integrated_loudness(array, sample_rate)
    before_true_peak = measure_true_peak_dbtp(array, sample_rate)
    target_gain_db = float(target_lufs - before_lufs)
    peak_limited_gain_db = float(
        max_true_peak_dbtp
        - before_true_peak
        - TRUE_PEAK_SAFETY_MARGIN_DB
    )
    limiter_applied = target_gain_db > peak_limited_gain_db
    applied_gain_db = target_gain_db
    limiter_reduction_db = 0.0
    result = array.copy()
    best_result = None
    best_lufs = float("-inf")
    # Limiter menurunkan loudness lagi sesudah gain target diterapkan
    # (kasus nyata voice over: target -14 berhenti di -16). Ukur ulang
    # dan kompensasi selisihnya, tetap di bawah plafon true peak.
    for _round in range(4):
        normalized = array * (10.0 ** (applied_gain_db / 20.0))
        if limiter_applied:
            for attempt in range(5):
                result, limiter_reduction_db = _limit_sample_peaks(
                    normalized, sample_rate, max_true_peak_dbtp
                )
                output_true_peak = measure_true_peak_dbtp(result, sample_rate)
                if output_true_peak <= max_true_peak_dbtp:
                    break
                if attempt == 4:
                    if best_result is None:
                        # Target terlalu keras untuk limiter: pakai gain
                        # aman plafon peak saja, jangan gagalkan proses.
                        result = array * (10.0 ** (peak_limited_gain_db / 20.0))
                        applied_gain_db = peak_limited_gain_db
                    else:
                        result = best_result
                    break
                correction_db = max_true_peak_dbtp - output_true_peak - 0.02
                normalized *= 10.0 ** (correction_db / 20.0)
                applied_gain_db += correction_db
        else:
            result = normalized
            limiter_reduction_db = 0.0
        try:
            output_lufs = integrated_loudness(result, sample_rate)
        except ValueError:
            break
        if output_lufs > best_lufs and measure_true_peak_dbtp(result, sample_rate) <= max_true_peak_dbtp:
            best_result = result.copy()
            best_lufs = output_lufs
        shortfall_db = target_lufs - output_lufs
        if shortfall_db <= 0.3:
            break
        applied_gain_db += min(shortfall_db, 3.0)
        limiter_applied = True
    if best_result is not None:
        try:
            if integrated_loudness(result, sample_rate) < best_lufs:
                result = best_result
        except ValueError:
            result = best_result
    for _ in range(3):
        output_true_peak = measure_true_peak_dbtp(result, sample_rate)
        if output_true_peak <= max_true_peak_dbtp:
            break
        correction_db = max_true_peak_dbtp - output_true_peak - 0.02
        result *= 10.0 ** (correction_db / 20.0)
        applied_gain_db += correction_db
    else:
        raise ValueError("Unable to meet the configured true-peak ceiling safely.")
    if not np.isfinite(result).all():
        raise ValueError("Mastering produced non-finite audio samples.")
    if float(np.max(np.abs(result))) > 1.0:
        raise ValueError("Mastering output would clip; no output was written.")

    return result, {
        "integrated_lufs_before": before_lufs,
        "true_peak_dbtp_before": before_true_peak,
        "target_gain_db": target_gain_db,
        "peak_limited_gain_db": peak_limited_gain_db,
        "applied_gain_db": applied_gain_db,
        "target_reached_before_encoding": bool(
            not limiter_applied or applied_gain_db >= target_gain_db - 0.1
        ),
        "limiter_applied": limiter_applied,
        "limiter_max_gain_reduction_db": limiter_reduction_db,
    }
