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
             "whisperModel": "small", "modelCached": bool,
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
             "model": "small", "durationSeconds": n,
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
                    return stripped.split(":", 1)[1].strip().strip("'\"") or "small"
    except OSError:
        pass
    return "small"


def _model_cached(model):
    """faster-whisper caches HF models under ~/.cache/huggingface."""
    cache = Path.home() / ".cache" / "huggingface" / "hub"
    return any(cache.glob(f"models--*faster-whisper-{model}*")) if cache.is_dir() else False


WHISPER_MODELS = ("base", "small", "medium", "large-v3")


_MODEL_MIN_BYTES = {
    "base": 50_000_000,
    "small": 200_000_000,
    "medium": 700_000_000,
    "large-v3": 1_500_000_000,
}


def _inspect_model_dir(model, directory):
    directory = Path(directory)
    missing = []
    files = []
    total = 0
    model_bin = directory / "model.bin"
    if model_bin.is_file() and model_bin.stat().st_size >= _MODEL_MIN_BYTES[model]:
        total += model_bin.stat().st_size
        files.append("model.bin")
    elif model_bin.is_file():
        missing.append(f"model.bin terlalu kecil untuk {model} (unduhan belum selesai)")
    else:
        missing.append("model.bin")
    for name in ("config.json", "tokenizer.json"):
        path = directory / name
        try:
            json.loads(path.read_text(encoding="utf-8"))
            total += path.stat().st_size
            files.append(name)
        except Exception:
            missing.append(name)
    vocab = next((name for name in ("vocabulary.json", "vocabulary.txt")
                  if (directory / name).is_file() and (directory / name).stat().st_size > 0), None)
    if vocab:
        total += (directory / vocab).stat().st_size
        files.append(vocab)
    else:
        missing.append("vocabulary.json atau vocabulary.txt")
    preprocessor = directory / "preprocessor_config.json"
    if preprocessor.is_file():
        total += preprocessor.stat().st_size
        files.append("preprocessor_config.json")
    return (total, files, missing)


def _resolve_model_dir(model, raw):
    raw = str(raw or "").strip()
    if not raw:
        return None
    root = Path(raw).expanduser()
    if not root.is_dir():
        raise FileNotFoundError(f"Folder model Whisper tidak ditemukan: {root}")
    candidates = [root, root / model, root / f"faster-whisper-{model}", root / f"whisper-{model}"]
    snapshots = root / f"models--Systran--faster-whisper-{model}" / "snapshots"
    if snapshots.is_dir():
        candidates.extend(path for path in snapshots.iterdir() if path.is_dir())
    for path in root.rglob("model.bin"):
        if len(path.relative_to(root).parts) <= 4:
            candidates.append(path.parent)
        if len(candidates) > 100:
            break
    seen = set()
    best_missing = None
    for candidate in candidates:
        key = str(candidate)
        if key in seen or not candidate.is_dir():
            continue
        seen.add(key)
        _, _, missing = _inspect_model_dir(model, candidate)
        if not missing:
            return candidate.resolve()
        if best_missing is None or len(missing) < len(best_missing):
            best_missing = missing
    raise ValueError(
        f"Folder itu belum berisi model faster-whisper {model} yang lengkap. "
        f"Kurang: {', '.join(best_missing or [])}. Pilih folder snapshot yang berisi "
        "model.bin, config.json, tokenizer.json, dan vocabulary."
    )


def _requested_model(request):
    model = str((request or {}).get("model") or "").strip()
    if model and model not in WHISPER_MODELS:
        raise ValueError(f"Model Whisper {model!r} tidak dikenal. Pilihan: {list(WHISPER_MODELS)}")
    return model or _configured_whisper_model()


def _configured_initial_prompt():
    """Read whisper.initial_prompt (possibly wrapped) without PyYAML."""
    config = HERE / "config.yaml"
    try:
        lines = config.read_text(encoding="utf-8").splitlines()
    except OSError:
        return ""
    in_whisper = False
    collecting = False
    parts = []
    for line in lines:
        if line.startswith("whisper:"):
            in_whisper = True
            continue
        if in_whisper and line and not line.startswith((" ", "\t")):
            break
        if not in_whisper:
            continue
        stripped = line.strip()
        if collecting:
            if stripped and ":" in stripped and not line.startswith("    "):
                break
            parts.append(stripped.rstrip("'"))
            if stripped.endswith("'"):
                break
            continue
        if stripped.startswith("initial_prompt:"):
            value = stripped.split(":", 1)[1].strip().lstrip("'")
            parts.append(value.rstrip("'"))
            collecting = not value.endswith("'")
            if not collecting:
                break
    return " ".join(part for part in parts if part).strip()[:800]


