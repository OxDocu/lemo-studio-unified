#!/usr/bin/env python3
"""JSON in/out wrapper around the Voice Audio Studio engine.

Merged into Lemo Studio as a local sidecar: the Tauri app spawns this
script, sends one JSON request on stdin, and reads one JSON response
from stdout. The DSP itself is the original `audio_engine` package,
copied unchanged from the voice-audio-studio repository (GUI, output
WAVs, benchmarks, and evaluation tooling were not copied).

Commands:
  presets   -> {"ok": true, "eqPresets": [...], "compressorPresets": [...]}
  analyze   -> reads {"inputPath": "..."} (WAV/MP3/M4A/AAC), responds
               {"ok": true, "durationSeconds": ..., "channels": ...,
                "sampleRate": ..., "peaks": [...], "levelsDb": [...],
                "frameSeconds": 0.05}
               peaks/levelsDb feed the waveform and silence marking;
               the app decides which ranges to keep.
  process   -> reads a request object from stdin:
               {"inputPath": "...", "outputPath": "...",
                "keepSegments": [{"start": 0.0, "end": 9.4,
                                  "gain": 0.7, "fadeInSeconds": 0.5,
                                  "fadeOutSeconds": 0.5}, ...] | null,
                "humRemoval": true, "noiseReduction": false,
                "breathReduction": false,
                "eqPreset": "affiliate_shorts" | null,
                "compressorPreset": "affiliate" | null,
                "mastering": true, "targetLufs": -14.0,
                "maxTruePeakDbtp": -1.0}
               keepSegments (trim / split / silence removal decided by
               the app) are applied FIRST, then cleaning + mastering.
               responds {"ok": true, "outputPath": ..., "steps": [...],
                         "before": {...}, "after": {...},
                         "durationBeforeSeconds": ...,
                         "durationAfterSeconds": ...,
                         "mastering": {...} | null}
Errors are reported as {"ok": false, "error": "..."} with exit code 1.
"""

import importlib.util
import json
import math
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

# Import name -> pip package, checked before importing the engine so a
# missing dependency becomes a clean JSON error (like the clipper
# probe) instead of a raw traceback the app cannot explain.
DEPENDENCIES = {
    "numpy": "numpy",
    "scipy": "scipy",
    "soundfile": "soundfile",
    "pyloudnorm": "pyloudnorm",
}


def _missing_dependencies():
    missing = []
    for module, package in DEPENDENCIES.items():
        try:
            found = importlib.util.find_spec(module) is not None
        except (ImportError, ValueError):
            found = False
        if not found:
            missing.append(package)
    return missing


def _dependency_error(missing):
    return {
        "ok": False,
        "error": (
            "Audio sidecar dependencies are not installed "
            f"(missing: {', '.join(missing)}). Install them with: "
            f'"{sys.executable}" -m pip install -r "{HERE / "requirements.txt"}"'
        ),
        "missing": missing,
    }


_MISSING = _missing_dependencies()
if _MISSING:
    print(json.dumps(_dependency_error(_MISSING)))
    raise SystemExit(1)

try:
    import numpy as np

    from audio_engine.analyzer import analyze_audio
    from audio_engine.audio_io import read_wav, validate_samples, write_wav
    from audio_engine.breath_reduction import reduce_breaths
    from audio_engine.compressor import compress
    from audio_engine.compressor_presets import load_compressor_presets
    from audio_engine.equalizer import apply_equalizer
    from audio_engine.eq_presets import load_eq_presets
    from audio_engine.hum_removal import remove_hum
    from audio_engine.mastering import (
        integrated_loudness,
        master_loudness,
        measure_true_peak_dbtp,
    )
    from audio_engine.noise_reduction import reduce_noise
except ImportError as exc:  # e.g. a broken/partial install or DLL load failure
    print(json.dumps(_dependency_error([str(exc)])))
    raise SystemExit(1)


def _metrics(samples, sample_rate):
    metrics = analyze_audio(samples, sample_rate)
    try:
        metrics["integrated_lufs"] = integrated_loudness(samples, sample_rate)
    except ValueError:
        metrics["integrated_lufs"] = None
    true_peak = measure_true_peak_dbtp(samples, sample_rate)
    metrics["true_peak_dbtp"] = true_peak if true_peak != float("-inf") else None
    return metrics


SUPPORTED_EXTENSIONS = {".wav", ".mp3", ".m4a", ".aac"}


