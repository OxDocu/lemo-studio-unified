//! Clipper module: merged from the `clip-pro` repository.
//!
//! The clipping engine is the original Python ClipForge code, copied
//! unchanged into `sidecars/clip-pro/` (the Gradio UI, models, and
//! output/temp folders were not copied). These commands spawn its JSON
//! in/out wrapper (`cli.py`) as a local process; Python 3 with the
//! sidecar's heavy `requirements.txt` (faster-whisper, OpenCV,
//! ONNX Runtime) plus FFmpeg are required at runtime. `clipper_probe`
//! reports what is missing without importing the engine.

use serde::Deserialize;
use tauri::Manager;
use std::io::Write;
use std::process::Stdio;

const ENGINES: [&str; 4] = ["single", "dual", "multi", "auto"];
/// Model Whisper yang boleh dipilih di Pengaturan. `base` terlalu
/// sering ngaco untuk audio campaign; bawaan aplikasi `small`.
const WHISPER_MODELS: [&str; 4] = ["base", "small", "medium", "large-v3"];
pub const DEFAULT_WHISPER_MODEL: &str = "small";

fn whisper_model_min_bytes(model: &str) -> u64 {
    match model {
        "base" => 50_000_000,
        "small" => 200_000_000,
        "medium" => 700_000_000,
        "large-v3" => 1_500_000_000,
        _ => 1,
    }
}

fn inspect_whisper_model_dir(model: &str, dir: &std::path::Path) -> Result<(u64, Vec<String>), Vec<String>> {
    let mut missing = Vec::new();
    let mut total = 0_u64;
    let mut files = Vec::new();
    let model_bin = dir.join("model.bin");
    match std::fs::metadata(&model_bin) {
        Ok(meta) if meta.is_file() && meta.len() >= whisper_model_min_bytes(model) => {
            total += meta.len();
            files.push("model.bin".to_string());
        }
        Ok(meta) if meta.is_file() => missing.push(format!(
            "model.bin terlalu kecil untuk {model} ({} MB, unduhan mungkin belum selesai)",
            meta.len() / 1_000_000
        )),
        _ => missing.push("model.bin".to_string()),
    }
    for name in ["config.json", "tokenizer.json"] {
        let path = dir.join(name);
        match std::fs::read(&path) {
            Ok(bytes) if !bytes.is_empty() && serde_json::from_slice::<serde_json::Value>(&bytes).is_ok() => {
                total += bytes.len() as u64;
                files.push(name.to_string());
            }
            Ok(_) => missing.push(format!("{name} kosong/bukan JSON valid")),
            Err(_) => missing.push(name.to_string()),
        }
    }
    let vocab = ["vocabulary.json", "vocabulary.txt"]
        .into_iter()
        .find(|name| std::fs::metadata(dir.join(name)).map(|m| m.is_file() && m.len() > 0).unwrap_or(false));
    match vocab {
        Some(name) => {
            total += std::fs::metadata(dir.join(name)).map(|m| m.len()).unwrap_or(0);
            files.push(name.to_string());
        }
        None => missing.push("vocabulary.json atau vocabulary.txt".to_string()),
    }
    if let Ok(meta) = std::fs::metadata(dir.join("preprocessor_config.json")) {
        if meta.is_file() {
            total += meta.len();
            files.push("preprocessor_config.json".to_string());
        }
    }
    if missing.is_empty() { Ok((total, files)) } else { Err(missing) }
}

fn whisper_model_candidates(model: &str, root: &std::path::Path) -> Vec<std::path::PathBuf> {
    let mut candidates = vec![
        root.to_path_buf(),
        root.join(model),
        root.join(format!("faster-whisper-{model}")),
        root.join(format!("whisper-{model}")),
    ];
    let snapshots = root
        .join(format!("models--Systran--faster-whisper-{model}"))
        .join("snapshots");
    if let Ok(entries) = std::fs::read_dir(snapshots) {
        candidates.extend(entries.flatten().map(|entry| entry.path()).filter(|path| path.is_dir()));
    }
    // Folder unduhan luar sering berupa folder induk berisi satu snapshot.
    let mut stack = vec![(root.to_path_buf(), 0_u8)];
    while let Some((dir, depth)) = stack.pop() {
        if depth >= 3 { continue; }
        if let Ok(entries) = std::fs::read_dir(&dir) {
            for entry in entries.flatten() {
                let path = entry.path();
                if path.is_dir() {
                    if path.join("model.bin").is_file() { candidates.push(path.clone()); }
                    stack.push((path, depth + 1));
                }
            }
        }
        if candidates.len() > 100 { break; }
    }
    candidates.sort();
    candidates.dedup();
    // Kandidat persis yang dipilih pengguna tetap paling depan.
    candidates.sort_by_key(|path| if path == root { 0 } else { 1 });
    candidates
}

fn resolve_whisper_model_dir(model: &str, model_dir: Option<&str>) -> Result<Option<std::path::PathBuf>, String> {
    let Some(raw) = model_dir.map(str::trim).filter(|value| !value.is_empty()) else {
        return Ok(None);
    };
    let root = std::path::Path::new(raw);
    if !root.is_dir() {
        return Err(format!("Folder model Whisper tidak ditemukan: {raw}"));
    }
    let mut best_missing: Option<Vec<String>> = None;
    for candidate in whisper_model_candidates(model, root) {
        match inspect_whisper_model_dir(model, &candidate) {
            Ok(_) => return Ok(Some(candidate)),
            Err(missing) => {
                if best_missing.as_ref().map(|best| missing.len() < best.len()).unwrap_or(true) {
                    best_missing = Some(missing);
                }
            }
        }
    }
    Err(format!(
        "Folder itu belum berisi model faster-whisper {model} yang lengkap. Kurang: {}. Pilih folder snapshot yang berisi model.bin, config.json, tokenizer.json, dan vocabulary.",
        best_missing.unwrap_or_default().join(", ")
    ))
}