def probe_response(request=None):
    dependencies = {
        name: importlib.util.find_spec(name) is not None for name in DEPENDENCIES
    }
    tools = {name: shutil.which(name) for name in ("ffmpeg", "ffprobe")}
    missing = [DEPENDENCIES[name] for name, ok in dependencies.items() if not ok]
    missing += [name for name, path in tools.items() if not path]
    model = _requested_model(request)
    model_dir = _resolve_model_dir(model, (request or {}).get("modelDir"))
    return {
        "ok": True,
        "ready": not missing,
        "python": sys.version.split()[0],
        "dependencies": dependencies,
        "tools": tools,
        "whisperModel": model,
        "modelDir": str(model_dir) if model_dir else None,
        "modelCached": bool(model_dir) or _model_cached(model),
        "missing": missing,
    }


def download_model(request):
    if importlib.util.find_spec("faster_whisper") is None:
        raise RuntimeError(
            "WHISPER_NOT_INSTALLED: faster-whisper belum terpasang. "
            "Pasang dependensi Potong Jadi Shorts (sidecars/clip-pro/requirements.txt) dulu."
        )
    model = _requested_model(request)
    from faster_whisper.utils import download_model as hf_download_model

    try:
        path = Path(hf_download_model(model)).resolve()
    except Exception as exc:
        raise RuntimeError(
            f"Model Whisper '{model}' gagal diunduh ({exc}). Periksa internet dan ruang disk, "
            "atau unduh di luar aplikasi lalu pilih foldernya di Pengaturan."
        ) from exc
    total, files, missing = _inspect_model_dir(model, path)
    if missing:
        raise RuntimeError(f"Unduhan model {model} belum lengkap. Kurang: {', '.join(missing)}")
    return {
        "ok": True,
        "downloaded": True,
        "model": model,
        "modelDir": str(path),
        "totalBytes": total,
        "files": files,
    }


def transcribe(request):
    input_path = Path(str(request.get("inputPath", ""))).expanduser()
    if not str(input_path) or not input_path.is_file():
        raise FileNotFoundError(f"File audio/video tidak ditemukan: {input_path}")
    if importlib.util.find_spec("faster_whisper") is None:
        raise RuntimeError(
            "WHISPER_NOT_INSTALLED: faster-whisper belum terpasang. "
            "Pasang dependensi Potong Jadi Shorts (sidecars/clip-pro/requirements.txt) dulu."
        )
    model_name = _requested_model(request)
    model_dir = _resolve_model_dir(model_name, request.get("modelDir"))
    if not model_dir and not _model_cached(model_name):
        # Model pilihan pengguna diunduh sekali saat pertama dipakai;
        # sesudah itu tersimpan lokal dan transkrip jalan offline.
        print(
            f"Mengunduh model Whisper '{model_name}' sekali saja, "
            "transkrip pertama jadi lebih lama...",
            file=sys.stderr,
        )
    language = str(request.get("language") or "id").strip() or "id"
    initial_prompt = (str(request.get("initialPrompt") or "").strip()[:800]
                      or _configured_initial_prompt() or None)

    from faster_whisper import WhisperModel

    try:
        model = WhisperModel(
            str(model_dir) if model_dir else model_name,
            device="cpu",
            compute_type="int8",
            local_files_only=bool(model_dir),
        )
    except Exception as exc:
        raise RuntimeError(
            f"WHISPER_MODEL_UNAVAILABLE: model Whisper '{model_name}' gagal "
            f"dimuat/diunduh ({exc}). Periksa internet untuk unduhan pertama, "
            "atau pilih model yang lebih kecil di Pengaturan."
        ) from exc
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
    segment_rows = []
    for index, segment in enumerate(segments):
        seg_words = []
        for word in segment.words or []:
            text = str(word.word).strip()
            if not text:
                continue
            row = {
                "word": text,
                "start": round(float(word.start), 3),
                "end": round(float(word.end), 3),
                "probability": round(float(getattr(word, "probability", 0) or 0), 3),
            }
            words.append(row)
            seg_words.append(row)
        text = str(getattr(segment, "text", "") or "").strip()
        if text or seg_words:
            segment_rows.append({
                "id": f"seg-{index + 1}",
                "start": round(float(segment.start), 3),
                "end": round(float(segment.end), 3),
                "text": text or " ".join(w["word"] for w in seg_words),
                "words": seg_words,
            })
    if not words:
        raise RuntimeError(
            "Whisper tidak mendengar kata apa pun di voice-over ini. "
            "Periksa file suaranya, atau pakai estimasi proporsional."
        )
    return {
        "ok": True,
        "language": getattr(info, "language", language) or language,
        "model": model_name,
        "modelDir": str(model_dir) if model_dir else None,
        "durationSeconds": round(float(getattr(info, "duration", 0) or words[-1]["end"]), 3),
        "words": words,
        "segments": segment_rows,
    }


