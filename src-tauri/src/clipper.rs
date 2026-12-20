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
use std::io::Write;
use std::process::Stdio;

const ENGINES: [&str; 4] = ["single", "dual", "multi", "auto"];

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
) -> Result<serde_json::Value, String> {
    let payload = serde_json::json!({
        "inputPath": input_path.to_string_lossy(),
        "initialPrompt": initial_prompt.chars().take(800).collect::<String>(),
        "language": "id",
    })
    .to_string();
    run_sidecar(app, "transcribe", Some(&payload))
}

#[tauri::command]
pub fn clipper_probe(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    run_sidecar(&app, "probe", None)
}

#[tauri::command]
pub fn run_clipper(
    app: tauri::AppHandle,
    request: RunClipperRequest,
) -> Result<serde_json::Value, String> {
    validate_request(&request)?;
    let payload = serde_json::json!({
        "inputPath": request.input_path,
        "outputDir": request.output_dir,
        "engine": request.engine,
        "hookText": request.hook_text,
        "clipDuration": request.clip_duration,
        "maxClips": request.max_clips,
        "segments": request.segments,
        "moments": request.moments,
    })
    .to_string();
    run_sidecar(&app, "clip", Some(&payload))
}

#[cfg(test)]
mod tests {
    use super::{parse_sidecar_response, validate_request, RunClipperRequest};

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
    let payload = serde_json::json!({
        "inputPath": request.input_path,
        "language": request.language.unwrap_or_else(|| "id".to_string()),
        "initialPrompt": "",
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
