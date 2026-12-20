#!/usr/bin/env python3
"""JSON in/out wrapper around the ClipForge (clip-pro) engine.

Merged into Lemo Studio as a local sidecar: the Tauri app spawns this
script, sends one JSON request on stdin, and reads one JSON response
from stdout. The clipping logic is the original clip-pro code, copied
unchanged (the Gradio UI, models, and output/temp folders were not
copied); this wrapper only makes it callable non-interactively.

Commands:
  probe  -> {"ok": true, "ready": bool, "python": "...",
             "dependencies": {"faster_whisper": true/false, ...},
             "tools": {"ffmpeg": path|null, "ffprobe": path|null},
             "whisperModel": "base", "modelCached": bool,
             "missing": [...]}
            Never imports the heavy engine, so it works (and reports
            honestly) before requirements are installed.
  clip   -> reads a request object from stdin:
            {"inputPath": "...", "outputDir": "...",
             "engine": "single"|"dual"|"multi"|"auto",
             "hookText": "..." | null,
             "clipDuration": 45 | null, "maxClips": 5 | null}
            responds {"ok": true, "outputDir": ..., "clips":
                      [{"path": ..., "title": ...|null}],
                      "successClips": n, "totalClips": n}
  transcribe -> reads {"inputPath": "...", "initialPrompt": "...",
             "language": "id"} and responds {"ok": true, "language": "id",
             "model": "base", "durationSeconds": n,
             "words": [{"word": "...", "start": s, "end": s,
                        "probability": p}]}
            Word-level faster-whisper timing for one audio file (the
            affiliate voice-over), without importing the heavy clipper
            engine. Fails honestly when faster-whisper or the cached
            model is missing instead of downloading silently.
Errors are reported as {"ok": false, "error": "..."} with exit code 1.
Engine progress prints go to stderr so stdout stays pure JSON.
"""

import builtins
import contextlib
import importlib.util
import json
import shutil
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

# Import name -> pip package, for honest missing-dependency reporting.
DEPENDENCIES = {
    "yaml": "PyYAML",
    "cv2": "opencv-python-headless",
    "numpy": "numpy",
    "faster_whisper": "faster-whisper",
    "onnxruntime": "onnxruntime",
}
ENGINES = ("single", "dual", "multi", "auto")


def _configured_whisper_model():
    """Read whisper.model from config.yaml without requiring PyYAML."""
    config = HERE / "config.yaml"
    try:
        in_whisper = False
        for line in config.read_text(encoding="utf-8").splitlines():
            if line.startswith("whisper:"):
                in_whisper = True
                continue
            if in_whisper:
                if line and not line.startswith((" ", "\t")):
                    break
                stripped = line.strip()
                if stripped.startswith("model:"):
                    return stripped.split(":", 1)[1].strip().strip("'\"") or "base"
    except OSError:
        pass
    return "base"


def _model_cached(model):
    """faster-whisper caches HF models under ~/.cache/huggingface."""
    cache = Path.home() / ".cache" / "huggingface" / "hub"
    return any(cache.glob(f"models--*faster-whisper-{model}*")) if cache.is_dir() else False


def probe_response():
    dependencies = {
        name: importlib.util.find_spec(name) is not None for name in DEPENDENCIES
    }
    tools = {name: shutil.which(name) for name in ("ffmpeg", "ffprobe")}
    missing = [DEPENDENCIES[name] for name, ok in dependencies.items() if not ok]
    missing += [name for name, path in tools.items() if not path]
    model = _configured_whisper_model()
    return {
        "ok": True,
        "ready": not missing,
        "python": sys.version.split()[0],
        "dependencies": dependencies,
        "tools": tools,
        "whisperModel": model,
        "modelCached": _model_cached(model),
        "missing": missing,
    }