def _decode_with_ffmpeg(path):
    """Decode MP3/M4A/AAC ke WAV sementara lewat FFmpeg (soundfile tidak
    selalu bisa AAC/M4A tergantung build libsndfile)."""
    ffmpeg = os.environ.get("LEMO_FFMPEG") or shutil.which("ffmpeg")
    if not ffmpeg:
        raise ValueError(
            "File MP3/M4A/AAC butuh FFmpeg untuk dibaca, tapi FFmpeg tidak "
            "ditemukan. Install FFmpeg atau pakai file WAV."
        )
    handle, temp_name = tempfile.mkstemp(suffix=".wav", prefix="lemo-audio-")
    os.close(handle)
    temp_path = Path(temp_name)
    try:
        completed = subprocess.run(
            [ffmpeg, "-y", "-v", "error", "-i", str(path),
             "-vn", "-acodec", "pcm_s16le", str(temp_path)],
            capture_output=True,
            text=True,
            timeout=600,
        )
        if completed.returncode != 0:
            raise ValueError(
                f"FFmpeg gagal membaca {path.name}: {completed.stderr.strip()[:300]}"
            )
        return read_wav(temp_path)
    finally:
        temp_path.unlink(missing_ok=True)


def read_audio(path):
    """Baca WAV/MP3/M4A/AAC jadi AudioBuffer (hasil selalu ditulis WAV)."""
    if not path.is_file():
        raise FileNotFoundError(f"File suara tidak ada: {path}")
    extension = path.suffix.lower()
    if extension not in SUPPORTED_EXTENSIONS:
        raise ValueError(
            f"Format {extension or '(tanpa ekstensi)'} tidak didukung; "
            "pakai WAV, MP3, M4A, atau AAC."
        )
    if extension == ".wav":
        return read_wav(path)
    return _decode_with_ffmpeg(path)


def analyze(request):
    input_path = Path(str(request.get("inputPath", ""))).expanduser()
    original = read_audio(input_path)
    samples = validate_samples(original.samples, original.sample_rate)
    sample_rate = original.sample_rate
    duration = samples.shape[0] / sample_rate
    mono = samples.mean(axis=1)
    # Level RMS per frame 50 ms untuk tanda hening di app.
    frame_seconds = 0.05
    frame = max(1, int(round(frame_seconds * sample_rate)))
    levels = []
    for start in range(0, mono.shape[0], frame):
        chunk = mono[start:start + frame]
        rms = float(np.sqrt(np.mean(np.square(chunk)))) if chunk.size else 0.0
        levels.append(round(20.0 * math.log10(rms), 2) if rms > 0 else -90.0)
    # Puncak waveform per frame 50 ms, sejajar persis levelsDb:
    # batang ke-i = puncak maks detik [i*0,05, (i+1)*0,05) file asli,
    # jadi waveform akurat dan selaras tanda hening di semua zoom.
    peaks = []
    for start in range(0, mono.shape[0], frame):
        chunk = mono[start:start + frame]
        peaks.append(round(float(np.max(np.abs(chunk))), 4) if chunk.size else 0.0)
    return {
        "ok": True,
        "inputPath": str(input_path.resolve()),
        "durationSeconds": round(duration, 3),
        "channels": int(samples.shape[1]),
        "sampleRate": int(sample_rate),
        "peaks": peaks,
        "levelsDb": levels,
        "frameSeconds": frame_seconds,
    }


def apply_keep_segments(samples, sample_rate, keep_segments):
    """Sambung rentang simpan (detik) dengan fade 5 ms di sambungan
    supaya potongan hening tidak bunyi klik."""
    if not keep_segments:
        raise ValueError("Tidak ada bagian suara yang disimpan; periksa trim/hening.")
    pieces = []
    total = samples.shape[0]
    for segment in keep_segments:
        start = int(round(float(segment.get("start", 0)) * sample_rate))
        end = int(round(float(segment.get("end", 0)) * sample_rate))
        start = min(max(0, start), total)
        end = min(max(start, end), total)
        if end - start > 0:
            piece = samples[start:end].copy()
            # Sentuhan manual per bagian: volume + fade masuk/keluar.
            gain_value = segment.get("gain")
            gain = 1.0 if gain_value is None else float(gain_value)
            if gain != 1.0:
                piece *= max(0.0, min(2.0, gain))
            for key, at_start in (("fadeInSeconds", True), ("fadeOutSeconds", False)):
                fade_seconds = float(segment.get(key) or 0.0)
                count = min(int(round(fade_seconds * sample_rate)), piece.shape[0])
                if count > 1:
                    ramp = np.linspace(0.0, 1.0, count)[:, np.newaxis]
                    if at_start:
                        piece[:count] *= ramp
                    else:
                        piece[-count:] *= 1.0 - ramp
            pieces.append(piece)
    if not pieces:
        raise ValueError("Rentang simpan kosong; periksa trim/hening.")
    fade = min(int(round(0.005 * sample_rate)), 512)
    for index in range(1, len(pieces)):
        count = min(fade, pieces[index - 1].shape[0], pieces[index].shape[0])
        if count > 1:
            ramp = np.linspace(0.0, 1.0, count)[:, np.newaxis]
            pieces[index - 1][-count:] *= 1.0 - ramp
            pieces[index][:count] *= ramp
    return np.concatenate(pieces, axis=0)


