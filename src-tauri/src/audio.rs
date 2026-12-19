//! Audio module: merged from the `voice-audio-studio` repository.
//!
//! The DSP engine is the original Python `audio_engine` package, copied
//! unchanged into `sidecars/voice-audio/` (GUI, output WAVs, and
//! benchmarks were not copied). These commands spawn its JSON in/out
//! wrapper (`cli.py`) as a local process; Python 3 with the sidecar's
//! `requirements.txt` installed is required at runtime.

use serde::Deserialize;
use std::io::Write;
use std::path::PathBuf;
use std::process::{Command, Stdio};

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessAudioRequest {
    pub input_path: String,
    pub output_path: String,
    #[serde(default = "default_true")]
    pub hum_removal: bool,
    #[serde(default)]
    pub noise_reduction: bool,
    #[serde(default)]
    pub breath_reduction: bool,
    #[serde(default)]
    pub eq_preset: Option<String>,
    #[serde(default)]
    pub compressor_preset: Option<String>,
    #[serde(default)]
    pub mastering: bool,
    #[serde(default = "default_target_lufs")]
    pub target_lufs: f64,
    #[serde(default = "default_max_true_peak")]
    pub max_true_peak_dbtp: f64,
}

fn default_true() -> bool {
    true
}
fn default_target_lufs() -> f64 {
    -14.0
}
fn default_max_true_peak() -> f64 {
    -1.0
}

fn validate_request(request: &ProcessAudioRequest) -> Result<(), String> {
    if request.input_path.trim().is_empty() {
        return Err("Input WAV path is required.".to_string());
    }
    if request.output_path.trim().is_empty() {
        return Err("Output WAV path is required.".to_string());
    }
    if request.input_path.trim() == request.output_path.trim() {
        return Err("Output path must not overwrite the input WAV.".to_string());
    }
    if !(-70.0..=-5.0).contains(&request.target_lufs) {
        return Err("Target loudness must be between -70 and -5 LUFS.".to_string());
    }
    Ok(())
}

/// Locate `sidecars/voice-audio/cli.py`: explicit env override first,
/// then relative to the working directory and the executable (dev runs
/// from the repo root or `src-tauri/`, bundled runs beside the app).
fn sidecar_cli_path() -> Result<PathBuf, String> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(dir) = std::env::var("LEMO_VOICE_AUDIO_DIR") {
        candidates.push(PathBuf::from(dir).join("cli.py"));
    }
    if let Ok(cwd) = std::env::current_dir() {
        candidates.push(cwd.join("sidecars/voice-audio/cli.py"));
        candidates.push(cwd.join("../sidecars/voice-audio/cli.py"));
    }
    if let Ok(exe) = std::env::current_exe() {
        let mut dir = exe.parent().map(|parent| parent.to_path_buf());
        for _ in 0..4 {
            if let Some(current) = dir {
                candidates.push(current.join("sidecars/voice-audio/cli.py"));
                dir = current.parent().map(|parent| parent.to_path_buf());
            }
        }
    }
    candidates
        .into_iter()
        .find(|candidate| candidate.is_file())
        .ok_or_else(|| {
            "Voice audio sidecar not found (sidecars/voice-audio/cli.py). \
             Set LEMO_VOICE_AUDIO_DIR to its folder."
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
            .map_err(|error| format!("Audio sidecar failed to finish: {error}"))?;
        return parse_sidecar_response(&output.stdout, &output.stderr);
    }
    Err(format!(
        "Python 3 was not found ({last_error}). Install Python 3 and the \
         sidecar requirements (sidecars/voice-audio/requirements.txt), \
         or set LEMO_PYTHON to the interpreter path."
    ))
}

fn parse_sidecar_response(stdout: &[u8], stderr: &[u8]) -> Result<serde_json::Value, String> {
    let text = String::from_utf8_lossy(stdout);
    let value: serde_json::Value = serde_json::from_str(text.trim()).map_err(|_| {
        format!(
            "Audio sidecar returned invalid output. stderr: {}",
            String::from_utf8_lossy(stderr).trim()
        )
    })?;
    if value.get("ok").and_then(|ok| ok.as_bool()) == Some(true) {
        Ok(value)
    } else {
        Err(value
            .get("error")
            .and_then(|error| error.as_str())
            .unwrap_or("Audio sidecar reported an unknown error.")
            .to_string())
    }
}

#[tauri::command]
pub fn list_audio_presets() -> Result<serde_json::Value, String> {
    run_sidecar("presets", None)
}

#[tauri::command]
pub fn process_audio(request: ProcessAudioRequest) -> Result<serde_json::Value, String> {
    validate_request(&request)?;
    let payload = serde_json::json!({
        "inputPath": request.input_path,
        "outputPath": request.output_path,
        "humRemoval": request.hum_removal,
        "noiseReduction": request.noise_reduction,
        "breathReduction": request.breath_reduction,
        "eqPreset": request.eq_preset,
        "compressorPreset": request.compressor_preset,
        "mastering": request.mastering,
        "targetLufs": request.target_lufs,
        "maxTruePeakDbtp": request.max_true_peak_dbtp,
    })
    .to_string();
    run_sidecar("process", Some(&payload))
}

#[cfg(test)]
mod tests {
    use super::{parse_sidecar_response, validate_request, ProcessAudioRequest};

    fn request(input: &str, output: &str) -> ProcessAudioRequest {
        serde_json::from_value(serde_json::json!({
            "inputPath": input,
            "outputPath": output,
        }))
        .expect("request deserializes with defaults")
    }

    #[test]
    fn request_defaults_match_sidecar() {
        let request = request("in.wav", "out.wav");
        assert!(request.hum_removal);
        assert!(!request.mastering);
        assert_eq!(request.target_lufs, -14.0);
        assert!(validate_request(&request).is_ok());
    }

    #[test]
    fn rejects_empty_and_overwriting_paths() {
        assert!(validate_request(&request("", "out.wav")).is_err());
        assert!(validate_request(&request("in.wav", "")).is_err());
        assert!(validate_request(&request("same.wav", "same.wav")).is_err());
    }

    #[test]
    fn parses_ok_and_error_responses() {
        let ok = parse_sidecar_response(br#"{"ok":true,"steps":["hum_removal"]}"#, b"")
            .expect("ok response parses");
        assert_eq!(ok["steps"][0], "hum_removal");
        let error = parse_sidecar_response(
            br#"{"ok":false,"error":"FileNotFoundError: nope"}"#,
            b"",
        )
        .expect_err("error response becomes Err");
        assert!(error.contains("FileNotFoundError"));
        assert!(parse_sidecar_response(b"bukan json", b"traceback").is_err());
    }
}