fn valid_whisper_model(model: Option<&str>) -> Result<String, String> {
    match model.map(str::trim).filter(|value| !value.is_empty()) {
        None => Ok(DEFAULT_WHISPER_MODEL.to_string()),
        Some(value) if WHISPER_MODELS.contains(&value) => Ok(value.to_string()),
        Some(value) => Err(format!(
            "Model Whisper {value:?} tidak dikenal. Pilihan: {}.",
            WHISPER_MODELS.join(", ")
        )),
    }
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RunClipperRequest {
    pub input_path: String,
    pub output_dir: String,
    #[serde(default = "default_engine")]
    pub engine: String,
    #[serde(default)]
    pub hook_text: Option<String>,
    #[serde(default)]
    pub clip_duration: Option<f64>,
    #[serde(default)]
    pub max_clips: Option<u32>,
    /// Corrected transcript segments from the editor (optional).
    #[serde(default)]
    pub segments: Option<serde_json::Value>,
    /// User-selected moments from analysis (optional).
    #[serde(default)]
    pub moments: Option<serde_json::Value>,
    #[serde(default)]
    pub model: Option<String>,
    #[serde(default)]
    pub model_dir: Option<String>,
}

fn default_engine() -> String {
    "auto".to_string()
}

fn validate_request(request: &RunClipperRequest) -> Result<(), String> {
    if request.input_path.trim().is_empty() {
        return Err("Input video path is required.".to_string());
    }
    if request.output_dir.trim().is_empty() {
        return Err("Output folder is required.".to_string());
    }
    if !ENGINES.contains(&request.engine.as_str()) {
        return Err(format!(
            "Unknown reframe engine {:?}. Available: {}",
            request.engine,
            ENGINES.join(", ")
        ));
    }
    if let Some(duration) = request.clip_duration {
        if !(5.0..=600.0).contains(&duration) {
            return Err("Clip duration must be between 5 and 600 seconds.".to_string());
        }
    }
    if let Some(max_clips) = request.max_clips {
        if max_clips == 0 || max_clips > 100 {
            return Err("Max clips must be between 1 and 100.".to_string());
        }
    }
    Ok(())
}

fn run_sidecar(
    app: &tauri::AppHandle,
    command: &str,
    request_json: Option<&str>,
) -> Result<serde_json::Value, String> {
    let cli = crate::python_sidecar::sidecar_cli_path(Some(app), "LEMO_CLIP_PRO_DIR", "sidecars/clip-pro")?;
    let python = crate::python_sidecar::find_python()?;
    let mut child = python
        .command()
        .arg(&cli)
        .arg(command)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|error| format!("Could not start {}: {error}", python.label()))?;
    if let Some(payload) = request_json {
        if let Some(stdin) = child.stdin.as_mut() {
            let _ = stdin.write_all(payload.as_bytes());
        }
    }
    let output = child
        .wait_with_output()
        .map_err(|error| format!("Clipper sidecar failed to finish: {error}"))?;
    parse_sidecar_response(&output.stdout, &output.stderr)
}

fn parse_sidecar_response(stdout: &[u8], stderr: &[u8]) -> Result<serde_json::Value, String> {
    let text = String::from_utf8_lossy(stdout);
    let value: serde_json::Value = serde_json::from_str(text.trim()).map_err(|_| {
        format!(
            "Clipper sidecar returned invalid output. stderr: {}",
            String::from_utf8_lossy(stderr).trim()
        )
    })?;
    if value.get("ok").and_then(|ok| ok.as_bool()) == Some(true) {
        Ok(value)
    } else {
        Err(value
            .get("error")
            .and_then(|error| error.as_str())
            .unwrap_or("Clipper sidecar reported an unknown error.")
            .to_string())
    }
}

/// Word-level transcription of one saved audio file (the affiliate
/// voice-over) through the same faster-whisper sidecar. The caller is
/// responsible for passing a path the app itself registered; arbitrary
/// user paths never reach this function.
pub fn transcribe_audio_path(
    app: &tauri::AppHandle,
    input_path: &std::path::Path,
    initial_prompt: &str,
    model: Option<&str>,
    model_dir: Option<&str>,
) -> Result<serde_json::Value, String> {
    let model = valid_whisper_model(model)?;
    let model_dir = resolve_whisper_model_dir(&model, model_dir)?;
    let payload = serde_json::json!({
        "inputPath": input_path.to_string_lossy(),
        "initialPrompt": initial_prompt.chars().take(800).collect::<String>(),
        "language": "id",
        "model": model,
        "modelDir": model_dir.map(|path| path.to_string_lossy().to_string()),
    })
    .to_string();
    run_sidecar(app, "transcribe", Some(&payload))
}

#[tauri::command]
pub fn clipper_probe(
    app: tauri::AppHandle,
    model: Option<String>,
    model_dir: Option<String>,
) -> Result<serde_json::Value, String> {
    let model = valid_whisper_model(model.as_deref())?;
    let model_dir = resolve_whisper_model_dir(&model, model_dir.as_deref())?;
    let payload = serde_json::json!({
        "model": model,
        "modelDir": model_dir.map(|path| path.to_string_lossy().to_string()),
    }).to_string();
    run_sidecar(&app, "probe", Some(&payload))
}

#[tauri::command]
pub fn whisper_validate_model_dir(
    model: Option<String>,
    model_dir: String,
) -> Result<serde_json::Value, String> {
    let model = valid_whisper_model(model.as_deref())?;
    let resolved = resolve_whisper_model_dir(&model, Some(&model_dir))?
        .ok_or_else(|| "Pilih folder model Whisper dulu.".to_string())?;
    let (total_bytes, files) = inspect_whisper_model_dir(&model, &resolved)
        .map_err(|missing| format!("Model belum lengkap. Kurang: {}", missing.join(", ")))?;
    Ok(serde_json::json!({
        "ok": true,
        "model": model,
        "modelDir": resolved.to_string_lossy(),
        "totalBytes": total_bytes,
        "files": files,
    }))
}

#[tauri::command]
pub async fn whisper_download_model(
    app: tauri::AppHandle,
    model: Option<String>,
) -> Result<serde_json::Value, String> {
    let model = valid_whisper_model(model.as_deref())?;
    tauri::async_runtime::spawn_blocking(move || {
        let payload = serde_json::json!({ "model": model }).to_string();
        run_sidecar(&app, "download-model", Some(&payload))
    })
    .await
    .map_err(|error| format!("Unduhan model Whisper berhenti: {error}"))?
}

#[tauri::command]
pub fn run_clipper(
    app: tauri::AppHandle,
    request: RunClipperRequest,
) -> Result<serde_json::Value, String> {
    validate_request(&request)?;
    let model = valid_whisper_model(request.model.as_deref())?;
    let model_dir = resolve_whisper_model_dir(&model, request.model_dir.as_deref())?;
    let payload = serde_json::json!({
        "inputPath": request.input_path,
        "outputDir": request.output_dir,
        "engine": request.engine,
        "hookText": request.hook_text,
        "clipDuration": request.clip_duration,
        "maxClips": request.max_clips,
        "segments": request.segments,
        "moments": request.moments,
        "model": model,
        "modelDir": model_dir.map(|path| path.to_string_lossy().to_string()),
    })
    .to_string();
    run_sidecar(&app, "clip", Some(&payload))
}

#[cfg(test)]
mod tests {
    use super::{inspect_whisper_model_dir, parse_sidecar_response, resolve_whisper_model_dir, valid_whisper_model, validate_request, RunClipperRequest};

    fn request(input: &str, output: &str) -> RunClipperRequest {
        serde_json::from_value(serde_json::json!({
            "inputPath": input,
            "outputDir": output,
        }))
        .expect("request deserializes with defaults")
    }