def analyze(request):
    """Score interesting moments from corrected transcript segments."""
    segments = request.get("segments") or []
    if not isinstance(segments, list) or not segments:
        raise ValueError("Transkrip kosong. Transkrip audio dulu.")
    rows = []
    for i, seg in enumerate(segments):
        rows.append({
            "start": float(seg.get("start") or 0),
            "end": float(seg.get("end") or 0),
            "text": str(seg.get("text") or ""),
            "words": seg.get("words") or [],
        })
    total = float(request.get("totalDuration") or (rows[-1]["end"] if rows else 0))
    target = float(request.get("clipDuration") or 45)
    max_clips = int(request.get("maxClips") or 5)
    from keyword_detector import find_keyword_hits, make_clips_from_hits
    hits = find_keyword_hits(rows)
    moments = []
    if hits:
        clips = make_clips_from_hits(
            hits, rows, total, target_duration=int(target), max_clips=max_clips,
            context_before=5, min_duration=min(30, int(target)),
            max_duration=max(60, int(target)), tolerance=5,
        )
        by_start = {round(float(h["time"]), 3): h for h in hits}
        for c in clips:
            hit = min(hits, key=lambda h: abs(float(h["time"]) - float(c["start"])))
            weight = float(hit.get("weight") or 5)
            moments.append({
                "id": f"moment-{len(moments)+1}",
                "start": round(float(c["start"]), 3),
                "end": round(float(c["end"]), 3),
                "score": int(round(min(100, 55 + weight * 4.5))),
                "reason": c.get("reason") or f"Mengandung kata kunci '{hit.get('keyword')}'",
                "keyword": hit.get("keyword"),
                "title": str(hit.get("text") or "")[:90],
            })
    if not moments:
        start = 0.0
        while start < total and len(moments) < max_clips:
            end = min(total, start + target)
            if end - start >= 5:
                text = " ".join(r["text"] for r in rows if r["end"] > start and r["start"] < end)
                moments.append({
                    "id": f"moment-{len(moments)+1}", "start": round(start,3),
                    "end": round(end,3), "score": 50,
                    "reason": "Tidak ada kata kunci kuat; potongan durasi berurutan",
                    "keyword": None, "title": text[:90],
                })
            start = end
    moments.sort(key=lambda m: (-m["score"], m["start"]))
    return {"ok": True, "moments": moments}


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
    model_name = _requested_model(request)
    model_dir = _resolve_model_dir(model_name, request.get("modelDir"))
    clipforge.WHISPER_MODEL = str(model_dir) if model_dir else model_name
    cfg = dict(clipforge._cfg or {})
    cfg["reframe"] = {**cfg.get("reframe", {}), "engine": engine}
    builtins.CFG = cfg

    output_dir.mkdir(parents=True, exist_ok=True)
    before = {path.name for path in output_dir.glob(f"{input_path.stem}_clip*.mp4")}
    prepared_segments = request.get("segments") or None
    selected = request.get("moments") or None
    clip_ranges = None
    if selected:
        clip_ranges = [(float(m["start"]), float(m["end"])) for m in selected]
    with tempfile.TemporaryDirectory(prefix="lemo-clipper-") as temp:
        with contextlib.redirect_stdout(sys.stderr):
            success, total = clipforge.process_one(
                input_path, output_dir, Path(temp),
                prepared_segments=prepared_segments, clip_ranges=clip_ranges,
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
            raw = sys.stdin.read().strip()
            response = probe_response(json.loads(raw) if raw else None)
        elif command == "clip":
            response = clip(json.load(sys.stdin))
        elif command == "download-model":
            response = download_model(json.load(sys.stdin))
        elif command == "transcribe":
            response = transcribe(json.load(sys.stdin))
        elif command == "analyze":
            response = analyze(json.load(sys.stdin))
        else:
            raise ValueError(
                f"Unknown command {command!r}; use 'probe', 'clip', 'transcribe', 'download-model', or 'analyze'."
            )
    except Exception as exc:  # report every failure as JSON for the caller
        print(json.dumps({"ok": False, "error": f"{type(exc).__name__}: {exc}"}))
        return 1
    print(json.dumps(response))
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