def transcribe(request):
    input_path = Path(str(request.get("inputPath", ""))).expanduser()
    if not str(input_path) or not input_path.is_file():
        raise FileNotFoundError(f"Audio voice-over tidak ditemukan: {input_path}")
    if importlib.util.find_spec("faster_whisper") is None:
        raise RuntimeError(
            "WHISPER_NOT_INSTALLED: faster-whisper belum terpasang. "
            "Pasang dependensi Potong Jadi Shorts (sidecars/clip-pro/requirements.txt) dulu."
        )
    model_name = _configured_whisper_model()
    if not _model_cached(model_name):
        raise RuntimeError(
            f"WHISPER_MODEL_NOT_CACHED: model Whisper '{model_name}' belum terunduh "
            "di perangkat ini. Jalankan Potong Jadi Shorts sekali untuk mengunduhnya, "
            "atau pakai estimasi proporsional."
        )
    language = str(request.get("language") or "id").strip() or "id"
    initial_prompt = str(request.get("initialPrompt") or "").strip()[:800] or None

    from faster_whisper import WhisperModel

    model = WhisperModel(model_name, device="cpu", compute_type="int8")
    segments, info = model.transcribe(
        str(input_path),
        language=language,
        beam_size=5,
        vad_filter=False,
        word_timestamps=True,
        condition_on_previous_text=False,
        initial_prompt=initial_prompt,
    )
    words = []
    for segment in segments:
        for word in segment.words or []:
            text = str(word.word).strip()
            if not text:
                continue
            words.append(
                {
                    "word": text,
                    "start": round(float(word.start), 3),
                    "end": round(float(word.end), 3),
                    "probability": round(float(getattr(word, "probability", 0) or 0), 3),
                }
            )
    if not words:
        raise RuntimeError(
            "Whisper tidak mendengar kata apa pun di voice-over ini. "
            "Periksa file suaranya, atau pakai estimasi proporsional."
        )
    return {
        "ok": True,
        "language": getattr(info, "language", language) or language,
        "model": model_name,
        "durationSeconds": round(float(getattr(info, "duration", 0) or words[-1]["end"]), 3),
        "words": words,
    }


def clip(request):
    input_path = Path(str(request.get("inputPath", ""))).expanduser()
    output_dir = Path(str(request.get("outputDir", ""))).expanduser()
    engine = str(request.get("engine") or "auto")
    if not str(input_path) or not input_path.is_file():
        raise FileNotFoundError(f"Input video does not exist: {input_path}")
    if not str(output_dir):
        raise ValueError("outputDir is required.")
    if engine not in ENGINES:
        raise ValueError(f"Unknown engine {engine!r}. Available: {list(ENGINES)}")

    probe = probe_response()
    if not probe["ready"]:
        raise RuntimeError(
            "Clipper dependencies are not installed: "
            + ", ".join(probe["missing"])
            + ". Install sidecars/clip-pro/requirements.txt and FFmpeg first."
        )

    # Heavy imports happen only here, after the dependency check.
    import clipforge

    if request.get("clipDuration"):
        clipforge.CLIP_DURATION = float(request["clipDuration"])
    if request.get("maxClips"):
        clipforge.MAX_CLIPS = int(request["maxClips"])
    hook_text = (request.get("hookText") or "").strip()
    if hook_text:
        clipforge.HOOK_CFG = {
            **clipforge.HOOK_CFG,
            "enabled": True,
            "text_source": "manual",
            "text_manual": hook_text,
            "save_title": True,
        }
    cfg = dict(clipforge._cfg or {})
    cfg["reframe"] = {**cfg.get("reframe", {}), "engine": engine}
    builtins.CFG = cfg

    output_dir.mkdir(parents=True, exist_ok=True)
    before = {path.name for path in output_dir.glob(f"{input_path.stem}_clip*.mp4")}
    with tempfile.TemporaryDirectory(prefix="lemo-clipper-") as temp:
        with contextlib.redirect_stdout(sys.stderr):
            success, total = clipforge.process_one(
                input_path, output_dir, Path(temp)
            )

    clips = []
    for path in sorted(output_dir.glob(f"{input_path.stem}_clip*.mp4")):
        if path.name in before:
            continue
        title_path = path.with_name(f"{path.stem}_title.txt")
        clips.append(
            {
                "path": str(path.resolve()),
                "title": title_path.read_text(encoding="utf-8").strip()
                if title_path.is_file()
                else None,
            }
        )
    return {
        "ok": True,
        "outputDir": str(output_dir.resolve()),
        "clips": clips,
        "successClips": success,
        "totalClips": total,
    }


def main(argv):
    command = argv[1] if len(argv) > 1 else ""
    try:
        if command == "probe":
            response = probe_response()
        elif command == "clip":
            response = clip(json.load(sys.stdin))
        elif command == "transcribe":
            response = transcribe(json.load(sys.stdin))
        else:
            raise ValueError(
                f"Unknown command {command!r}; use 'probe', 'clip', or 'transcribe'."
            )
    except Exception as exc:  # report every failure as JSON for the caller
        print(json.dumps({"ok": False, "error": f"{type(exc).__name__}: {exc}"}))
        return 1
    print(json.dumps(response))
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