    #[test]
    fn request_defaults_to_auto_engine() {
        let request = request("video.mp4", "output");
        assert_eq!(request.engine, "auto");
        assert!(validate_request(&request).is_ok());
    }

    #[test]
    fn rejects_empty_paths_bad_engine_and_ranges() {
        assert!(validate_request(&request("", "output")).is_err());
        assert!(validate_request(&request("video.mp4", "")).is_err());
        let mut bad = request("video.mp4", "output");
        bad.engine = "quad".to_string();
        assert!(validate_request(&bad).is_err());
        let mut bad = request("video.mp4", "output");
        bad.clip_duration = Some(1.0);
        assert!(validate_request(&bad).is_err());
        let mut bad = request("video.mp4", "output");
        bad.max_clips = Some(0);
        assert!(validate_request(&bad).is_err());
    }

    #[test]
    fn whisper_model_defaults_small_and_rejects_unknown() {
        assert_eq!(valid_whisper_model(None).unwrap(), "small");
        assert_eq!(valid_whisper_model(Some("")).unwrap(), "small");
        assert_eq!(valid_whisper_model(Some("medium")).unwrap(), "medium");
        assert_eq!(valid_whisper_model(Some("large-v3")).unwrap(), "large-v3");
        assert!(valid_whisper_model(Some("large-v9")).is_err());
    }

