//! Skills/Rules module: merged from the `affiliate-video-skills` repository.
//!
//! Skill text files live in `resources/skills/` (Markdown, HTML starters,
//! helper scripts; binary gallery/character images were not copied).
//! `resources/skills/skills.json` is the generated index and is embedded
//! here with `include_str!` so listing never scans the filesystem; file
//! contents are read from the skills directory at runtime.

use serde::{Deserialize, Serialize};
use std::path::PathBuf;

const SKILLS_INDEX_JSON: &str = include_str!("../../resources/skills/skills.json");

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillEntry {
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub description: String,
    pub main_file: Option<String>,
    #[serde(default)]
    pub files: Vec<String>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub global: bool,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillsIndex {
    pub generated_from: String,
    pub skill_count: usize,
    pub skills: Vec<SkillEntry>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillContent {
    pub id: String,
    pub title: String,
    pub file: String,
    pub content: String,
}

pub fn parse_index() -> Result<SkillsIndex, String> {
    serde_json::from_str(SKILLS_INDEX_JSON)
        .map_err(|error| format!("Embedded skills index is invalid: {error}"))
}

fn find_skill<'a>(index: &'a SkillsIndex, id: &str) -> Result<&'a SkillEntry, String> {
    if id.is_empty()
        || id.contains('/')
        || id.contains('\\')
        || id.contains("..")
        || !id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Err(format!("Invalid skill id: {id}"));
    }
    index
        .skills
        .iter()
        .find(|skill| skill.id == id)
        .ok_or_else(|| format!("Unknown skill: {id}"))
}

/// Locate `resources/skills/`: explicit env override, Tauri resource dir
/// (bundled), working directory / executable ancestors (dev), and finally
/// the compile-time manifest dir so `cargo test` in `src-tauri` works.
fn skills_dir(app: Option<&tauri::AppHandle>) -> Result<PathBuf, String> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(dir) = std::env::var("LEMO_SKILLS_DIR") {
        candidates.push(PathBuf::from(dir));
    }
    if let Some(app) = app {
        use tauri::Manager;
        if let Ok(resource_dir) = app.path().resource_dir() {
            candidates.push(resource_dir.join("skills"));
            candidates.push(resource_dir.join("resources/skills"));
        }
    }
    if let Ok(cwd) = std::env::current_dir() {
        candidates.push(cwd.join("resources/skills"));
        candidates.push(cwd.join("../resources/skills"));
    }
    if let Ok(exe) = std::env::current_exe() {
        let mut dir = exe.parent().map(|parent| parent.to_path_buf());
        for _ in 0..4 {
            if let Some(current) = dir {
                candidates.push(current.join("skills"));
                candidates.push(current.join("resources/skills"));
                dir = current.parent().map(|parent| parent.to_path_buf());
            }
        }
    }
    candidates.push(PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../resources/skills"));
    candidates
        .into_iter()
        .find(|candidate| candidate.join("skills.json").is_file())
        .ok_or_else(|| {
            "Skills folder not found. Set LEMO_SKILLS_DIR to the resources/skills folder."
                .to_string()
        })
}

pub fn read_skill_from(
    dir: &std::path::Path,
    index: &SkillsIndex,
    id: &str,
    file: Option<&str>,
) -> Result<SkillContent, String> {
    let skill = find_skill(index, id)?;
    let relative = match file {
        Some(requested) => {
            // Only files listed in the index for this skill may be read;
            // this rejects traversal and anything outside the skill.
            if !skill.files.iter().any(|listed| listed == requested) {
                return Err(format!("File {requested} is not part of skill {id}."));
            }
            requested.to_string()
        }
        None => skill
            .main_file
            .clone()
            .ok_or_else(|| format!("Skill {id} has no main file."))?,
    };
    let path = if skill.global {
        dir.join(&relative)
    } else {
        dir.join(&skill.id).join(&relative)
    };
    let content = std::fs::read_to_string(&path)
        .map_err(|error| format!("Could not read {}: {error}", path.display()))?;
    Ok(SkillContent {
        id: skill.id.clone(),
        title: skill.title.clone(),
        file: relative,
        content,
    })
}

#[tauri::command]
pub fn list_skills() -> Result<SkillsIndex, String> {
    parse_index()
}

#[tauri::command]
pub fn read_skill(
    app: tauri::AppHandle,
    id: String,
    file: Option<String>,
) -> Result<SkillContent, String> {
    let index = parse_index()?;
    let dir = skills_dir(Some(&app))?;
    read_skill_from(&dir, &index, &id, file.as_deref())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn index_lists_global_rules_and_skills() {
        let index = parse_index().expect("index parses");
        assert_eq!(index.skill_count, 41);
        assert_eq!(index.skills.len(), 42);
        assert_eq!(index.skills[0].id, "aturan-global");
        assert!(index.skills[0].global);
    }

    #[test]
    fn reads_known_skill_and_global_rules() {
        let index = parse_index().expect("index parses");
        let dir = skills_dir(None).expect("skills dir found");
        let hook = read_skill_from(&dir, &index, "hook-naskah-video", None)
            .expect("hook skill readable");
        assert_eq!(hook.file, "SKILL.md");
        assert!(hook.content.contains("STOP"));
        let rules = read_skill_from(&dir, &index, "aturan-global", None)
            .expect("global rules readable");
        assert!(rules.content.contains("keranjang kiri bawah"));
    }

    #[test]
    fn rejects_traversal_and_unknown_ids() {
        let index = parse_index().expect("index parses");
        let dir = skills_dir(None).expect("skills dir found");
        assert!(read_skill_from(&dir, &index, "../etc", None).is_err());
        assert!(read_skill_from(&dir, &index, "tidak-ada", None).is_err());
        assert!(
            read_skill_from(&dir, &index, "hook-naskah-video", Some("../../README.md"))
                .is_err()
        );
    }
}
