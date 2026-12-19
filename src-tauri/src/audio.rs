//! Audio module: merged from the `voice-audio-studio` repository.
//!
//! The DSP engine is the original Python `audio_engine` package, copied
//! unchanged into `sidecars/voice-audio/` (GUI, output WAVs, and
//! benchmarks were not copied). These commands spawn its JSON in/out
//! wrapper (`cli.py`) as a local process; Python 3 with the sidecar's
//! `requirements.txt` installed is required at runtime.

use serde::Deserialize;
use std::io::Write;
use std::process::Stdio;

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

fn run_sidecar(
    app: &tauri::AppHandle,
    command: &str,
    request_json: Option<&str>,
) -> Result<serde_json::Value, String> {
    let cli = crate::python_sidecar::sidecar_cli_path(Some(app), "LEMO_VOICE_AUDIO_DIR", "sidecars/voice-audio")?;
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
        .map_err(|error| format!("Audio sidecar failed to finish: {error}"))?;
    parse_sidecar_response(&output.stdout, &output.stderr)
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
pub fn list_audio_presets(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    run_sidecar(&app, "presets", None)
}

#[tauri::command]
pub fn process_audio(
    app: tauri::AppHandle,
    request: ProcessAudioRequest,
) -> Result<serde_json::Value, String> {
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
    run_sidecar(&app, "process", Some(&payload))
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