    #[test]
    fn validates_external_whisper_folder_and_parent() {
        let root = std::env::temp_dir().join(format!("lemo-whisper-test-{}", std::process::id()));
        let model_dir = root.join("faster-whisper-medium");
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&model_dir).unwrap();
        std::fs::write(model_dir.join("model.bin"), vec![0_u8; 700_000_001]).unwrap();
        std::fs::write(model_dir.join("config.json"), "{}").unwrap();
        std::fs::write(model_dir.join("tokenizer.json"), "{}").unwrap();
        std::fs::write(model_dir.join("vocabulary.txt"), "kata").unwrap();
        assert!(inspect_whisper_model_dir("medium", &model_dir).is_ok());
        assert_eq!(
            resolve_whisper_model_dir("medium", Some(root.to_str().unwrap())).unwrap(),
            Some(model_dir.clone())
        );
        std::fs::remove_file(model_dir.join("tokenizer.json")).unwrap();
        assert!(resolve_whisper_model_dir("medium", Some(root.to_str().unwrap())).is_err());
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn parses_ok_and_error_responses() {
        let ok = parse_sidecar_response(br#"{"ok":true,"ready":false}"#, b"")
            .expect("ok response parses");
        assert_eq!(ok["ready"], false);
        let error = parse_sidecar_response(
            br#"{"ok":false,"error":"FileNotFoundError: nope"}"#,
            b"",
        )
        .expect_err("error response becomes Err");
        assert!(error.contains("FileNotFoundError"));
        assert!(parse_sidecar_response(b"bukan json", b"traceback").is_err());
    }
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TranscribeRequest {
    pub input_path: String,
    #[serde(default)]
    pub language: Option<String>,
    /// Model pilihan Pengaturan; kosong = small.
    #[serde(default)]
    pub model: Option<String>,
    /// Folder model lokal hasil unduhan di luar aplikasi.
    #[serde(default)]
    pub model_dir: Option<String>,
    /// Prompt istilah campaign/produk supaya nama tidak salah dengar.
    #[serde(default)]
    pub initial_prompt: Option<String>,
}

/// Step 1: transcribe the source video/audio into segments + words.
#[tauri::command]
pub fn clipper_transcribe(
    app: tauri::AppHandle,
    request: TranscribeRequest,
) -> Result<serde_json::Value, String> {
    if request.input_path.trim().is_empty() {
        return Err("Pilih video bahan dulu.".to_string());
    }
    let model = valid_whisper_model(request.model.as_deref())?;
    let model_dir = resolve_whisper_model_dir(&model, request.model_dir.as_deref())?;
    let payload = serde_json::json!({
        "inputPath": request.input_path,
        "language": request.language.unwrap_or_else(|| "id".to_string()),
        "model": model,
        "modelDir": model_dir.map(|path| path.to_string_lossy().to_string()),
        "initialPrompt": request.initial_prompt.unwrap_or_default().chars().take(800).collect::<String>(),
    })
    .to_string();
    run_sidecar(&app, "transcribe", Some(&payload))
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnalyzeRequest {
    pub segments: serde_json::Value,
    #[serde(default)]
    pub total_duration: Option<f64>,
    #[serde(default)]
    pub clip_duration: Option<f64>,
    #[serde(default)]
    pub max_clips: Option<u32>,
}

/// Step 3: score interesting moments from the corrected transcript.
#[tauri::command]
pub fn clipper_analyze(
    app: tauri::AppHandle,
    request: AnalyzeRequest,
) -> Result<serde_json::Value, String> {
    let payload = serde_json::json!({
        "segments": request.segments,
        "totalDuration": request.total_duration,
        "clipDuration": request.clip_duration,
        "maxClips": request.max_clips,
    })
    .to_string();
    run_sidecar(&app, "analyze", Some(&payload))
}

/// Fallback player source: extract audio with FFmpeg when the webview
/// cannot play the source container/codec (e.g. some MKV/HEVC).
#[tauri::command]
pub fn clipper_extract_audio(input_path: String) -> Result<serde_json::Value, String> {
    let input = std::path::Path::new(&input_path);
    if !input.is_file() {
        return Err("Video bahan tidak ditemukan.".to_string());
    }
    let dir = std::env::temp_dir().join("lemo-clipper-audio");
    std::fs::create_dir_all(&dir).map_err(|e| format!("Folder audio sementara gagal dibuat: {e}"))?;
    let stem = input.file_stem().and_then(|v| v.to_str()).unwrap_or("bahan");
    let safe: String = stem.chars().map(|c| if c.is_alphanumeric() || c == '-' || c == '_' { c } else { '_' }).collect();
    let output = dir.join(format!("{safe}-audio.mp3"));
    let status = std::process::Command::new("ffmpeg")
        .args(["-y", "-i"]).arg(input)
        .args(["-vn", "-codec:a", "libmp3lame", "-q:a", "4"])
        .arg(&output)
        .stderr(Stdio::null()).stdout(Stdio::null())
        .status()
        .map_err(|e| format!("FFmpeg tidak bisa dijalankan: {e}"))?;
    if !status.success() || !output.is_file() {
        return Err("Ekstrak audio gagal. Periksa FFmpeg dan file videonya.".to_string());
    }
    Ok(serde_json::json!({ "ok": true, "audioPath": output.to_string_lossy() }))
}

// --- Campaign Clipper 2 tahap ----------------------------------------------
// Tahap 1: potongan mentah Hook/Isi/CTA ke folder review.
// Tahap 2: gabung potongan disetujui + caption terbakar + deskripsi.

fn safe_name(value: &str) -> String {
    let cleaned: String = value
        .chars()
        .map(|c| if c.is_alphanumeric() || c == '-' || c == '_' { c } else { '_' })
        .collect();
    let trimmed = cleaned.trim_matches('_').to_string();
    if trimmed.is_empty() { "klip".to_string() } else { trimmed.chars().take(80).collect() }
}

fn ffmpeg_bin() -> String {
    std::env::var("LEMO_FFMPEG").unwrap_or_else(|_| "ffmpeg".to_string())
}

fn ffprobe_bin() -> String {
    std::env::var("LEMO_FFPROBE").unwrap_or_else(|_| "ffprobe".to_string())
}

/// Tulis file teks hasil ekspor (transkrip JSON/TXT, caption ASS/SRT)
/// ke path pilihan pengguna dari dialog Simpan. Download Blob browser
/// tidak jalan di WebView Tauri (klik tidak ada respon, file tidak
/// pernah turun), jadi penulisan wajib lewat backend ini.
#[tauri::command]
pub fn campaign_write_text_file(path: String, content: String) -> Result<String, String> {
    let target = std::path::Path::new(&path);
    let ext = target.extension().and_then(|v| v.to_str()).unwrap_or("").to_lowercase();
    if !["json", "txt", "ass", "srt"].contains(&ext.as_str()) {
        return Err("Ekspor hanya bisa disimpan sebagai .json, .txt, .ass, atau .srt.".to_string());
    }
    if let Some(parent) = target.parent() {
        if !parent.as_os_str().is_empty() && !parent.is_dir() {
            return Err(format!("Folder tujuan tidak ditemukan: {}", parent.display()));
        }
    }
    std::fs::write(target, content)
        .map_err(|e| format!("File tidak bisa ditulis ke {path}: {e}"))?;
    Ok(path)
}

#[tauri::command]
pub fn campaign_list_videos(app: tauri::AppHandle, folder: String) -> Result<serde_json::Value, String> {
    let root = std::path::Path::new(&folder);
    if !root.is_dir() {
        return Err("Folder footage tidak ditemukan.".to_string());
    }
    let exts = ["mp4", "mov", "mkv", "webm", "avi", "m4v"];
    let mut files: Vec<String> = Vec::new();
    let mut stack = vec![root.to_path_buf()];
    while let Some(dir) = stack.pop() {
        let entries = std::fs::read_dir(&dir).map_err(|e| format!("Folder tidak bisa dibaca: {e}"))?;
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_dir() {
                stack.push(path);
            } else if path
                .extension()
                .and_then(|v| v.to_str())
                .map(|v| exts.contains(&v.to_lowercase().as_str()))
                .unwrap_or(false)
            {
                files.push(path.to_string_lossy().to_string());
            }
            if files.len() >= 500 {
                break;
            }
        }
    }
    files.sort();
    // Scope asset protocol bawaan hanya folder app-data; file footage
    // pilihan pengguna (mis. F:\\...) wajib dibuka izinnya satu-satu,
    // kalau tidak preview MP4/MOV tampil hitam dan play tidak jalan.
    for file in &files { let _ = app.asset_protocol_scope().allow_file(file); }
    Ok(serde_json::json!({ "ok": true, "files": files }))
}

#[tauri::command]
pub fn campaign_probe_media(app: tauri::AppHandle, path: String) -> Result<serde_json::Value, String> {
    let output = std::process::Command::new(ffprobe_bin())
        .args([
            "-v", "error",
            "-show_entries", "format=duration:stream=codec_type,width,height",
            "-of", "json",
        ])
        .arg(&path)
        .output()
        .map_err(|e| format!("FFprobe tidak bisa dijalankan: {e}"))?;
    let parsed: serde_json::Value = serde_json::from_slice(&output.stdout)
        .map_err(|_| "Durasi video tidak terbaca.".to_string())?;
    let duration: f64 = parsed["format"]["duration"]
        .as_str()
        .and_then(|v| v.parse().ok())
        .ok_or_else(|| "Durasi video tidak terbaca.".to_string())?;
    // Resolusi video buat nilai gambar bersih di skor clipper.
    let video = parsed["streams"].as_array().and_then(|streams| {
        streams.iter().find(|stream| stream["codec_type"] == "video")
    });
    let width = video.and_then(|v| v["width"].as_u64());
    let height = video.and_then(|v| v["height"].as_u64());
    let _ = app.asset_protocol_scope().allow_file(&path);
    Ok(serde_json::json!({
        "ok": true,
        "durationSeconds": duration,
        "width": width,
        "height": height,
    }))
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CampaignCutPiece {
    pub id: String,
    pub source_path: String,
    pub role: String,
    pub start: f64,
    pub end: f64,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CampaignCutRequest {
    pub review_dir: String,
    pub pieces: Vec<CampaignCutPiece>,
}

/// Potong mentah tiap potongan jadi file sendiri di folder review
/// (hook/ isi/ cta/), dinormalkan 720x1280 supaya preview ringan dan
/// tahap gabung tinggal concat. Sumber tanpa audio diberi audio senyap.
#[tauri::command]
pub fn campaign_cut_pieces(app: tauri::AppHandle, request: CampaignCutRequest) -> Result<serde_json::Value, String> {
    if request.review_dir.trim().is_empty() {
        return Err("Pilih folder review dulu.".to_string());
    }
    if request.pieces.is_empty() {
        return Err("Belum ada potongan yang ditandai.".to_string());
    }
    let mut results = Vec::new();
    for piece in &request.pieces {
        let role = match piece.role.as_str() {
            "hook" | "isi" | "cta" => piece.role.as_str(),
            _ => "isi",
        };
        let dir = std::path::Path::new(&request.review_dir).join(role);
        let outcome = (|| -> Result<String, String> {
            std::fs::create_dir_all(&dir).map_err(|e| format!("Folder review gagal dibuat: {e}"))?;
            if !std::path::Path::new(&piece.source_path).is_file() {
                return Err("File sumber tidak ditemukan.".to_string());
            }
            let duration = piece.end - piece.start;
            if duration < 0.2 {
                return Err("Potongan terlalu pendek.".to_string());
            }
            let output = dir.join(format!("{}.mp4", safe_name(&piece.id)));
            let filter = "[0:v]scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280,setsar=1,fps=30[v]";
            let status = std::process::Command::new(ffmpeg_bin())
                .args(["-y", "-ss", &format!("{:.3}", piece.start.max(0.0)), "-t", &format!("{duration:.3}"), "-i"])
                .arg(&piece.source_path)
                .args(["-f", "lavfi", "-t", &format!("{duration:.3}"), "-i", "anullsrc=channel_layout=stereo:sample_rate=48000"])
                .args(["-filter_complex", filter, "-map", "[v]"])
                // Audio asli bila ada; kalau sumber senyap/tanpa audio,
                // map pertama gagal dan percobaan kedua memakai senyap.
                .args(["-map", "0:a?"])
                .args(["-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-c:a", "aac", "-b:a", "160k", "-shortest"])
                .arg(&output)
                .stderr(Stdio::null()).stdout(Stdio::null())
                .status()
                .map_err(|e| format!("FFmpeg tidak bisa dijalankan: {e}"))?;
            if !status.success() || !output.is_file() {
                // Ulangi dengan audio senyap penuh.
                let filter2 = "[0:v]scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280,setsar=1,fps=30[v]";
                let status2 = std::process::Command::new(ffmpeg_bin())
                    .args(["-y", "-ss", &format!("{:.3}", piece.start.max(0.0)), "-t", &format!("{duration:.3}"), "-i"])
                    .arg(&piece.source_path)
                    .args(["-f", "lavfi", "-t", &format!("{duration:.3}"), "-i", "anullsrc=channel_layout=stereo:sample_rate=48000"])
                    .args(["-filter_complex", filter2, "-map", "[v]", "-map", "1:a"])
                    .args(["-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-c:a", "aac", "-b:a", "160k", "-shortest"])
                    .arg(&output)
                    .stderr(Stdio::null()).stdout(Stdio::null())
                    .status()
                    .map_err(|e| format!("FFmpeg tidak bisa dijalankan: {e}"))?;
                if !status2.success() || !output.is_file() {
                    return Err("Potong mentah gagal. Periksa FFmpeg dan file sumbernya.".to_string());
                }
            }
            Ok(output.to_string_lossy().to_string())
        })();
        match outcome {
            Ok(cut_path) => { let _ = app.asset_protocol_scope().allow_file(&cut_path); results.push(serde_json::json!({ "id": piece.id, "ok": true, "cutPath": cut_path })) },
            Err(error) => results.push(serde_json::json!({ "id": piece.id, "ok": false, "cutPath": "", "error": error })),
        }
    }
    // Manifest review supaya foldernya bisa dicek manual di luar app.
    let manifest = std::path::Path::new(&request.review_dir).join("manifest-review.json");
    let _ = std::fs::write(&manifest, serde_json::json!({ "pieces": results }).to_string());
    Ok(serde_json::json!({ "ok": true, "results": results }))
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CampaignCaption {
    pub start: f64,
    pub end: f64,
    pub text: String,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CampaignPreviewProxyRequest {
    pub source_path: String,
    pub start: f64,
    pub end: f64,
}

fn preview_proxy_cache_name(source: &std::path::Path, start: f64, end: f64) -> String {
    use std::collections::hash_map::DefaultHasher;
    use std::hash::{Hash, Hasher};
    let meta = std::fs::metadata(source).ok();
    let mut hasher = DefaultHasher::new();
    source.to_string_lossy().hash(&mut hasher);
    meta.as_ref().map(|m| m.len()).unwrap_or(0).hash(&mut hasher);
    meta.and_then(|m| m.modified().ok())
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0)
        .hash(&mut hasher);
    ((start.max(0.0) * 1000.0).round() as i64).hash(&mut hasher);
    ((end.max(0.0) * 1000.0).round() as i64).hash(&mut hasher);
    format!("proxy-{:016x}.mp4", hasher.finish())
}

/// Proxy MP4 ringan per potongan untuk preview WebView.
/// MOV/HEVC/MKV sering tampil hitam di WebView Windows; proxy H.264
/// 540x960 + AAC selalu bisa diputar. Cache di folder temp app,
/// kunci dari path+ukuran+waktu ubah+rentang potongan.
#[tauri::command]
pub fn campaign_preview_proxy(app: tauri::AppHandle, request: CampaignPreviewProxyRequest) -> Result<serde_json::Value, String> {
    let source = std::path::Path::new(&request.source_path);
    if !source.is_file() {
        return Err("File sumber preview tidak ditemukan.".to_string());
    }
    let duration = request.end - request.start;
    if !(0.2..=3600.0).contains(&duration) {
        return Err("Rentang potongan preview tidak valid.".to_string());
    }
    let dir = std::env::temp_dir().join("lemo-campaign-proxy");
    std::fs::create_dir_all(&dir).map_err(|e| format!("Folder cache proxy gagal dibuat: {e}"))?;
    let output = dir.join(preview_proxy_cache_name(source, request.start, request.end));
    if output.is_file() && std::fs::metadata(&output).map(|m| m.len() > 1024).unwrap_or(false) {
        let _ = app.asset_protocol_scope().allow_file(&output);
        return Ok(serde_json::json!({ "ok": true, "proxyPath": output.to_string_lossy(), "cached": true }));
    }
    let tmp = dir.join(format!(".{}.part.mp4", preview_proxy_cache_name(source, request.start, request.end)));
    let filter = "[0:v]scale=540:960:force_original_aspect_ratio=increase,crop=540:960,setsar=1,fps=30,format=yuv420p[v]";
    let run = |silent: bool| -> Result<bool, String> {
        let mut cmd = std::process::Command::new(ffmpeg_bin());
        cmd.args(["-y", "-ss", &format!("{:.3}", request.start.max(0.0)), "-t", &format!("{duration:.3}"), "-i"])
            .arg(source)
            .args(["-f", "lavfi", "-t", &format!("{duration:.3}"), "-i", "anullsrc=channel_layout=stereo:sample_rate=48000"])
            .args(["-filter_complex", filter, "-map", "[v]"]);
        if silent { cmd.args(["-map", "1:a"]); } else { cmd.args(["-map", "0:a?"]); }
        let status = cmd
            .args(["-c:v", "libx264", "-profile:v", "baseline", "-level", "3.1", "-preset", "veryfast", "-crf", "28", "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart", "-shortest"])
            .arg(&tmp)
            .stderr(Stdio::null()).stdout(Stdio::null())
            .status()
            .map_err(|e| format!("FFmpeg tidak bisa dijalankan: {e}"))?;
        Ok(status.success() && tmp.is_file() && std::fs::metadata(&tmp).map(|m| m.len() > 1024).unwrap_or(false))
    };
    if !run(false)? && !run(true)? {
        let _ = std::fs::remove_file(&tmp);
        return Err("Proxy preview gagal dibuat. Periksa FFmpeg dan file sumbernya, atau potong mentah dulu ke folder review.".to_string());
    }
    std::fs::rename(&tmp, &output).map_err(|e| format!("Proxy preview gagal disimpan ke cache: {e}"))?;
    let _ = app.asset_protocol_scope().allow_file(&output);
    Ok(serde_json::json!({ "ok": true, "proxyPath": output.to_string_lossy(), "cached": false }))
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CampaignRenderRequest {
    pub output_dir: String,
    pub file_name: String,
    pub piece_paths: Vec<String>,
    #[serde(default)]
    pub piece_durations: Vec<f64>,
    #[serde(default)]
    pub captions: Vec<CampaignCaption>,
    #[serde(default)]
    pub description: String,
    /// Variasi render per klip final (crop/zoom, warna, posisi caption,
    /// teks hook) untuk mengurangi kesan konten berulang.
    #[serde(default)]
    pub variation: Option<CampaignRenderVariation>,
    #[serde(default)]
    pub show_hook_text: bool,
    /// Teks hook/judul cover tampil 2-3 detik pertama.
    #[serde(default = "default_hook_seconds")]
    pub hook_text_seconds: f64,
    /// Musik latar opsional; kosong = tanpa musik.
    #[serde(default)]
    pub music_path: String,
    /// Volume musik 0-50%; bawaan pelan 12% di bawah suara orangnya.
    #[serde(default = "default_music_volume")]
    pub music_volume_percent: f64,
    /// Fade in/out musik (detik), dijepit 0-3 dan maksimal separuh klip.
    #[serde(default = "default_music_fade")]
    pub music_fade_seconds: f64,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CampaignRenderVariation {
    #[serde(default)]
    pub preset: u32,
    #[serde(default = "default_zoom")]
    pub zoom: f64,
    #[serde(default)]
    pub crop_x: f64,
    #[serde(default)]
    pub crop_y: f64,
    #[serde(default)]
    pub brightness: f64,
    #[serde(default = "default_one")]
    pub contrast: f64,
    #[serde(default = "default_one")]
    pub saturation: f64,
    #[serde(default)]
    pub hue: f64,
    #[serde(default = "default_caption_bottom")]
    pub caption_bottom_percent: f64,
    #[serde(default)]
    pub caption_color: String,
    #[serde(default)]
    pub hook_text: String,
    #[serde(default = "default_hook_top")]
    pub hook_top_percent: f64,
    #[serde(default)]
    pub hook_color: String,
    /// Kotak warna ala Canva di belakang teks hook (lebar mengikuti kalimat).
    #[serde(default)]
    pub hook_box_color: String,
    #[serde(default)]
    pub hook_text_color: String,
    #[serde(default)]
    pub label: String,
}

fn default_zoom() -> f64 { 1.0 }
fn default_one() -> f64 { 1.0 }
fn default_caption_bottom() -> f64 { 22.0 }
fn default_hook_top() -> f64 { 6.0 }
fn default_hook_seconds() -> f64 { 3.0 }
fn default_music_volume() -> f64 { 12.0 }
fn default_music_fade() -> f64 { 1.0 }

/// Filter musik latar: diulang dari input `-stream_loop -1`, dipotong
/// pas durasi klip, volume pelan, fade in/out. `None` bila tanpa musik.
fn campaign_music_filter(
    input_index: usize,
    total_duration: f64,
    volume_percent: f64,
    fade_seconds: f64,
) -> Option<String> {
    if total_duration <= 0.1 {
        return None;
    }
    let volume = volume_percent.clamp(0.0, 50.0) / 100.0;
    let fade = fade_seconds.clamp(0.0, 3.0).min(total_duration / 2.0);
    let mut filter = format!(
        "[{input_index}:a]aresample=48000,atrim=duration={total_duration:.3},asetpts=PTS-STARTPTS,volume={volume:.3}"
    );
    if fade > 0.01 {
        let fade_out_start = (total_duration - fade).max(0.0);
        filter.push_str(&format!(
            ",afade=t=in:st=0:d={fade:.3},afade=t=out:st={fade_out_start:.3}:d={fade:.3}"
        ));
    }
    filter.push_str("[music]");
    Some(filter)
}

fn media_duration_seconds(path: &str) -> Option<f64> {
    let output = std::process::Command::new(ffprobe_bin())
        .args(["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0"])
        .arg(path)
        .output()
        .ok()?;
    String::from_utf8_lossy(&output.stdout).trim().parse::<f64>().ok()
        .filter(|duration| *duration > 0.1)
}

impl CampaignRenderVariation {
    /// Semua nilai dijepit ke rentang masuk akal di backend, jadi
    /// variasi tidak bisa membuat crop/warna/caption jadi lebay.
    fn clamped(&self) -> Self {
        let mut v = self.clone();
        v.zoom = v.zoom.clamp(1.0, 1.08);
        v.crop_x = v.crop_x.clamp(-0.04, 0.04);
        v.crop_y = v.crop_y.clamp(-0.04, 0.04);
        v.brightness = v.brightness.clamp(-0.03, 0.03);
        v.contrast = v.contrast.clamp(0.95, 1.08);
        v.saturation = v.saturation.clamp(0.9, 1.15);
        v.hue = v.hue.clamp(-3.0, 3.0);
        v.caption_bottom_percent = v.caption_bottom_percent.clamp(21.0, 31.0);
        v.hook_top_percent = v.hook_top_percent.clamp(4.0, 12.0);
        v.hook_text = v.hook_text.chars().take(72).collect();
        v
    }
}

fn ass_color_or(hex: &str, fallback: &str) -> String {
    let h = hex.trim().trim_start_matches('#');
    if h.len() == 6 && h.chars().all(|c| c.is_ascii_hexdigit()) {
        format!("&H00{}{}{}", &h[4..6], &h[2..4], &h[0..2]).to_uppercase()
    } else {
        fallback.to_string()
    }
}

/// Pecah teks hook jadi baris pendek; tiap baris kotaknya selebar kalimatnya.
fn hook_box_lines(text: &str) -> Vec<String> {
    let mut lines: Vec<String> = Vec::new();
    for word in text.split_whitespace() {
        match lines.last_mut() {
            Some(last) if last.chars().count() + 1 + word.chars().count() <= 22 => {
                last.push(' ');
                last.push_str(word);
            }
            _ => lines.push(word.to_string()),
        }
    }
    lines.truncate(3);
    lines
}

/// #rrggbb -> warna ASS &H00BBGGRR; tidak valid = putih.
fn ass_color(hex: &str) -> String {
    let h = hex.trim().trim_start_matches('#');
    if h.len() == 6 && h.chars().all(|c| c.is_ascii_hexdigit()) {
        format!("&H00{}{}{}", &h[4..6], &h[2..4], &h[0..2]).to_uppercase()
    } else {
        "&H00FFFFFF".to_string()
    }
}

fn ass_time(seconds: f64) -> String {
    let s = seconds.max(0.0);
    let h = (s / 3600.0) as u32;
    let m = ((s % 3600.0) / 60.0) as u32;
    let sec = s % 60.0;
    format!("{h}:{m:02}:{sec:05.2}")
}

fn build_ass(
    captions: &[CampaignCaption],
    variation: Option<&CampaignRenderVariation>,
    show_hook_text: bool,
    hook_text_seconds: f64,
) -> String {
    let v = variation.map(|v| v.clamped());
    // Posisi caption ikut variasi, tetap di atas zona keranjang.
    let caption_margin_v = v.as_ref()
        .map(|v| (v.caption_bottom_percent / 100.0 * 1920.0).round() as i64)
        .unwrap_or(420);
    let caption_color = v.as_ref().map(|v| ass_color(&v.caption_color))
        .unwrap_or_else(|| "&H00FFFFFF".to_string());
    let hook_margin_v = v.as_ref()
        .map(|v| (v.hook_top_percent / 100.0 * 1920.0).round() as i64)
        .unwrap_or(115);
    // Teks hook dalam kotak warna ala Canva: BorderStyle 3 = kotak
    // buram di belakang teks, lebarnya mengikuti tiap baris kalimat.
    let hook_text_color = v.as_ref()
        .map(|v| ass_color_or(&v.hook_text_color, "&H00111111"))
        .unwrap_or_else(|| "&H00111111".to_string());
    let hook_box_color = v.as_ref()
        .map(|v| ass_color_or(&v.hook_box_color, "&H001FD2FF"))
        .unwrap_or_else(|| "&H001FD2FF".to_string());
    let mut ass = format!(
        "[Script Info]\nScriptType: v4.00+\nPlayResX: 1080\nPlayResY: 1920\n\n\
         [V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n\
         Style: Caption,Arial,64,{caption_color},&H000000FF,&H00000000,&H64000000,-1,0,0,0,100,100,0,0,1,4,1,2,60,60,{caption_margin_v},1\n\
         Style: Hook,Arial,58,{hook_text_color},&H000000FF,{hook_box_color},{hook_box_color},-1,0,0,0,100,100,0,0,3,16,0,8,60,60,{hook_margin_v},1\n\n\
         [Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n"
    );
    // Teks hook overlay 3 detik pertama, beda tiap klip final.
    if show_hook_text {
        if let Some(v) = &v {
            let hook = v.hook_text.trim().replace(['\n', '\r'], " ").replace('{', "(").replace('}', ")");
            if !hook.is_empty() {
                ass.push_str(&format!(
                    "Dialogue: 1,{},{},Hook,,0,0,0,,{}\n",
                    ass_time(0.0),
                    ass_time(hook_text_seconds.clamp(2.0, 3.0)),
                    hook_box_lines(&hook).join("\\N")
                ));
            }
        }
    }
    for caption in captions {
        if caption.text.trim().is_empty() || caption.end <= caption.start {
            continue;
        }
        let text = caption.text.replace(['\n', '\r'], " ").replace('{', "(").replace('}', ")");
        ass.push_str(&format!(
            "Dialogue: 0,{},{},Caption,,0,0,0,,{}\n",
            ass_time(caption.start),
            ass_time(caption.end),
            text.trim()
        ));
    }
    ass
}

/// Tahap 2 satu klip final: concat potongan disetujui (sudah seragam
/// 720x1280 dari Tahap 1), upscale 1080x1920, caption terbakar di atas
/// zona keranjang, plus file deskripsi .txt di sampingnya.
#[tauri::command]
pub fn campaign_render_one(app: tauri::AppHandle, request: CampaignRenderRequest) -> Result<serde_json::Value, String> {
    if request.output_dir.trim().is_empty() {
        return Err("Pilih folder hasil dulu.".to_string());
    }
    if request.piece_paths.is_empty() {
        return Err("Belum ada potongan disetujui untuk digabung.".to_string());
    }
    for path in &request.piece_paths {
        if !std::path::Path::new(path).is_file() {
            return Err(format!("Potongan tidak ditemukan: {path}"));
        }
    }
    let music_path = request.music_path.trim();
    if !music_path.is_empty() && !std::path::Path::new(music_path).is_file() {
        return Err(format!("File musik latar tidak ditemukan: {music_path}"));
    }
    let out_dir = std::path::Path::new(&request.output_dir);
    std::fs::create_dir_all(out_dir).map_err(|e| format!("Folder hasil gagal dibuat: {e}"))?;
    let stem = safe_name(&request.file_name);
    let output = out_dir.join(format!("{stem}.mp4"));
    let ass_path = out_dir.join(format!(".{stem}.ass"));
    std::fs::write(&ass_path, build_ass(&request.captions, request.variation.as_ref(), request.show_hook_text, request.hook_text_seconds))
        .map_err(|e| format!("Caption gagal ditulis: {e}"))?;

    let mut cmd = std::process::Command::new(ffmpeg_bin());
    cmd.arg("-y");
    for path in &request.piece_paths {
        cmd.arg("-i").arg(path);
    }
    let n = request.piece_paths.len();
    // Musik latar jadi input terakhir dan diulang bila lebih pendek
    // dari klip final; filter-nya memotong pas durasi total.
    if !music_path.is_empty() {
        cmd.args(["-stream_loop", "-1", "-i"]).arg(music_path);
    }
    let planned_total: f64 = request.piece_paths.iter().enumerate().map(|(i, path)| {
        request.piece_durations.get(i).copied().filter(|d| *d > 0.1)
            .or_else(|| media_duration_seconds(path))
            .unwrap_or(0.0)
    }).sum();
    let mut filter = String::new();
    for i in 0..n {
        // Durasi rencana per bagian (target durasi klip final): pangkas
        // Isi/Ending di render, Hook/CTA tetap utuh dari frontend.
        let dur = request.piece_durations.get(i).copied().filter(|d| *d > 0.1);
        let trim_v = dur.map(|d| format!("trim=duration={d:.3},setpts=PTS-STARTPTS,")).unwrap_or_default();
        let trim_a = dur.map(|d| format!("atrim=duration={d:.3},asetpts=PTS-STARTPTS,")).unwrap_or_default();
        // Variasi crop/zoom + warna per klip final (dijepit masuk akal).
        let v = request.variation.as_ref().map(|v| v.clamped());
        let (zoom, crop_x, crop_y) = v.as_ref()
            .map(|v| (v.zoom, v.crop_x, v.crop_y)).unwrap_or((1.0, 0.0, 0.0));
        let scaled_w = ((1080.0 * zoom / 2.0).round() as i64 * 2).max(1080);
        let scaled_h = ((1920.0 * zoom / 2.0).round() as i64 * 2).max(1920);
        let crop_px_x = (((scaled_w - 1080) as f64 / 2.0) + crop_x * 1080.0)
            .round().clamp(0.0, (scaled_w - 1080) as f64) as i64;
        let crop_px_y = (((scaled_h - 1920) as f64 / 2.0) + crop_y * 1920.0)
            .round().clamp(0.0, (scaled_h - 1920) as f64) as i64;
        let color = v.as_ref().map(|v| format!(
            ",eq=brightness={:.3}:contrast={:.3}:saturation={:.3},hue=h={:.2}",
            v.brightness, v.contrast, v.saturation, v.hue
        )).unwrap_or_default();
        filter.push_str(&format!(
            "[{i}:v]{trim_v}scale={scaled_w}:{scaled_h}:force_original_aspect_ratio=increase,crop=1080:1920:{crop_px_x}:{crop_px_y},setsar=1,fps=30{color}[v{i}];[{i}:a]{trim_a}aresample=48000[a{i}];"
        ));
    }
    for i in 0..n {
        filter.push_str(&format!("[v{i}][a{i}]"));
    }
    let ass_escaped = ass_path
        .to_string_lossy()
        .replace('\\', "/")
        .replace(':', "\\:")
        .replace('\'', "\\'");
    filter.push_str(&format!(
        "concat=n={n}:v=1:a=1[vcat][acat];[vcat]subtitles='{ass_escaped}'[vout]"
    ));
    // Campur musik pelan di bawah suara asli; limiter menjaga hasil
    // campuran tidak pecah. Tanpa musik, audio concat apa adanya.
    let music_filter = if music_path.is_empty() {
        None
    } else {
        campaign_music_filter(n, planned_total, request.music_volume_percent, request.music_fade_seconds)
    };
    let audio_map = if let Some(music_filter) = music_filter {
        filter.push_str(&format!(
            ";{music_filter};[acat][music]amix=inputs=2:duration=first:dropout_transition=0:normalize=0,alimiter=limit=0.95[aout]"
        ));
        "[aout]"
    } else {
        "[acat]"
    };
    let status = cmd
        .args(["-filter_complex", &filter, "-map", "[vout]", "-map", audio_map])
        .args(["-c:v", "libx264", "-preset", "veryfast", "-crf", "19", "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart"])
        .arg(&output)
        .stderr(Stdio::null()).stdout(Stdio::null())
        .status()
        .map_err(|e| format!("FFmpeg tidak bisa dijalankan: {e}"))?;
    let _ = std::fs::remove_file(&ass_path);
    if !status.success() || !output.is_file() {
        return Err("Render klip final gagal. Periksa FFmpeg dan potongannya.".to_string());
    }
    // Cover otomatis: frame detik pertama klip final (teks hook/judul
    // sudah terbakar di situ) jadi JPG di samping MP4-nya.
    let cover_path = out_dir.join(format!("{stem}-cover.jpg"));
    let cover_status = std::process::Command::new(ffmpeg_bin())
        .args(["-y", "-ss", "1.0", "-i"])
        .arg(&output)
        .args(["-frames:v", "1", "-q:v", "3"])
        .arg(&cover_path)
        .stderr(Stdio::null()).stdout(Stdio::null())
        .status();
    let cover_ok = cover_status.map(|st| st.success()).unwrap_or(false) && cover_path.is_file();
    if cover_ok {
        let _ = app.asset_protocol_scope().allow_file(&cover_path);
    }
    let description_path = out_dir.join(format!("{stem}.txt"));
    std::fs::write(&description_path, &request.description)
        .map_err(|e| format!("Deskripsi gagal ditulis: {e}"))?;
    let _ = app.asset_protocol_scope().allow_file(&output);
    Ok(serde_json::json!({
        "ok": true,
        "outputPath": output.to_string_lossy(),
        "descriptionPath": description_path.to_string_lossy(),
        "coverPath": if cover_ok { cover_path.to_string_lossy().to_string() } else { String::new() },
        "musicPath": music_path,
        "musicVolumePercent": request.music_volume_percent.clamp(0.0, 50.0),
        "musicFadeSeconds": request.music_fade_seconds.clamp(0.0, 3.0),
    }))
}


#[cfg(test)]
mod campaign_hook_box_tests {
    use super::{build_ass, hook_box_lines, CampaignRenderVariation};

    #[test]
    fn hook_lines_follow_sentence_length() {
        assert_eq!(hook_box_lines("Stop jangan beli heels sebelum lihat ini"),
            vec!["Stop jangan beli heels", "sebelum lihat ini"]);
        assert_eq!(hook_box_lines("Heels nyaman!"), vec!["Heels nyaman!"]);
        assert!(hook_box_lines("").is_empty());
    }

    #[test]
    fn hook_style_is_color_box() {
        let variation: CampaignRenderVariation = serde_json::from_value(serde_json::json!({
            "hookText": "Stop jangan beli heels sebelum lihat ini",
            "hookBoxColor": "#ffd21f",
            "hookTextColor": "#111111",
        })).expect("variation deserializes");
        let ass = build_ass(&[], Some(&variation), true, 3.0);
        // BorderStyle 3 (kotak buram), BackColour kuning ASS &H001FD2FF.
        assert!(ass.contains(",3,16,0,8,"), "{ass}");
        assert!(ass.contains("&H001FD2FF"), "{ass}");
        assert!(ass.contains("Stop jangan beli heels\\Nsebelum lihat ini"), "{ass}");
    }
}

#[cfg(test)]
mod campaign_music_tests {
    use super::{campaign_music_filter, CampaignRenderRequest};

    #[test]
    fn music_defaults_are_quiet_with_fade() {
        let request: CampaignRenderRequest = serde_json::from_value(serde_json::json!({
            "outputDir": "/tmp/hasil",
            "fileName": "klip-01",
            "piecePaths": ["/tmp/hook.mp4"],
        })).expect("request lama tetap terbaca");
        assert_eq!(request.music_path, "");
        assert_eq!(request.music_volume_percent, 12.0);
        assert_eq!(request.music_fade_seconds, 1.0);
    }

    #[test]
    fn music_filter_trims_volume_and_fades() {
        let filter = campaign_music_filter(3, 30.0, 12.0, 1.0).expect("filter musik");
        assert!(filter.contains("[3:a]aresample=48000,atrim=duration=30.000"), "{filter}");
        assert!(filter.contains("volume=0.120"), "{filter}");
        assert!(filter.contains("afade=t=in:st=0:d=1.000"), "{filter}");
        assert!(filter.contains("afade=t=out:st=29.000:d=1.000"), "{filter}");
        // Volume/fade lebay dijepit; klip pendek fade maksimal separuhnya.
        let clamped = campaign_music_filter(1, 4.0, 100.0, 99.0).expect("filter jepit");
        assert!(clamped.contains("volume=0.500"), "{clamped}");
        assert!(clamped.contains("afade=t=out:st=2.000:d=2.000"), "{clamped}");
        // Fade 0 = tanpa afade.
        let no_fade = campaign_music_filter(1, 10.0, 12.0, 0.0).expect("filter tanpa fade");
        assert!(!no_fade.contains("afade"), "{no_fade}");
    }
}
