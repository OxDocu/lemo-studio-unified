"""Conservative breath detection and selective level reduction."""

from dataclasses import dataclass

import numpy as np
from scipy import ndimage, signal

from .audio_io import validate_samples


@dataclass(frozen=True)
class BreathReductionResult:
    samples: np.ndarray
    regions: list[dict]
    intensity: float
    effective_reduction_db: float
    candidate_frames_before_guard: int
    candidate_frames_after_guard: int
    frames_rejected_by_speech_guard: int
    regions_rejected_by_duration: int
    regions_rejected_by_context: int


def _dbfs(value: float) -> float | None:
    if value <= 0:
        return None
    return float(20.0 * np.log10(value))


def process_breaths(
    samples: np.ndarray,
    sample_rate: int,
    intensity: float = 0.5,
    breath_threshold_dbfs: float = -48.0,
    voice_threshold_dbfs: float = -52.0,
    max_reduction_db: float = 12.0,
    speech_guard_ms: float = 300.0,
    min_breath_ms: float = 80.0,
    max_breath_ms: float = 1500.0,
    speech_context_seconds: float = 2.5,
) -> BreathReductionResult:
    array = validate_samples(samples, sample_rate)
    if sample_rate < 8000:
        raise ValueError("Breath detection requires a sample rate of at least 8000 Hz.")
    if not np.isfinite(intensity) or not 0 <= intensity <= 1:
        raise ValueError("Breath reduction intensity must be between 0 and 1.")
    if not np.isfinite(breath_threshold_dbfs) or breath_threshold_dbfs > 0:
        raise ValueError("Breath threshold must be finite and at most 0 dBFS.")
    if not np.isfinite(voice_threshold_dbfs) or voice_threshold_dbfs > 0:
        raise ValueError("Voice threshold must be finite and at most 0 dBFS.")
    if not np.isfinite(max_reduction_db) or not 0 <= max_reduction_db <= 24:
        raise ValueError("Maximum breath reduction must be between 0 and 24 dB.")
    if not np.isfinite(speech_guard_ms) or speech_guard_ms < 0:
        raise ValueError("Speech guard must be a non-negative number of milliseconds.")
    if (
        not np.isfinite(min_breath_ms)
        or not np.isfinite(max_breath_ms)
        or min_breath_ms <= 0
        or max_breath_ms < min_breath_ms
    ):
        raise ValueError("Breath duration limits are invalid.")
    if not np.isfinite(speech_context_seconds) or speech_context_seconds <= 0:
        raise ValueError("Speech context must be positive.")

    mid_high_hz = min(3500.0, sample_rate * 0.40)
    sibilance_highpass_hz = min(4000.0, sample_rate * 0.45)
    if mid_high_hz <= 600 or sibilance_highpass_hz <= mid_high_hz:
        raise ValueError("Sample rate is too low for the breath detection bands.")

    low_voice_sos = signal.butter(
        4, 600.0, btype="lowpass", fs=sample_rate, output="sos"
    )
    breath_band_sos = signal.butter(
        4, [600.0, mid_high_hz], btype="bandpass", fs=sample_rate, output="sos"
    )
    sibilance_sos = signal.butter(
        4, sibilance_highpass_hz, btype="highpass", fs=sample_rate, output="sos"
    )
    try:
        low_voice = signal.sosfiltfilt(low_voice_sos, array, axis=0)
        breath_band = signal.sosfiltfilt(breath_band_sos, array, axis=0)
        sibilance_band = signal.sosfiltfilt(sibilance_sos, array, axis=0)
    except ValueError as exc:
        raise ValueError("Audio is too short for breath-band analysis.") from exc

    frame_size = max(1, int(round(sample_rate * 0.02)))
    hop_size = max(1, int(round(sample_rate * 0.01)))
    frame_starts = np.arange(0, array.shape[0], hop_size, dtype=np.int64)
    voice_levels = np.empty(frame_starts.size)
    breath_levels = np.empty(frame_starts.size)
    sibilance_levels = np.empty(frame_starts.size)
    for index, start in enumerate(frame_starts):
        end = min(start + frame_size, array.shape[0])
        voice_frame = low_voice[start:end]
        breath_frame = breath_band[start:end]
        sibilance_frame = sibilance_band[start:end]
        voice_levels[index] = np.sqrt(np.mean(np.square(voice_frame)))
        breath_levels[index] = np.sqrt(np.mean(np.square(breath_frame)))
        sibilance_levels[index] = np.sqrt(np.mean(np.square(sibilance_frame)))

    voice_active = voice_levels >= 10.0 ** (voice_threshold_dbfs / 20.0)
    breath_to_sibilance_db = 20.0 * np.log10(
        np.maximum(breath_levels, np.finfo(float).tiny)
        / np.maximum(sibilance_levels, np.finfo(float).tiny)
    )
    candidates = (
        (breath_levels >= 10.0 ** (breath_threshold_dbfs / 20.0))
        & ~voice_active
        & (breath_to_sibilance_db >= -3.0)
    )
    candidate_frames_before_guard = int(np.count_nonzero(candidates))

    guard_frames = int(np.ceil(speech_guard_ms / 1000.0 * sample_rate / hop_size))
    frames_rejected_by_speech_guard = 0
    if guard_frames:
        protected_voice = ndimage.binary_dilation(
            voice_active, structure=np.ones(2 * guard_frames + 1, dtype=bool)
        )
        frames_rejected_by_speech_guard = int(
            np.count_nonzero(candidates & protected_voice)
        )
        candidates &= ~protected_voice
    candidate_frames_after_guard = int(np.count_nonzero(candidates))
    candidates = ndimage.binary_closing(candidates, structure=np.ones(3, dtype=bool))

    voice_indices = np.flatnonzero(voice_active)
    min_frames = int(np.ceil(min_breath_ms / 1000.0 * sample_rate / hop_size))
    max_frames = int(np.floor(max_breath_ms / 1000.0 * sample_rate / hop_size))
    context_frames = int(
        np.ceil(speech_context_seconds * sample_rate / hop_size)
    )
    regions = []
    accepted = np.zeros(frame_starts.size, dtype=bool)
    regions_rejected_by_duration = 0
    regions_rejected_by_context = 0
    labels, label_count = ndimage.label(candidates)
    for label in range(1, label_count + 1):
        indices = np.flatnonzero(labels == label)
        if not indices.size:
            continue
        start_index, end_index = int(indices[0]), int(indices[-1]) + 1
        frame_count = end_index - start_index
        if not min_frames <= frame_count <= max_frames:
            regions_rejected_by_duration += 1
            continue

        before_voice = voice_indices[voice_indices < start_index]
        after_voice = voice_indices[voice_indices >= end_index]
        if not before_voice.size or not after_voice.size:
            continue
        if (
            start_index - int(before_voice[-1]) > context_frames
            or int(after_voice[0]) - end_index > context_frames
        ):
            regions_rejected_by_context += 1
            continue

        accepted[start_index:end_index] = True
        start_sample = int(frame_starts[start_index])
        end_sample = min(
            int(frame_starts[end_index - 1]) + frame_size, array.shape[0]
        )
        regions.append(
            {
                "start_seconds": float(start_sample / sample_rate),
                "end_seconds": float(end_sample / sample_rate),
                "duration_seconds": float((end_sample - start_sample) / sample_rate),
                "start_frame_index": start_index,
                "end_frame_index": end_index,
                "mean_breath_band_dbfs": _dbfs(
                    float(np.mean(breath_levels[start_index:end_index]))
                ),
                "reduction_db": float(intensity * max_reduction_db),
            }
        )

    effective_reduction_db = float(intensity * max_reduction_db)
    if not np.any(accepted) or effective_reduction_db == 0:
        return BreathReductionResult(
            samples=array.copy(),
            regions=regions,
            intensity=float(intensity),
            effective_reduction_db=0.0,
            candidate_frames_before_guard=candidate_frames_before_guard,
            candidate_frames_after_guard=candidate_frames_after_guard,
            frames_rejected_by_speech_guard=frames_rejected_by_speech_guard,
            regions_rejected_by_duration=regions_rejected_by_duration,
            regions_rejected_by_context=regions_rejected_by_context,
        )

    frame_gain = np.ones(frame_starts.size, dtype=np.float64)
    frame_gain[accepted] = 10.0 ** (-effective_reduction_db / 20.0)
    fade_sigma = max(1.0, 0.03 * sample_rate / hop_size)
    frame_gain = ndimage.gaussian_filter1d(
        frame_gain, sigma=fade_sigma, mode="nearest"
    )
    frame_centers = frame_starts + frame_size / 2.0
    sample_gain = np.interp(
        np.arange(array.shape[0]),
        frame_centers,
        frame_gain,
        left=frame_gain[0],
        right=frame_gain[-1],
    )
    result = array - breath_band - sibilance_band
    result += (breath_band + sibilance_band) * sample_gain[:, np.newaxis]
    return BreathReductionResult(
        samples=result,
        regions=regions,
        intensity=float(intensity),
        effective_reduction_db=effective_reduction_db,
        candidate_frames_before_guard=candidate_frames_before_guard,
        candidate_frames_after_guard=candidate_frames_after_guard,
        frames_rejected_by_speech_guard=frames_rejected_by_speech_guard,
        regions_rejected_by_duration=regions_rejected_by_duration,
        regions_rejected_by_context=regions_rejected_by_context,
    )


def reduce_breaths(
    samples: np.ndarray,
    sample_rate: int,
    breath_threshold_dbfs: float = -48.0,
    voice_threshold_dbfs: float = -52.0,
    intensity: float = 0.5,
    **options,
) -> np.ndarray:
    """Compatibility wrapper returning only the processed sample array."""
    return process_breaths(
        samples,
        sample_rate,
        intensity=intensity,
        breath_threshold_dbfs=breath_threshold_dbfs,
        voice_threshold_dbfs=voice_threshold_dbfs,
        **options,
    ).samples
