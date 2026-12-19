//! Captions module: merged from the `caption-maker` repository.
//!
//! The rendering engine lives in the local `caption-core` crate
//! (`crates/caption-core`). Whisper transcription stays behind the
//! optional `captions-whisper` Cargo feature of this package, so the
//! default build needs no cmake/clang/whisper.cpp toolchain.

use caption_core::{
    builtin_presets, find_preset, group_words, render_ass_with_preset, PresetOptions,
    VideoGeometry, Word,
};
use serde::Serialize;

#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CaptionPresetSummary {
    pub id: String,
    pub name: String,
    pub category: String,
    pub font_family: String,
    pub words_per_line: u8,
}

fn preset_summaries() -> Result<Vec<CaptionPresetSummary>, String> {
    Ok(builtin_presets()?
        .into_iter()
        .map(|preset| CaptionPresetSummary {
            id: preset.id,
            name: preset.name,
            category: preset.category.as_str().to_string(),
            font_family: preset.font.family,
            words_per_line: preset.words_per_line,
        })
        .collect())
}

fn render_ass_from_words_json(
    words_json: &str,
    preset_id: &str,
    width: u32,
    height: u32,
) -> Result<String, String> {
    if width == 0 || height == 0 {
        return Err("Video width and height must be greater than zero.".to_string());
    }
    let words: Vec<Word> = serde_json::from_str(words_json).map_err(|error| {
        format!(
            "Words JSON is invalid: {error}. Expected an array of \
             {{\"text\": \"...\", \"start_ms\": 0, \"end_ms\": 500}} objects."
        )
    })?;
    if words.is_empty() {
        return Err("Words JSON contains no words.".to_string());
    }
    if let Some(word) = words.iter().find(|word| word.end_ms <= word.start_ms) {
        return Err(format!(
            "Word \"{}\" ends at or before it starts ({}ms..{}ms).",
            word.text, word.start_ms, word.end_ms
        ));
    }
    let preset = find_preset(preset_id)?;
    let groups = group_words(&words, preset.words_per_line_enum()?);
    Ok(render_ass_with_preset(
        &groups,
        &preset,
        VideoGeometry { width, height },
        &PresetOptions::default(),
    ))
}

#[tauri::command]
pub fn list_caption_presets() -> Result<Vec<CaptionPresetSummary>, String> {
    preset_summaries()
}

#[tauri::command]
pub fn render_caption_ass(
    words_json: String,
    preset_id: String,
    width: u32,
    height: u32,
) -> Result<String, String> {
    render_ass_from_words_json(&words_json, &preset_id, width, height)
}

#[cfg(test)]
mod tests {
    use super::{preset_summaries, render_ass_from_words_json};

    const WORDS_JSON: &str = r#"[
        {"text": "sepatu", "start_ms": 0, "end_ms": 400},
        {"text": "kotor", "start_ms": 450, "end_ms": 900},
        {"text": "langsung", "start_ms": 950, "end_ms": 1400},
        {"text": "bersih", "start_ms": 1450, "end_ms": 1900}
    ]"#;

    #[test]
    fn lists_all_builtin_presets() {
        let presets = preset_summaries().expect("builtin presets load");
        assert_eq!(presets.len(), 12);
        assert!(presets.iter().any(|preset| preset.id == "kata-tebal-putih"));
    }

    #[test]
    fn renders_ass_from_words_json() {
        let ass = render_ass_from_words_json(WORDS_JSON, "kata-tebal-putih", 1080, 1920)
            .expect("render succeeds");
        assert!(ass.contains("[Script Info]"));
        assert!(ass.contains("PlayResX: 1080"));
        assert!(ass.contains("PlayResY: 1920"));
        // kata-tebal-putih is an uppercase preset.
        assert!(ass.contains("SEPATU"));
    }

    #[test]
    fn rejects_unknown_preset_and_bad_words() {
        assert!(render_ass_from_words_json(WORDS_JSON, "tidak-ada", 1080, 1920).is_err());
        assert!(render_ass_from_words_json("[]", "kata-tebal-putih", 1080, 1920).is_err());
        assert!(render_ass_from_words_json("bukan json", "kata-tebal-putih", 1080, 1920).is_err());
        assert!(render_ass_from_words_json(
            r#"[{"text":"x","start_ms":500,"end_ms":500}]"#,
            "kata-tebal-putih",
            1080,
            1920
        )
        .is_err());
    }
}