def presets_response():
    return {
        "ok": True,
        "eqPresets": [
            {"key": p.key, "name": p.name, "description": p.description}
            for p in load_eq_presets().values()
        ],
        "compressorPresets": [
            {"key": p.key, "name": p.name, "description": p.description}
            for p in load_compressor_presets().values()
        ],
    }


def process(request):
    input_path = Path(str(request.get("inputPath", ""))).expanduser()
    output_path = Path(str(request.get("outputPath", ""))).expanduser()
    if not str(output_path):
        raise ValueError("outputPath is required.")
    if input_path.resolve() == output_path.resolve():
        raise ValueError("Output path must not overwrite the input file.")

    original = read_audio(input_path)
    sample_rate = original.sample_rate
    processed = validate_samples(original.samples, sample_rate).copy()
    before = _metrics(processed, sample_rate)
    duration_before = processed.shape[0] / sample_rate
    steps = []

    # Urutan: potong durasi / buang hening dulu, baru bersihkan.
    keep_segments = request.get("keepSegments")
    if keep_segments:
        processed = apply_keep_segments(processed, sample_rate, keep_segments)
        steps.append("potong_durasi")

    if request.get("humRemoval", True):
        processed = remove_hum(processed, sample_rate)
        steps.append("hum_removal")
    if request.get("noiseReduction", False):
        try:
            processed = reduce_noise(processed, sample_rate)
            steps.append("noise_reduction")
        except ValueError as exc:
            # Sesudah buang hening, hasil rapat bisa tidak punya bagian
            # senyap untuk profil noise (kasus nyata kemei.aac preset
            # Keras). Itu bukan alasan menggagalkan seluruh proses/Play:
            # lewati langkah ini dan catat di steps.
            if "quiet" not in str(exc).lower():
                raise
            steps.append("noise_reduction_dilewati_tidak_ada_senyap")
    if request.get("breathReduction", False):
        processed = reduce_breaths(processed, sample_rate)
        steps.append("breath_reduction")

    eq_key = request.get("eqPreset")
    if eq_key:
        presets = load_eq_presets()
        if eq_key not in presets:
            raise ValueError(
                f"Unknown EQ preset {eq_key!r}. Available: {sorted(presets)}"
            )
        processed = apply_equalizer(processed, sample_rate, presets[eq_key].bands)
        steps.append(f"eq:{eq_key}")

    comp_key = request.get("compressorPreset")
    if comp_key:
        presets = load_compressor_presets()
        if comp_key not in presets:
            raise ValueError(
                f"Unknown compressor preset {comp_key!r}. Available: {sorted(presets)}"
            )
        processed = compress(
            processed, sample_rate, **presets[comp_key].parameters()
        )
        steps.append(f"compressor:{comp_key}")

    mastering_report = None
    if request.get("mastering", False):
        processed, mastering_report = master_loudness(
            processed,
            sample_rate,
            target_lufs=float(request.get("targetLufs", -14.0)),
            max_true_peak_dbtp=float(request.get("maxTruePeakDbtp", -1.0)),
        )
        steps.append("mastering")

    peak = float(abs(processed).max()) if processed.size else 0.0
    if peak > 1.0:
        processed = processed / peak * (10.0 ** (-1.0 / 20.0))
        steps.append("automatic_clip_safety")

    output_path.parent.mkdir(parents=True, exist_ok=True)
    subtype = original.subtype if original.subtype in ("PCM_16", "PCM_24") else "PCM_16"
    write_wav(output_path, processed, sample_rate, subtype)
    return {
        "ok": True,
        "outputPath": str(output_path.resolve()),
        "steps": steps,
        "before": before,
        "after": _metrics(processed, sample_rate),
        "durationBeforeSeconds": round(duration_before, 3),
        "durationAfterSeconds": round(processed.shape[0] / sample_rate, 3),
        "mastering": mastering_report,
    }


def main(argv):
    command = argv[1] if len(argv) > 1 else ""
    try:
        if command == "presets":
            response = presets_response()
        elif command == "analyze":
            response = analyze(json.load(sys.stdin))
        elif command == "process":
            response = process(json.load(sys.stdin))
        else:
            raise ValueError(
                f"Unknown command {command!r}; use 'presets', 'analyze', or 'process'."
            )
    except Exception as exc:  # report every failure as JSON for the caller
        print(json.dumps({"ok": False, "error": f"{type(exc).__name__}: {exc}"}))
        return 1
    print(json.dumps(response))
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
