#!/usr/bin/env python3
"""JSON in/out wrapper around the Voice Audio Studio engine.

Merged into Lemo Studio as a local sidecar: the Tauri app spawns this
script, sends one JSON request on stdin, and reads one JSON response
from stdout. The DSP itself is the original `audio_engine` package,
copied unchanged from the voice-audio-studio repository (GUI, output
WAVs, benchmarks, and evaluation tooling were not copied).

Commands:
  presets   -> {"ok": true, "eqPresets": [...], "compressorPresets": [...]}
  process   -> reads a request object from stdin:
               {"inputPath": "...", "outputPath": "...",
                "humRemoval": true, "noiseReduction": false,
                "breathReduction": false,
                "eqPreset": "affiliate_shorts" | null,
                "compressorPreset": "affiliate" | null,
                "mastering": true, "targetLufs": -14.0,
                "maxTruePeakDbtp": -1.0}
               responds {"ok": true, "outputPath": ..., "steps": [...],
                         "before": {...}, "after": {...},
                         "mastering": {...} | null}
Errors are reported as {"ok": false, "error": "..."} with exit code 1.
"""

import importlib.util
import json
import sys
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
    if not input_path.is_file():
        raise FileNotFoundError(f"Input WAV does not exist: {input_path}")
    if not str(output_path):
        raise ValueError("outputPath is required.")
    if input_path.resolve() == output_path.resolve():
        raise ValueError("Output path must not overwrite the input WAV.")

    original = read_wav(input_path)
    sample_rate = original.sample_rate
    processed = validate_samples(original.samples, sample_rate).copy()
    before = _metrics(processed, sample_rate)
    steps = []

    if request.get("humRemoval", True):
        processed = remove_hum(processed, sample_rate)
        steps.append("hum_removal")
    if request.get("noiseReduction", False):
        processed = reduce_noise(processed, sample_rate)
        steps.append("noise_reduction")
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
    write_wav(output_path, processed, sample_rate, original.subtype)
    return {
        "ok": True,
        "outputPath": str(output_path.resolve()),
        "steps": steps,
        "before": before,
        "after": _metrics(processed, sample_rate),
        "mastering": mastering_report,
    }


def main(argv):
    command = argv[1] if len(argv) > 1 else ""
    try:
        if command == "presets":
            response = presets_response()
        elif command == "process":
            response = process(json.load(sys.stdin))
        else:
            raise ValueError(f"Unknown command {command!r}; use 'presets' or 'process'.")
    except Exception as exc:  # report every failure as JSON for the caller
        print(json.dumps({"ok": False, "error": f"{type(exc).__name__}: {exc}"}))
        return 1
    print(json.dumps(response))
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
