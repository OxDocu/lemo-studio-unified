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
use std::path::PathBuf;
use std::process::{Command, Stdio};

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

/// Locate `sidecars/clip-pro/cli.py`: explicit env override first,
/// then relative to the working directory and the executable (dev runs
/// from the repo root or `src-tauri/`, bundled runs beside the app).
fn sidecar_cli_path() -> Result<PathBuf, String> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(dir) = std::env::var("LEMO_CLIP_PRO_DIR") {
        candidates.push(PathBuf::from(dir).join("cli.py"));
    }
    if let Ok(cwd) = std::env::current_dir() {
        candidates.push(cwd.join("sidecars/clip-pro/cli.py"));
        candidates.push(cwd.join("../sidecars/clip-pro/cli.py"));
    }
    if let Ok(exe) = std::env::current_exe() {
        let mut dir = exe.parent().map(|parent| parent.to_path_buf());
        for _ in 0..4 {
            if let Some(current) = dir {
                candidates.push(current.join("sidecars/clip-pro/cli.py"));
                dir = current.parent().map(|parent| parent.to_path_buf());
            }
        }
    }
    candidates
        .into_iter()
        .find(|candidate| candidate.is_file())
        .ok_or_else(|| {
            "Clipper sidecar not found (sidecars/clip-pro/cli.py). \
             Set LEMO_CLIP_PRO_DIR to its folder."
                .to_string()
        })
}

fn python_candidates() -> Vec<String> {
    let mut candidates = Vec::new();
    if let Ok(python) = std::env::var("LEMO_PYTHON") {
        candidates.push(python);
    }
    candidates.push("python3".to_string());
    candidates.push("python".to_string());
    candidates
}

fn run_sidecar(command: &str, request_json: Option<&str>) -> Result<serde_json::Value, String> {
    let cli = sidecar_cli_path()?;
    let mut last_error = String::new();
    for python in python_candidates() {
        let mut child = match Command::new(&python)
            .arg(&cli)
            .arg(command)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
        {
            Ok(child) => child,
            Err(error) => {
                last_error = format!("{python}: {error}");
                continue;
            }
        };
        if let Some(payload) = request_json {
            if let Some(stdin) = child.stdin.as_mut() {
                let _ = stdin.write_all(payload.as_bytes());
            }
        }
        let output = child
            .wait_with_output()
            .map_err(|error| format!("Clipper sidecar failed to finish: {error}"))?;
        return parse_sidecar_response(&output.stdout, &output.stderr);
    }
    Err(format!(
        "Python 3 was not found ({last_error}). Install Python 3 and the \
         sidecar requirements (sidecars/clip-pro/requirements.txt), \
         or set LEMO_PYTHON to the interpreter path."
    ))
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

#[tauri::command]
pub fn clipper_probe() -> Result<serde_json::Value, String> {
    run_sidecar("probe", None)
}

#[tauri::command]
pub fn run_clipper(request: RunClipperRequest) -> Result<serde_json::Value, String> {
    validate_request(&request)?;
    let payload = serde_json::json!({
        "inputPath": request.input_path,
        "outputDir": request.output_dir,
        "engine": request.engine,
        "hookText": request.hook_text,
        "clipDuration": request.clip_duration,
        "maxClips": request.max_clips,
    })
    .to_string();
    run_sidecar("clip", Some(&payload))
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
