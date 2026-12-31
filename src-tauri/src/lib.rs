use base64::Engine;
use base64::engine::general_purpose::STANDARD as BASE64;
use rusqlite::{Connection, OptionalExtension, Row, params};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::collections::VecDeque;
use std::fs;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager, State};
pub mod background_removal;
pub mod audio;
pub mod python_sidecar;
pub mod captions;
pub mod clipper;
pub mod skills;
pub mod transitions;
pub mod video_editor;
pub mod product_animation;
pub mod downloader;
pub mod converter;
pub mod gemini_omni;
pub mod huggingface_wan22;
pub mod motion_graphics;
pub mod production_render;
pub mod production_specification;
pub mod creative_treatment;
pub mod smart_composition;
pub mod smart_timeline;
pub mod video_generation;
use video_generation::{
    GenerationJob, GenerationJobRequest, GenerationRequirements, OrchestratorConfig,
    VideoProviderRegistry,
};

struct ProjectStore(Mutex<Connection>);

#[derive(Clone, Default)]
struct RenderManager(Arc<Mutex<bool>>);

struct ActiveRender {
    active: Arc<Mutex<bool>>,
}

impl RenderManager {
    fn claim(&self) -> Result<ActiveRender, String> {
        let mut active = self
            .0
            .lock()
            .map_err(|error| format!("Render status is unavailable: {error}"))?;
        if *active {
            return Err("Another video render is already running. Wait for it to finish before starting a second render.".to_string());
        }
        *active = true;
        Ok(ActiveRender {
            active: Arc::clone(&self.0),
        })
    }
}

impl Drop for ActiveRender {
    fn drop(&mut self) {
        if let Ok(mut active) = self.active.lock() {
            *active = false;
        }
    }
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
struct AffiliateRenderResult {
    #[serde(default, skip_serializing_if = "String::is_empty")]
    profile_id: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    profile_label: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    variants: Vec<AffiliateRenderResult>,
    output_path: String,
    output_directory: String,
    width: u16,
    height: u16,
    fps: u16,
    /// Fractional when text sync moved the scene boundaries to the voice.
    duration_seconds: f64,
    has_audio: bool,
    created_at: u64,
    /// Hasil Produksi metadata (missing on renders before this feature).
    #[serde(default)]
    project_id: i64,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    product_name: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    file_name: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    description: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    hashtags: Vec<String>,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    description_source: String,
    #[serde(default)]
    posted: bool,
    #[serde(default)]
    size_bytes: u64,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    thumbnail_path: String,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
struct ProductionSpecificationRenderRecord {
    project_id: i64,
    specification_updated_at_unix_ms: u64,
    result: motion_graphics::MotionGraphicsRenderResult,
}

const PRODUCTION_RENDER_MANIFEST: &str = "production-render-result.json";

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct AffiliateRenderProgress {
    project_id: i64,
    phase: String,
    current_frame: u32,
    total_frames: u32,
    message: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct MotionGraphicsRenderProgress {
    phase: String,
    current_frame: u32,
    total_frames: u32,
    message: String,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
struct AffiliateRenderProfile {
    id: String,
    segment: String,
    label: String,
    width: u16,
    height: u16,
    aspect_ratio: String,
    safe_bottom_percent: f64,
    safe_right_percent: f64,
    safe_top_percent: f64,
    text_bottom_percent: f64,
    center_x_percent: f64,
    photo_center_x_percent: f64,
    photo_top_percent: f64,
    photo_width_percent: f64,
    cta_text: String,
    cta_y_percent: f64,
    text_block_y_percent: f64,
    show_arrow: bool,
    locked: bool,
    custom: bool,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
struct CustomShopeeProfileSettings {
    safe_bottom_percent: f64,
    safe_right_percent: f64,
    safe_top_percent: f64,
    photo_center_x_percent: f64,
    photo_top_percent: f64,
    photo_width_percent: f64,
    text_bottom_percent: f64,
    text_block_y_percent: f64,
    cta_text: String,
}

fn shopee_video_profile() -> AffiliateRenderProfile {
    // Locked by user decision: Shopee composition must not drift when a
    // project/custom mode/photo slider changes.
    AffiliateRenderProfile {
        id: "shopee-video".to_string(),
        segment: "shopee".to_string(),
        label: "Shopee Video".to_string(),
        width: 1080,
        height: 1920,
        aspect_ratio: "9:16".to_string(),
        safe_bottom_percent: 35.0,
        safe_right_percent: 14.0,
        safe_top_percent: 8.0,
        text_bottom_percent: 65.0,
        center_x_percent: 45.0,
        photo_center_x_percent: 43.0,
        photo_top_percent: 8.5,
        photo_width_percent: 78.0,
        cta_text: "Cek keranjang kiri bawah!".to_string(),
        cta_y_percent: 60.0,
        text_block_y_percent: 58.0,
        show_arrow: true,
        locked: true,
        custom: false,
    }
}

fn validated_custom_shopee_profile(
    settings: &CustomShopeeProfileSettings,
) -> CustomShopeeProfileSettings {
    let clamp = |value: f64, fallback: f64, min: f64, max: f64| {
        if value.is_finite() { value.clamp(min, max) } else { fallback }
    };
    let cta_text: String = settings
        .cta_text
        .chars()
        .filter(|character| !character.is_control())
        .collect::<String>()
        .trim()
        .chars()
        .take(80)
        .collect();
    CustomShopeeProfileSettings {
        safe_bottom_percent: clamp(settings.safe_bottom_percent, 35.0, 20.0, 45.0),
        safe_right_percent: clamp(settings.safe_right_percent, 14.0, 0.0, 25.0),
        safe_top_percent: clamp(settings.safe_top_percent, 8.0, 0.0, 18.0),
        photo_center_x_percent: clamp(settings.photo_center_x_percent, 43.0, 30.0, 60.0),
        photo_top_percent: clamp(settings.photo_top_percent, 8.5, 4.0, 25.0),
        photo_width_percent: clamp(settings.photo_width_percent, 78.0, 50.0, 95.0),
        text_bottom_percent: clamp(settings.text_bottom_percent, 65.0, 45.0, 80.0),
        text_block_y_percent: clamp(settings.text_block_y_percent, 58.0, 35.0, 75.0),
        cta_text: if cta_text.is_empty() {
            "Cek keranjang kiri bawah!".to_string()
        } else {
            cta_text
        },
    }
}

fn custom_shopee_video_profile(settings: &CustomShopeeProfileSettings) -> AffiliateRenderProfile {
    let settings = validated_custom_shopee_profile(settings);
    AffiliateRenderProfile {
        id: "shopee-video".to_string(),
        segment: "shopee".to_string(),
        label: "Profil Shopee saya".to_string(),
        width: 1080,
        height: 1920,
        aspect_ratio: "9:16".to_string(),
        safe_bottom_percent: settings.safe_bottom_percent,
        safe_right_percent: settings.safe_right_percent,
        safe_top_percent: settings.safe_top_percent,
        text_bottom_percent: settings.text_bottom_percent,
        center_x_percent: settings.photo_center_x_percent.clamp(35.0, 55.0),
        photo_center_x_percent: settings.photo_center_x_percent,
        photo_top_percent: settings.photo_top_percent,
        photo_width_percent: settings.photo_width_percent,
        cta_text: settings.cta_text,
        cta_y_percent: (settings.text_block_y_percent + 2.0)
            .clamp(45.0, settings.text_bottom_percent - 3.0),
        text_block_y_percent: settings.text_block_y_percent,
        show_arrow: true,
        locked: false,
        custom: true,
    }
}

fn social_render_profile(platform: &str) -> AffiliateRenderProfile {
    let (id, label, safe_bottom, safe_top, text_bottom, photo_top, cta, cta_y, arrow) =
        match platform {
            "instagram-reels" => (
                "instagram-reels", "Instagram Reels", 20.0, 12.0, 80.0, 12.5,
                "Klik link di bio!", 74.0, false,
            ),
            "facebook-reels" => (
                // User revision (visual 60): bottom zone 32%, text/CTA above 68%.
                "facebook-reels", "Facebook Reels", 32.0, 8.0, 68.0, 8.5,
                "Klik link-nya ya!", 62.0, false,
            ),
            "youtube-shorts" => (
                "youtube-shorts", "YouTube Shorts", 18.0, 8.0, 82.0, 8.5,
                "Cek link di deskripsi!", 76.0, false,
            ),
            _ => (
                "tiktok", "TikTok", 22.0, 8.0, 78.0, 8.5,
                "Klik keranjang kuning!", 72.0, true,
            ),
        };
    AffiliateRenderProfile {
        id: id.to_string(),
        segment: "sosmed".to_string(),
        label: label.to_string(),
        width: 1080,
        height: 1920,
        aspect_ratio: "9:16".to_string(),
        safe_bottom_percent: safe_bottom,
        safe_right_percent: 14.0,
        safe_top_percent: safe_top,
        text_bottom_percent: text_bottom,
        center_x_percent: 45.0,
        photo_center_x_percent: 45.0,
        photo_top_percent: photo_top,
        photo_width_percent: 78.0,
        cta_text: cta.to_string(),
        cta_y_percent: cta_y,
        text_block_y_percent: 58.0,
        show_arrow: arrow,
        locked: false,
        custom: false,
    }
}

fn render_profiles_for_workflow(workflow: &AffiliateWorkflow) -> Vec<AffiliateRenderProfile> {
    let shopee = if workflow.shopee_profile_choice == "saya" {
        workflow
            .custom_shopee_profile
            .as_ref()
            .map(custom_shopee_video_profile)
            .unwrap_or_else(shopee_video_profile)
    } else {
        shopee_video_profile()
    };
    match workflow.segment_selection.as_str() {
        "sosmed" => vec![social_render_profile(&workflow.social_platform)],
        "keduanya" => vec![shopee, social_render_profile(&workflow.social_platform)],
        _ => vec![shopee],
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct RenderDemoData {
    product_name: String,
    duration_seconds: f64,
    scenes: Vec<RenderDemoScene>,
    motion_mode: String,
    /// Validated custom mode definition, present only when motion_mode is
    /// "custom". The renderer re-validates it before use.
    #[serde(skip_serializing_if = "Option::is_none")]
    custom_motion_mode: Option<CustomMotionMode>,
    /// Product photo size percent (55-110, default 100) from the Preview
    /// slider; the renderer clamps it again before use.
    photo_scale: u16,
    profile: AffiliateRenderProfile,
}

/// User-made video mode: palette + pattern + motion choices. Only values
/// the renderer supports survive `validated_custom_motion_mode`.
#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
struct CustomMotionMode {
    label: String,
    bg: [String; 2],
    ink: String,
    accent: String,
    accent2: String,
    pattern: String,
    enter: String,
    text_fx: String,
    transition: String,
    #[serde(default)]
    confetti: bool,
    #[serde(default)]
    dark: bool,
    #[serde(default = "default_bg_angle")]
    bg_angle: i32,
    #[serde(default = "default_pattern_opacity")]
    pattern_opacity: i32,
    #[serde(default = "default_pattern_scale")]
    pattern_scale: i32,
    #[serde(default = "default_pattern_speed")]
    pattern_speed: i32,
    #[serde(default = "default_product_size")]
    product_size: i32,
    #[serde(default = "default_product_y")]
    product_y: i32,
    #[serde(default = "default_frame_radius")]
    frame_radius: i32,
    #[serde(default = "default_shadow_opacity")]
    shadow_opacity: i32,
    #[serde(default = "default_shadow_blur")]
    shadow_blur: i32,
    #[serde(default = "default_bob_amount")]
    bob_amount: i32,
    #[serde(default = "default_badge_size")]
    badge_size: i32,
    #[serde(default = "default_badge_y")]
    badge_y: i32,
    #[serde(default = "default_title_size")]
    title_size: i32,
    #[serde(default = "default_title_weight")]
    title_weight: i32,
    #[serde(default = "default_title_y")]
    title_y: i32,
    #[serde(default = "default_support_size")]
    support_size: i32,
    #[serde(default = "default_cta_size")]
    cta_size: i32,
    #[serde(default = "default_confetti_amount")]
    confetti_amount: i32,
    #[serde(default = "default_confetti_size")]
    confetti_size: i32,
    #[serde(default = "default_enter_speed")]
    enter_speed: i32,
    #[serde(default = "default_text_speed")]
    text_speed: i32,
    #[serde(default = "default_product_frame")]
    product_frame: String,
    #[serde(default = "default_frame_color")]
    frame_color: String,
    #[serde(default)]
    badge_text: String,
    #[serde(default)]
    badge_color: Option<String>,
    #[serde(default = "default_white")]
    badge_text_color: String,
    #[serde(default)]
    title_color: Option<String>,
    #[serde(default = "default_title_align")]
    title_align: String,
    #[serde(default)]
    support_text: String,
    #[serde(default)]
    support_color: Option<String>,
    #[serde(default)]
    cta_color: Option<String>,
    #[serde(default = "default_white")]
    cta_text_color: String,
    #[serde(default = "default_badge_x")]
    badge_x: i32,
    #[serde(default = "default_title_x")]
    title_x: i32,
    #[serde(default = "default_title_y_abs")]
    title_y_abs: i32,
    #[serde(default = "default_title_rotation")]
    title_rotation: i32,
    #[serde(default = "default_cta_y")]
    cta_y: i32,
    #[serde(default)]
    title_free: bool,
    #[serde(default = "default_true")]
    cta_pulse: bool,
    #[serde(default = "default_true")]
    show_arrow: bool,
    #[serde(default)]
    arrow_color: Option<String>,
    #[serde(default = "default_true")]
    show_progress: bool,
    #[serde(default)]
    progress_color: Option<String>,
}
fn default_bg_angle() -> i32 { 180 }
fn default_pattern_opacity() -> i32 { 100 }
fn default_pattern_scale() -> i32 { 100 }
fn default_pattern_speed() -> i32 { 100 }
fn default_product_size() -> i32 { 100 }
fn default_product_y() -> i32 { 30 }
fn default_frame_radius() -> i32 { 100 }
fn default_shadow_opacity() -> i32 { 100 }
fn default_shadow_blur() -> i32 { 100 }
fn default_bob_amount() -> i32 { 100 }
fn default_badge_size() -> i32 { 100 }
fn default_badge_y() -> i32 { 10 }
fn default_title_size() -> i32 { 100 }
fn default_title_weight() -> i32 { 800 }
fn default_title_y() -> i32 { 0 }
fn default_support_size() -> i32 { 100 }
fn default_cta_size() -> i32 { 100 }
fn default_confetti_amount() -> i32 { 22 }
fn default_confetti_size() -> i32 { 100 }
fn default_enter_speed() -> i32 { 100 }
fn default_text_speed() -> i32 { 100 }
fn default_frame_color() -> String { "#ffffff".to_string() }
fn default_white() -> String { "#ffffff".to_string() }
fn default_product_frame() -> String { "sticker".to_string() }
fn default_title_align() -> String { "center".to_string() }
fn default_badge_x() -> i32 { 43 }
fn default_title_x() -> i32 { 43 }
fn default_title_y_abs() -> i32 { 18 }
fn default_title_rotation() -> i32 { 0 }
fn default_cta_y() -> i32 { 60 }
fn default_true() -> bool { true }

fn is_hex_color(value: &str) -> bool {
    value.len() == 7
        && value.starts_with('#')
        && value[1..].chars().all(|c| c.is_ascii_hexdigit())
}

/// Returns a cleaned copy when every field is supported by the renderer,
/// otherwise None (caller falls back to the classic renderer).
fn validated_custom_motion_mode(mode: &CustomMotionMode) -> Option<CustomMotionMode> {
    const PATTERNS: [&str; 8] = [
        "blobs", "waves", "dots", "rays", "grid", "halftone", "stripes", "none",
    ];
    const ENTERS: [&str; 4] = ["pop", "rise", "slide", "zoom"];
    const TEXT_FX: [&str; 3] = ["pop", "slide", "type"];
    const TRANSITIONS: [&str; 13] = [
        "zoom", "slide", "iris", "whip", "blur", "dissolve", "drop", "fade",
        "glitch", "spin", "wipe", "flash", "cut",
    ];
    let label = mode.label.trim();
    if label.is_empty()
        || label.chars().count() > 40
        || label.chars().any(|c| c.is_control())
        || !mode.bg.iter().all(|c| is_hex_color(c))
        || !is_hex_color(&mode.ink)
        || !is_hex_color(&mode.accent)
        || !is_hex_color(&mode.accent2)
        || !PATTERNS.contains(&mode.pattern.as_str())
        || !ENTERS.contains(&mode.enter.as_str())
        || !TEXT_FX.contains(&mode.text_fx.as_str())
        || !TRANSITIONS.contains(&mode.transition.as_str())
        || !["sticker", "none", "rounded", "circle"].contains(&mode.product_frame.as_str())
        || !["center", "left", "right"].contains(&mode.title_align.as_str())
        || !is_hex_color(&mode.frame_color)
        || !is_hex_color(&mode.badge_text_color)
        || !is_hex_color(&mode.cta_text_color)
        || mode.badge_text.chars().count() > 24
        || mode.badge_text.chars().any(|c| c.is_control())
        || mode.support_text.chars().count() > 60
        || mode.support_text.chars().any(|c| c.is_control())
    {
        return None;
    }
    let opt_color = |value: &Option<String>| match value {
        Some(color) if is_hex_color(color) => Some(color.to_ascii_lowercase()),
        _ => None,
    };
    Some(CustomMotionMode {
        label: label.to_string(),
        bg: [
            mode.bg[0].to_ascii_lowercase(),
            mode.bg[1].to_ascii_lowercase(),
        ],
        ink: mode.ink.to_ascii_lowercase(),
        accent: mode.accent.to_ascii_lowercase(),
        accent2: mode.accent2.to_ascii_lowercase(),
        pattern: mode.pattern.clone(),
        enter: mode.enter.clone(),
        text_fx: mode.text_fx.clone(),
        transition: mode.transition.clone(),
        confetti: mode.confetti,
        dark: mode.dark,
        bg_angle: mode.bg_angle.clamp(0, 360),
        pattern_opacity: mode.pattern_opacity.clamp(0, 100),
        pattern_scale: mode.pattern_scale.clamp(40, 250),
        pattern_speed: mode.pattern_speed.clamp(0, 300),
        product_size: mode.product_size.clamp(50, 130),
        product_y: mode.product_y.clamp(20, 78),
        frame_radius: mode.frame_radius.clamp(0, 300),
        shadow_opacity: mode.shadow_opacity.clamp(0, 100),
        shadow_blur: mode.shadow_blur.clamp(0, 300),
        bob_amount: mode.bob_amount.clamp(0, 250),
        badge_size: mode.badge_size.clamp(50, 200),
        badge_y: mode.badge_y.clamp(3, 25),
        title_size: mode.title_size.clamp(50, 180),
        title_weight: mode.title_weight.clamp(400, 900),
        title_y: mode.title_y.clamp(-12, 12),
        support_size: mode.support_size.clamp(50, 200),
        cta_size: mode.cta_size.clamp(50, 200),
        confetti_amount: mode.confetti_amount.clamp(0, 80),
        confetti_size: mode.confetti_size.clamp(40, 300),
        enter_speed: mode.enter_speed.clamp(40, 300),
        text_speed: mode.text_speed.clamp(40, 300),
        product_frame: mode.product_frame.clone(),
        frame_color: mode.frame_color.to_ascii_lowercase(),
        badge_text: mode.badge_text.trim().to_string(),
        badge_color: opt_color(&mode.badge_color),
        badge_text_color: mode.badge_text_color.to_ascii_lowercase(),
        title_color: opt_color(&mode.title_color),
        title_align: mode.title_align.clone(),
        support_text: mode.support_text.trim().to_string(),
        support_color: opt_color(&mode.support_color),
        cta_color: opt_color(&mode.cta_color),
        cta_text_color: mode.cta_text_color.to_ascii_lowercase(),
        badge_x: mode.badge_x.clamp(0, 100),
        title_x: mode.title_x.clamp(0, 100),
        title_y_abs: mode.title_y_abs.clamp(0, 100),
        title_rotation: mode.title_rotation.clamp(-45, 45),
        cta_y: mode.cta_y.clamp(30, 95),
        title_free: mode.title_free,
        cta_pulse: mode.cta_pulse,
        show_arrow: mode.show_arrow,
        arrow_color: opt_color(&mode.arrow_color),
        show_progress: mode.show_progress,
        progress_color: opt_color(&mode.progress_color),
    })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct RenderDemoScene {
    /// Fractional when text sync moved this scene's boundary to a speech pause.
    duration: f64,
    image: String,
    title: String,
    on_screen_text: String,
    camera_movement: String,
    transition: String,
    style: String,
    /// "contain" (whole photo over a blurred backdrop, default) or
    /// "cover" (crop-fill). Validated before it reaches the renderer.
    image_fit: String,
    /// Absolute render-time word timings for the kinetic text, present
    /// only when text sync is active for the current voice-over.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    sync_words: Vec<TextSyncWord>,
}

struct AudioRenderTrack {
    path: PathBuf,
    volume: u8,
    start_offset_ms: u32,
    fade_in_seconds: u16,
    fade_out_seconds: u16,
    source_duration_seconds: f64,
}

#[derive(Default)]
struct PreparedAudio {
    voice_over: Option<AudioRenderTrack>,
    music: Option<AudioRenderTrack>,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
struct Project {
    id: i64,
    name: String,
    production_type: String,
    description: String,
    created_at: String,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
struct ProductBrief {
    product_name: String,
    category: String,
    description: String,
    price: String,
    features: String,
    target_audience: String,
    call_to_action: String,
    duration: u16,
    aspect_ratio: String,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
struct ProductPhoto {
    id: String,
    file_name: String,
    content_type: String,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
struct AffiliateAudioAsset {
    id: String,
    file_name: String,
    content_type: String,
    size_bytes: u64,
    #[serde(default)]
    duration_seconds: Option<f64>,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
struct AffiliateAudioSettings {
    voice_over: Option<AffiliateAudioAsset>,
    music: Option<AffiliateAudioAsset>,
    voice_over_volume: u8,
    music_volume: u8,
    voice_over_start_offset_ms: u32,
    music_start_offset_ms: u32,
    music_fade_in_seconds: u16,
    music_fade_out_seconds: u16,
}

impl Default for AffiliateAudioSettings {
    fn default() -> Self {
        Self {
            voice_over: None,
            music: None,
            voice_over_volume: 100,
            music_volume: 18,
            voice_over_start_offset_ms: 0,
            music_start_offset_ms: 0,
            music_fade_in_seconds: 0,
            music_fade_out_seconds: 0,
        }
    }
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
struct TextSyncWord {
    text: String,
    start: f64,
    end: f64,
    #[serde(default)]
    matched: bool,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
struct TextSyncScene {
    scene_id: String,
    start: f64,
    end: f64,
    #[serde(default)]
    words: Vec<TextSyncWord>,
}

/// Word timings that make the kinetic text follow the voice-over.
/// `source` is "whisper" (heard word times) or "estimate" (proportional
/// fallback, labelled as such in the UI).
#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
struct AffiliateTextSync {
    #[serde(default = "default_true")]
    enabled: bool,
    source: String,
    voice_over_asset_id: String,
    #[serde(default)]
    model: Option<String>,
    #[serde(default)]
    language: Option<String>,
    #[serde(default)]
    matched_words: u32,
    #[serde(default)]
    total_words: u32,
    #[serde(default)]
    scenes: Vec<TextSyncScene>,
    #[serde(default)]
    created_at: u64,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
struct AdScript {
    hook: String,
    product_introduction: String,
    main_benefits: String,
    supporting_information: String,
    closing_cta: String,
    narration: String,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
struct StoryboardScene {
    id: String,
    title: String,
    duration: u16,
    image_id: Option<String>,
    visual_description: String,
    camera_movement: String,
    on_screen_text: String,
    narration: String,
    transition: String,
    #[serde(default)]
    style: String,
    #[serde(default)]
    image_fit: String,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
struct AffiliateWorkflow {
    #[serde(default)]
    segment_selection: String,
    #[serde(default)]
    social_platform: String,
    #[serde(default)]
    shopee_profile_choice: String,
    #[serde(default)]
    custom_shopee_profile: Option<CustomShopeeProfileSettings>,
    product: ProductBrief,
    photos: Vec<ProductPhoto>,
    script: Option<AdScript>,
    scenes: Vec<StoryboardScene>,
    #[serde(default)]
    audio: AffiliateAudioSettings,
    /// Kinetic-text word timings synced to the voice-over, if computed.
    #[serde(default)]
    text_sync: Option<AffiliateTextSync>,
    status: String,
    #[serde(default)]
    motion_mode: String,
    /// Snapshot of the picked custom mode (motion_mode "custom:<id>"), so
    /// rendering does not depend on the device-local mode library.
    #[serde(default)]
    custom_motion_mode: Option<CustomMotionMode>,
    /// Photo size percent from the Preview slider; 0 = unset (default 100).
    #[serde(default)]
    photo_scale: u16,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ProductPhotoUpload {
    id: String,
    file_name: String,
    content_type: String,
    base64_data: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct AffiliateAudioUpload {
    id: String,
    kind: String,
    file_name: String,
    content_type: String,
    base64_data: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ProductionSpecificationImageUpload {
    image_id: String,
    content_type: String,
    base64_data: String,
}

fn project_from_row(row: &Row<'_>) -> rusqlite::Result<Project> {
    Ok(Project {
        id: row.get(0)?,
        name: row.get(1)?,
        production_type: row.get(2)?,
        description: row.get(3)?,
        created_at: row.get(4)?,
    })
}

fn initialize_schema(connection: &Connection) -> rusqlite::Result<()> {
    connection.execute_batch(
        "PRAGMA foreign_keys = ON;
         PRAGMA journal_mode = WAL;
         CREATE TABLE IF NOT EXISTS projects (
             id INTEGER PRIMARY KEY AUTOINCREMENT,
             name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
             production_type TEXT NOT NULL
                 CHECK (production_type IN ('general', 'documentary', 'affiliate')),
             description TEXT NOT NULL DEFAULT '',
             created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%S', 'now'))
         );
         CREATE TABLE IF NOT EXISTS affiliate_workflows (
             project_id INTEGER PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
             data_json TEXT NOT NULL,
             status TEXT NOT NULL CHECK (status IN ('product', 'script', 'storyboard', 'preview')),
             updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%S', 'now'))
         );
         CREATE TABLE IF NOT EXISTS affiliate_photos (
             id TEXT NOT NULL,
             project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
             file_name TEXT NOT NULL,
             content_type TEXT NOT NULL CHECK (content_type IN ('image/jpeg', 'image/png', 'image/webp')),
             relative_path TEXT NOT NULL,
             created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%S', 'now')),
             PRIMARY KEY (project_id, id)
         );
         CREATE TABLE IF NOT EXISTS affiliate_audio_assets (
             project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
             kind TEXT NOT NULL CHECK (kind IN ('voiceOver', 'music')),
             id TEXT NOT NULL,
             file_name TEXT NOT NULL,
             content_type TEXT NOT NULL CHECK (content_type IN ('audio/wav', 'audio/mpeg', 'audio/mp4', 'audio/aac')),
             size_bytes INTEGER NOT NULL CHECK (size_bytes BETWEEN 1 AND 52428800),
             relative_path TEXT NOT NULL,
             created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%S', 'now')),
             PRIMARY KEY (project_id, kind),
             UNIQUE (project_id, id)
         );
         CREATE TABLE IF NOT EXISTS video_generation_jobs (
             id INTEGER PRIMARY KEY AUTOINCREMENT,
             project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
             scene_id TEXT,
             request_json TEXT NOT NULL,
             provider_id TEXT NOT NULL,
             model_id TEXT NOT NULL,
             status TEXT NOT NULL CHECK (
                 status IN (
                     'draft', 'queued', 'submitting', 'processing', 'downloading',
                     'succeeded', 'failed', 'cancelled'
                 )
             ),
             progress INTEGER CHECK (progress BETWEEN 0 AND 100),
             provider_job_id TEXT,
             result_relative_path TEXT,
             result_metadata_json TEXT,
             error_code TEXT,
             error_message TEXT,
             retry_of_job_id INTEGER REFERENCES video_generation_jobs(id) ON DELETE SET NULL,
             estimated_cost_usd REAL,
             cost_currency TEXT,
             cost_approved INTEGER NOT NULL DEFAULT 0 CHECK (cost_approved IN (0, 1)),
             created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%S', 'now')),
             updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%S', 'now')),
             finished_at TEXT,
             UNIQUE (provider_id, provider_job_id)
         );
         CREATE INDEX IF NOT EXISTS idx_video_generation_jobs_project
             ON video_generation_jobs(project_id, id DESC);
         CREATE TABLE IF NOT EXISTS production_specifications (
             project_id INTEGER PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
             schema_version INTEGER NOT NULL,
             data_json TEXT NOT NULL,
             updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%S', 'now'))
         );
         CREATE TABLE IF NOT EXISTS creative_treatments (
             project_id INTEGER PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
             schema_version INTEGER NOT NULL,
             data_json TEXT NOT NULL,
             updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%S', 'now'))
         );
         ",
    )?;
    ensure_schema_column(connection, "estimated_cost_usd", "REAL")?;
    ensure_schema_column(connection, "cost_currency", "TEXT")?;
    ensure_schema_column(
        connection,
        "cost_approved",
        "INTEGER NOT NULL DEFAULT 0 CHECK (cost_approved IN (0, 1))",
    )?;
    connection.pragma_update(None, "user_version", 7)
}

fn ensure_schema_column(
    connection: &Connection,
    column_name: &str,
    definition: &str,
) -> rusqlite::Result<()> {
    let exists = {
        let mut statement = connection.prepare("PRAGMA table_info(video_generation_jobs)")?;
        let rows = statement.query_map([], |row| row.get::<_, String>(1))?;
        rows.collect::<Result<Vec<_>, _>>()?
            .iter()
            .any(|name| name == column_name)
    };
    if !exists {
        connection.execute_batch(&format!(
            "ALTER TABLE video_generation_jobs ADD COLUMN {column_name} {definition}"
        ))?;
    }
    Ok(())
}

fn photo_extension(content_type: &str) -> Option<&'static str> {
    match content_type {
        "image/jpeg" => Some("jpg"),
        "image/png" => Some("png"),
        "image/webp" => Some("webp"),
        _ => None,
    }
}

fn is_safe_id(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 64
        && value
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')
}

fn validate_workflow(workflow: &AffiliateWorkflow) -> Result<(), String> {
    let product = &workflow.product;
    if product.product_name.trim().is_empty() {
        return Err("Product name is required.".to_string());
    }
    if product.product_name.chars().count() > 80 {
        return Err("Product name must be 80 characters or fewer.".to_string());
    }
    if product.description.chars().count() > 1200
        || product.category.chars().count() > 120
        || product.price.chars().count() > 80
        || product.features.chars().count() > 2000
        || product.target_audience.chars().count() > 500
        || product.call_to_action.chars().count() > 300
    {
        return Err("One or more product brief fields exceed their allowed length.".to_string());
    }
    if !matches!(product.duration, 15 | 20 | 30 | 60) || product.aspect_ratio != "9:16" {
        return Err("Choose a supported video duration and the 9:16 aspect ratio.".to_string());
    }
    if !matches!(workflow.segment_selection.as_str(), "" | "shopee" | "sosmed" | "keduanya")
        || !matches!(
            workflow.social_platform.as_str(),
            "" | "tiktok" | "instagram-reels" | "facebook-reels" | "youtube-shorts"
        )
    {
        return Err("Pilih segmen Shopee/Sosmed dan platform sosmed yang didukung.".to_string());
    }
    if !matches!(workflow.shopee_profile_choice.as_str(), "" | "bawaan" | "saya") {
        return Err("Pilih profil Shopee bawaan atau Profil Shopee saya.".to_string());
    }
    if let Some(profile) = &workflow.custom_shopee_profile {
        let in_range = |value: f64, min: f64, max: f64| value.is_finite() && (min..=max).contains(&value);
        if !in_range(profile.safe_bottom_percent, 20.0, 45.0)
            || !in_range(profile.safe_right_percent, 0.0, 25.0)
            || !in_range(profile.safe_top_percent, 0.0, 18.0)
            || !in_range(profile.photo_center_x_percent, 30.0, 60.0)
            || !in_range(profile.photo_top_percent, 4.0, 25.0)
            || !in_range(profile.photo_width_percent, 50.0, 95.0)
            || !in_range(profile.text_bottom_percent, 45.0, 80.0)
            || !in_range(profile.text_block_y_percent, 35.0, 75.0)
            || profile.cta_text.trim().is_empty()
            || profile.cta_text.chars().count() > 80
            || profile.cta_text.chars().any(|character| character.is_control())
        {
            return Err("Pengaturan Profil Shopee saya di luar rentang yang didukung.".to_string());
        }
    }
    if !matches!(
        workflow.status.as_str(),
        "product" | "script" | "storyboard" | "preview"
    ) {
        return Err("Choose a supported workflow stage.".to_string());
    }
    if workflow.photos.len() > 10 {
        return Err("A project can contain at most 10 product photos.".to_string());
    }
    let mut photo_ids = HashSet::new();
    for photo in &workflow.photos {
        if !is_safe_id(&photo.id)
            || photo.file_name.is_empty()
            || photo.file_name.chars().count() > 200
            || photo_extension(&photo.content_type).is_none()
            || !photo_ids.insert(photo.id.as_str())
        {
            return Err("A product photo reference is invalid.".to_string());
        }
    }
    let audio = &workflow.audio;
    if audio.voice_over_volume > 100
        || audio.music_volume > 100
        || audio.voice_over_start_offset_ms > 600_000
        || audio.music_start_offset_ms > 600_000
        || audio.music_fade_in_seconds > 10
        || audio.music_fade_out_seconds > 10
    {
        return Err("One or more audio controls are outside the supported range.".to_string());
    }
    let mut audio_ids = HashSet::new();
    for asset in [audio.voice_over.as_ref(), audio.music.as_ref()]
        .into_iter()
        .flatten()
    {
        if !is_safe_id(&asset.id)
            || asset.file_name.is_empty()
            || asset.file_name.chars().count() > 200
            || asset.size_bytes == 0
            || asset.size_bytes > 50 * 1024 * 1024
            || asset
                .duration_seconds
                .is_some_and(|duration| !duration.is_finite() || duration <= 0.0 || duration > 1200.0)
            || audio_extension(&asset.content_type).is_none()
            || !is_matching_audio_extension(&asset.file_name, &asset.content_type)
            || !audio_ids.insert(asset.id.as_str())
        {
            return Err("A voice-over or music reference is invalid.".to_string());
        }
    }
    if let Some(script) = &workflow.script {
        if [
            &script.hook,
            &script.product_introduction,
            &script.main_benefits,
            &script.supporting_information,
            &script.closing_cta,
            &script.narration,
        ]
        .iter()
        .any(|value| value.chars().count() > 3000)
        {
            return Err("A script section exceeds the 3,000 character limit.".to_string());
        }
    }
    if workflow.photo_scale != 0 && !(55..=110).contains(&workflow.photo_scale) {
        return Err("Photo size must be between 55% and 110%.".to_string());
    }
    if workflow.scenes.len() > 20 {
        return Err("A storyboard can contain at most 20 scenes.".to_string());
    }
    let mut scene_ids = HashSet::new();
    for scene in &workflow.scenes {
        if !is_safe_id(&scene.id)
            || !scene_ids.insert(scene.id.as_str())
            || scene.title.chars().count() > 120
            || !(1..=60).contains(&scene.duration)
            || !matches!(scene.camera_movement.as_str(), "zoom" | "pan" | "static")
            || !matches!(scene.transition.as_str(), "cut" | "fade" | "dissolve" | "slide" | "wipe" | "zoom" | "whip" | "glitch" | "spin" | "flash" | "iris" | "blur" | "drop")
            || scene.visual_description.chars().count() > 1200
            || scene.on_screen_text.chars().count() > 1200
            || scene.narration.chars().count() > 3000
            || scene
                .image_id
                .as_ref()
                .is_some_and(|image_id| !photo_ids.contains(image_id.as_str()))
        {
            return Err("A storyboard scene contains invalid data.".to_string());
        }
    }
    if let Some(sync) = &workflow.text_sync {
        let valid_time = |value: f64| value.is_finite() && (0.0..=43_200.0).contains(&value);
        if !matches!(sync.source.as_str(), "whisper" | "estimate")
            || !is_safe_id(&sync.voice_over_asset_id)
            || sync.scenes.len() > 20
            || sync.matched_words > 10_000
            || sync.total_words > 10_000
            || sync.model.as_ref().is_some_and(|v| v.chars().count() > 80)
            || sync.language.as_ref().is_some_and(|v| v.chars().count() > 20)
        {
            return Err("Data sinkron teks tidak valid.".to_string());
        }
        for scene in &sync.scenes {
            if !scene_ids.contains(scene.scene_id.as_str())
                || !valid_time(scene.start)
                || !valid_time(scene.end)
                || scene.end < scene.start
                || scene.words.len() > 500
                || scene.words.iter().any(|word| {
                    word.text.is_empty()
                        || word.text.chars().count() > 80
                        || word.text.chars().any(|c| c.is_control())
                        || !valid_time(word.start)
                        || !valid_time(word.end)
                        || word.end < word.start
                })
            {
                return Err("Data sinkron teks tidak valid.".to_string());
            }
        }
    }
    Ok(())
}

pub(crate) fn image_has_expected_format(bytes: &[u8], content_type: &str) -> bool {
    match content_type {
        "image/jpeg" => bytes.starts_with(&[0xff, 0xd8, 0xff]),
        "image/png" => bytes.starts_with(b"\x89PNG\r\n\x1a\n"),
        "image/webp" => bytes.len() >= 12 && bytes.starts_with(b"RIFF") && &bytes[8..12] == b"WEBP",
        _ => false,
    }
}

fn is_matching_image_extension(file_name: &str, content_type: &str) -> bool {
    let extension = file_name
        .rsplit('.')
        .next()
        .unwrap_or("")
        .to_ascii_lowercase();
    match content_type {
        "image/jpeg" => matches!(extension.as_str(), "jpg" | "jpeg"),
        "image/png" => extension == "png",
        "image/webp" => extension == "webp",
        _ => false,
    }
}

fn audio_extension(content_type: &str) -> Option<&'static str> {
    match content_type {
        "audio/wav" => Some("wav"),
        "audio/mpeg" => Some("mp3"),
        "audio/mp4" => Some("m4a"),
        "audio/aac" => Some("aac"),
        _ => None,
    }
}

fn is_matching_audio_extension(file_name: &str, content_type: &str) -> bool {
    let extension = file_name
        .rsplit('.')
        .next()
        .unwrap_or("")
        .to_ascii_lowercase();
    match content_type {
        "audio/wav" => extension == "wav",
        "audio/mpeg" => extension == "mp3",
        "audio/mp4" => extension == "m4a",
        "audio/aac" => extension == "aac",
        _ => false,
    }
}

fn audio_has_expected_format(bytes: &[u8], content_type: &str) -> bool {
    match content_type {
        "audio/wav" => bytes.len() >= 12 && bytes.starts_with(b"RIFF") && &bytes[8..12] == b"WAVE",
        "audio/mpeg" => {
            bytes.starts_with(b"ID3")
                || (bytes.len() >= 2 && bytes[0] == 0xff && bytes[1] & 0xe0 == 0xe0)
        }
        "audio/mp4" => bytes.len() >= 12 && &bytes[4..8] == b"ftyp",
        "audio/aac" => {
            bytes.starts_with(b"ID3")
                || (bytes.len() >= 2 && bytes[0] == 0xff && bytes[1] & 0xf6 == 0xf0)
        }
        _ => false,
    }
}

fn expected_audio_path(
    root: &Path,
    project_id: i64,
    kind: &str,
    asset: &AffiliateAudioAsset,
) -> Result<PathBuf, String> {
    if !matches!(kind, "voiceOver" | "music") {
        return Err("An audio asset type is invalid.".to_string());
    }
    let extension = audio_extension(&asset.content_type)
        .ok_or_else(|| "Unsupported voice-over or music format.".to_string())?;
    Ok(root
        .join("audio-assets")
        .join(project_id.to_string())
        .join(format!("{kind}-{}.{}", asset.id, extension)))
}

fn expected_photo_path(
    root: &Path,
    project_id: i64,
    photo: &ProductPhoto,
) -> Result<PathBuf, String> {
    let extension = photo_extension(&photo.content_type)
        .ok_or_else(|| "Unsupported product photo format.".to_string())?;
    Ok(root
        .join("product-images")
        .join(project_id.to_string())
        .join(format!("{}.{}", photo.id, extension)))
}

pub(crate) const MAX_PRODUCTION_IMAGE_BYTES: usize = 25 * 1024 * 1024;
pub(crate) const MAX_PRODUCTION_IMAGE_TOTAL_BYTES: usize = 100 * 1024 * 1024;

pub(crate) fn production_specification_image_path(
    root: &Path,
    project_id: i64,
    image: &production_specification::ProductImageReference,
) -> Result<PathBuf, String> {
    if project_id <= 0 || !is_safe_id(&image.id) {
        return Err("The production image reference is invalid.".to_string());
    }
    let extension = photo_extension(&image.content_type)
        .ok_or_else(|| "Unsupported production image format.".to_string())?;
    Ok(root
        .join("production-specification-images")
        .join(project_id.to_string())
        .join(format!("{}.{}", image.id, extension)))
}

fn save_production_specification_image_in(
    root: &Path,
    project_id: i64,
    image: &production_specification::ProductImageReference,
    bytes: &[u8],
) -> Result<(), String> {
    if bytes.is_empty() || bytes.len() > MAX_PRODUCTION_IMAGE_BYTES {
        return Err(format!(
            "“{}” must be no larger than 25 MB.",
            image.file_name
        ));
    }
    if !image_has_expected_format(bytes, &image.content_type) {
        return Err(format!(
            "“{}” is not a valid {} image.",
            image.file_name, image.content_type
        ));
    }
    let path = production_specification_image_path(root, project_id, image)?;
    let directory = path
        .parent()
        .ok_or_else(|| "Could not prepare local production image storage.".to_string())?;
    fs::create_dir_all(directory)
        .map_err(|error| format!("Could not prepare local production image storage: {error}"))?;
    let staged = directory.join(format!(".{}.pending", image.id));
    fs::write(&staged, bytes).map_err(|error| {
        let _ = fs::remove_file(&staged);
        format!(
            "Could not save product image “{}”: {error}",
            image.file_name
        )
    })?;
    if path.exists() {
        fs::remove_file(&path).map_err(|error| {
            let _ = fs::remove_file(&staged);
            format!(
                "Could not replace product image “{}”: {error}",
                image.file_name
            )
        })?;
    }
    fs::rename(&staged, &path).map_err(|error| {
        let _ = fs::remove_file(&staged);
        format!(
            "Could not finish saving product image “{}”: {error}",
            image.file_name
        )
    })
}

fn read_production_specification_image_in(
    root: &Path,
    project_id: i64,
    image: &production_specification::ProductImageReference,
) -> Result<Option<String>, String> {
    let path = production_specification_image_path(root, project_id, image)?;
    if !path.exists() {
        return Ok(None);
    }
    let bytes = fs::read(&path).map_err(|error| {
        format!(
            "Could not read product image “{}”: {error}",
            image.file_name
        )
    })?;
    if bytes.is_empty()
        || bytes.len() > MAX_PRODUCTION_IMAGE_BYTES
        || !image_has_expected_format(&bytes, &image.content_type)
    {
        return Err(format!(
            "Saved product image “{}” is damaged or exceeds 25 MB.",
            image.file_name
        ));
    }
    Ok(Some(BASE64.encode(bytes)))
}

fn save_affiliate_workflow_in(
    connection: &mut Connection,
    asset_root: &Path,
    project_id: i64,
    workflow: &AffiliateWorkflow,
    uploads: &[ProductPhotoUpload],
    audio_uploads: &[AffiliateAudioUpload],
) -> Result<AffiliateWorkflow, String> {
    validate_workflow(workflow)?;
    if uploads.len() > 10 {
        return Err("Upload at most 10 product photos.".to_string());
    }
    if audio_uploads.len() > 2 {
        return Err("Upload at most one voice-over and one music file.".to_string());
    }

    let referenced_ids: HashSet<&str> = workflow
        .photos
        .iter()
        .map(|photo| photo.id.as_str())
        .collect();
    let mut upload_ids = HashSet::new();
    let mut decoded_uploads = Vec::with_capacity(uploads.len());
    let mut total_bytes = 0usize;
    for upload in uploads {
        if !is_safe_id(&upload.id) || !referenced_ids.contains(upload.id.as_str()) {
            return Err(
                "An uploaded product photo is not referenced by this workflow.".to_string(),
            );
        }
        if !upload_ids.insert(upload.id.as_str()) {
            return Err("A product photo was uploaded more than once.".to_string());
        }
        if upload.file_name.is_empty()
            || upload.file_name.chars().count() > 200
            || !is_matching_image_extension(&upload.file_name, &upload.content_type)
            || photo_extension(&upload.content_type).is_none()
        {
            return Err("Use a JPG, JPEG, PNG, or WebP product photo.".to_string());
        }
        let bytes = BASE64
            .decode(&upload.base64_data)
            .map_err(|_| format!("Could not read the uploaded image “{}”.", upload.file_name))?;
        if bytes.is_empty() || bytes.len() > 8 * 1024 * 1024 {
            return Err(format!("“{}” must be smaller than 8 MB.", upload.file_name));
        }
        if !image_has_expected_format(&bytes, &upload.content_type) {
            return Err(format!(
                "“{}” is not a valid {} image.",
                upload.file_name, upload.content_type
            ));
        }
        total_bytes += bytes.len();
        if total_bytes > 40 * 1024 * 1024 {
            return Err("Keep total image uploads below 40 MB per save.".to_string());
        }
        decoded_uploads.push((upload, bytes));
    }

    let selected_audio = [
        ("voiceOver", workflow.audio.voice_over.as_ref()),
        ("music", workflow.audio.music.as_ref()),
    ];
    let mut decoded_audio_uploads = Vec::with_capacity(audio_uploads.len());
    let mut uploaded_audio_kinds = HashSet::new();
    let mut uploaded_audio_ids = HashSet::new();
    let mut audio_total_bytes = 0usize;
    for upload in audio_uploads {
        let selected = selected_audio
            .iter()
            .find(|(kind, asset)| *kind == upload.kind && asset.is_some())
            .and_then(|(_, asset)| *asset);
        if !matches!(upload.kind.as_str(), "voiceOver" | "music")
            || !is_safe_id(&upload.id)
            || selected.is_none_or(|asset| asset.id != upload.id)
        {
            return Err("An uploaded audio file is not selected in this workflow.".to_string());
        }
        if !uploaded_audio_kinds.insert(upload.kind.as_str())
            || !uploaded_audio_ids.insert(upload.id.as_str())
        {
            return Err("An audio file was uploaded more than once.".to_string());
        }
        if upload.file_name.is_empty()
            || upload.file_name.chars().count() > 200
            || audio_extension(&upload.content_type).is_none()
            || !is_matching_audio_extension(&upload.file_name, &upload.content_type)
        {
            return Err("Use a WAV, MP3, M4A, or AAC audio file.".to_string());
        }
        let asset = selected.expect("selected audio reference was validated");
        if asset.file_name != upload.file_name || asset.content_type != upload.content_type {
            return Err("The uploaded audio file does not match its saved reference.".to_string());
        }
        let bytes = BASE64
            .decode(&upload.base64_data)
            .map_err(|_| format!("Could not read the audio file “{}”.", upload.file_name))?;
        if bytes.is_empty() || bytes.len() > 50 * 1024 * 1024 {
            return Err(format!(
                "“{}” must be smaller than 50 MB.",
                upload.file_name
            ));
        }
        if bytes.len() as u64 != asset.size_bytes
            || !audio_has_expected_format(&bytes, &upload.content_type)
        {
            return Err(format!(
                "“{}” is not a valid {} audio file.",
                upload.file_name, upload.content_type
            ));
        }
        audio_total_bytes += bytes.len();
        if audio_total_bytes > 100 * 1024 * 1024 {
            return Err("Keep total audio uploads below 100 MB per save.".to_string());
        }
        decoded_audio_uploads.push((upload, bytes));
    }

    let project_type: Option<String> = connection
        .query_row(
            "SELECT production_type FROM projects WHERE id = ?1",
            [project_id],
            |row| row.get(0),
        )
        .optional()
        .map_err(|error| error.to_string())?;
    match project_type.as_deref() {
        Some("affiliate") => {}
        Some(_) => {
            return Err("This workflow can only be saved to an affiliate project.".to_string());
        }
        None => return Err("This project no longer exists.".to_string()),
    }

    let mut existing_ids = HashSet::new();
    {
        let mut statement = connection
            .prepare("SELECT id FROM affiliate_photos WHERE project_id = ?1")
            .map_err(|e| e.to_string())?;
        let ids = statement
            .query_map([project_id], |row| row.get::<_, String>(0))
            .map_err(|error| error.to_string())?;
        for id in ids {
            existing_ids.insert(id.map_err(|error| error.to_string())?);
        }
    }
    for photo in &workflow.photos {
        if !existing_ids.contains(&photo.id) && !upload_ids.contains(photo.id.as_str()) {
            return Err(format!(
                "Product photo “{}” is not saved on this device.",
                photo.file_name
            ));
        }
    }
    if decoded_uploads
        .iter()
        .any(|(upload, _)| existing_ids.contains(&upload.id))
    {
        return Err("A product photo ID is already in use.".to_string());
    }

    let mut existing_audio = std::collections::HashMap::new();
    {
        let mut statement = connection
            .prepare(
                "SELECT kind, id, file_name, content_type, size_bytes, relative_path
                 FROM affiliate_audio_assets WHERE project_id = ?1",
            )
            .map_err(|error| error.to_string())?;
        let rows = statement
            .query_map([project_id], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, String>(3)?,
                    row.get::<_, i64>(4)?,
                    row.get::<_, String>(5)?,
                ))
            })
            .map_err(|error| error.to_string())?;
        for row in rows {
            let (kind, id, file_name, content_type, size_bytes, relative_path) =
                row.map_err(|error| error.to_string())?;
            existing_audio.insert(
                kind,
                (id, file_name, content_type, size_bytes, relative_path),
            );
        }
    }
    for (kind, selected) in selected_audio {
        let stored = existing_audio.get(kind);
        match selected {
            Some(asset) if stored.is_some_and(|stored| stored.0 == asset.id) => {
                let stored = stored.expect("matching audio entry exists");
                if stored.1 != asset.file_name
                    || stored.2 != asset.content_type
                    || u64::try_from(stored.3).ok() != Some(asset.size_bytes)
                    || uploaded_audio_kinds.contains(kind)
                {
                    return Err(
                        "A saved audio reference does not match its stored file.".to_string()
                    );
                }
            }
            Some(asset) => {
                if !uploaded_audio_kinds.contains(kind)
                    || !uploaded_audio_ids.contains(asset.id.as_str())
                {
                    return Err(format!(
                        "Choose the {} file again; it is not saved on this device.",
                        if kind == "voiceOver" {
                            "voice-over"
                        } else {
                            "music"
                        }
                    ));
                }
                if existing_audio.values().any(|stored| stored.0 == asset.id) {
                    return Err("An audio file ID is already in use.".to_string());
                }
            }
            None if stored.is_some() => {}
            None => {}
        }
    }

    let image_directory = asset_root
        .join("product-images")
        .join(project_id.to_string());
    fs::create_dir_all(&image_directory)
        .map_err(|error| format!("Could not prepare local product photo storage: {error}"))?;

    let mut staged_paths = Vec::with_capacity(decoded_uploads.len());
    let mut final_paths = Vec::with_capacity(decoded_uploads.len());
    for (upload, bytes) in &decoded_uploads {
        let photo = workflow
            .photos
            .iter()
            .find(|photo| photo.id == upload.id)
            .expect("validated photo reference exists");
        let final_path = expected_photo_path(asset_root, project_id, photo)?;
        let staged_path = image_directory.join(format!(".{}.pending", upload.id));
        if final_path.exists() || staged_path.exists() {
            for path in &staged_paths {
                let _ = fs::remove_file(path);
            }
            return Err("A product photo file already exists; choose the image again.".to_string());
        }
        if let Err(error) = fs::write(&staged_path, bytes) {
            let _ = fs::remove_file(&staged_path);
            for path in &staged_paths {
                let _ = fs::remove_file(path);
            }
            return Err(format!(
                "Could not save product photo “{}”: {error}",
                upload.file_name
            ));
        }
        staged_paths.push(staged_path);
        final_paths.push(final_path);
    }

    let audio_directory = asset_root.join("audio-assets").join(project_id.to_string());
    if !decoded_audio_uploads.is_empty() {
        if let Err(error) = fs::create_dir_all(&audio_directory) {
            for path in &staged_paths {
                let _ = fs::remove_file(path);
            }
            return Err(format!("Could not prepare local audio storage: {error}"));
        }
    }
    let mut staged_audio_paths = Vec::with_capacity(decoded_audio_uploads.len());
    let mut final_audio_paths = Vec::with_capacity(decoded_audio_uploads.len());
    for (upload, bytes) in &decoded_audio_uploads {
        let asset = selected_audio
            .iter()
            .find(|(kind, _)| *kind == upload.kind)
            .and_then(|(_, asset)| *asset)
            .expect("validated audio reference exists");
        let final_path = match expected_audio_path(asset_root, project_id, &upload.kind, asset) {
            Ok(path) => path,
            Err(error) => {
                for path in staged_paths.iter().chain(staged_audio_paths.iter()) {
                    let _ = fs::remove_file(path);
                }
                return Err(error);
            }
        };
        let staged_path = audio_directory.join(format!(".{}-{}.pending", upload.kind, upload.id));
        if final_path.exists() || staged_path.exists() {
            for path in staged_paths.iter().chain(staged_audio_paths.iter()) {
                let _ = fs::remove_file(path);
            }
            return Err("An audio file already exists; choose the source file again.".to_string());
        }
        if let Err(error) = fs::write(&staged_path, bytes) {
            let _ = fs::remove_file(&staged_path);
            for path in staged_paths.iter().chain(staged_audio_paths.iter()) {
                let _ = fs::remove_file(path);
            }
            return Err(format!(
                "Could not save audio file “{}”: {error}",
                upload.file_name
            ));
        }
        staged_audio_paths.push(staged_path);
        final_audio_paths.push(final_path);
    }

    let result = (|| {
        let transaction = connection
            .transaction()
            .map_err(|error| error.to_string())?;
        let stored_type: Option<String> = transaction
            .query_row(
                "SELECT production_type FROM projects WHERE id = ?1",
                [project_id],
                |row| row.get(0),
            )
            .optional()
            .map_err(|error| error.to_string())?;
        if stored_type.as_deref() != Some("affiliate") {
            return Err("This affiliate project is no longer available.".to_string());
        }

        transaction
            .execute(
                "UPDATE projects SET name = ?1, description = ?2 WHERE id = ?3",
                params![
                    workflow.product.product_name.trim(),
                    workflow.product.description.trim(),
                    project_id
                ],
            )
            .map_err(|error| error.to_string())?;

        let mut old_paths = Vec::new();
        {
            let mut statement = transaction
                .prepare("SELECT id, relative_path FROM affiliate_photos WHERE project_id = ?1")
                .map_err(|error| error.to_string())?;
            let rows = statement
                .query_map([project_id], |row| {
                    Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
                })
                .map_err(|error| error.to_string())?;
            for row in rows {
                let (id, relative_path) = row.map_err(|error| error.to_string())?;
                if !referenced_ids.contains(id.as_str()) {
                    old_paths.push(relative_path);
                }
            }
        }
        let mut old_audio_paths = Vec::new();
        for (kind, (id, file_name, content_type, size_bytes, relative_path)) in &existing_audio {
            let selected_id = match kind.as_str() {
                "voiceOver" => workflow
                    .audio
                    .voice_over
                    .as_ref()
                    .map(|asset| asset.id.as_str()),
                "music" => workflow.audio.music.as_ref().map(|asset| asset.id.as_str()),
                _ => None,
            };
            if selected_id != Some(id.as_str()) {
                old_audio_paths.push((
                    kind.clone(),
                    id.clone(),
                    file_name.clone(),
                    content_type.clone(),
                    *size_bytes,
                    relative_path.clone(),
                ));
            }
        }

        let json = serde_json::to_string(workflow).map_err(|error| error.to_string())?;
        transaction
            .execute(
                "INSERT INTO affiliate_workflows (project_id, data_json, status)
                 VALUES (?1, ?2, ?3)
                 ON CONFLICT(project_id) DO UPDATE SET
                     data_json = excluded.data_json,
                     status = excluded.status,
                     updated_at = strftime('%Y-%m-%d %H:%M:%S', 'now')",
                params![project_id, json, workflow.status],
            )
            .map_err(|error| error.to_string())?;

        for id in &existing_ids {
            if !referenced_ids.contains(id.as_str()) {
                transaction
                    .execute(
                        "DELETE FROM affiliate_photos WHERE project_id = ?1 AND id = ?2",
                        params![project_id, id],
                    )
                    .map_err(|error| error.to_string())?;
            }
        }
        for kind in ["voiceOver", "music"] {
            let selected_id = match kind {
                "voiceOver" => workflow
                    .audio
                    .voice_over
                    .as_ref()
                    .map(|asset| asset.id.as_str()),
                "music" => workflow.audio.music.as_ref().map(|asset| asset.id.as_str()),
                _ => None,
            };
            match selected_id {
                Some(id) => {
                    transaction
                        .execute(
                            "DELETE FROM affiliate_audio_assets
                             WHERE project_id = ?1 AND kind = ?2 AND id != ?3",
                            params![project_id, kind, id],
                        )
                        .map_err(|error| error.to_string())?;
                }
                None => {
                    transaction
                        .execute(
                            "DELETE FROM affiliate_audio_assets
                             WHERE project_id = ?1 AND kind = ?2",
                            params![project_id, kind],
                        )
                        .map_err(|error| error.to_string())?;
                }
            }
        }
        for (index, (upload, _)) in decoded_uploads.iter().enumerate() {
            let photo = workflow
                .photos
                .iter()
                .find(|photo| photo.id == upload.id)
                .ok_or_else(|| "A product photo reference is missing.".to_string())?;
            let relative_path = format!(
                "product-images/{}/{}.{}",
                project_id,
                photo.id,
                photo_extension(&photo.content_type)
                    .ok_or_else(|| "Unsupported product photo format.".to_string())?
            );
            transaction
                .execute(
                    "INSERT INTO affiliate_photos (id, project_id, file_name, content_type, relative_path)
                     VALUES (?1, ?2, ?3, ?4, ?5)",
                    params![photo.id, project_id, photo.file_name, photo.content_type, relative_path],
                )
                .map_err(|error| error.to_string())?;
            fs::rename(&staged_paths[index], &final_paths[index])
                .map_err(|error| format!("Could not finish saving product photo: {error}"))?;
        }
        for (index, (upload, _)) in decoded_audio_uploads.iter().enumerate() {
            let asset = selected_audio
                .iter()
                .find(|(kind, _)| *kind == upload.kind)
                .and_then(|(_, asset)| *asset)
                .ok_or_else(|| "An audio file reference is missing.".to_string())?;
            let relative_path = format!(
                "audio-assets/{}/{}-{}.{}",
                project_id,
                upload.kind,
                asset.id,
                audio_extension(&asset.content_type)
                    .ok_or_else(|| "Unsupported audio format.".to_string())?
            );
            transaction
                .execute(
                    "INSERT INTO affiliate_audio_assets
                     (project_id, kind, id, file_name, content_type, size_bytes, relative_path)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                    params![
                        project_id,
                        upload.kind,
                        asset.id,
                        asset.file_name,
                        asset.content_type,
                        asset.size_bytes,
                        relative_path
                    ],
                )
                .map_err(|error| error.to_string())?;
            fs::rename(&staged_audio_paths[index], &final_audio_paths[index])
                .map_err(|error| format!("Could not finish saving audio file: {error}"))?;
        }
        transaction.commit().map_err(|error| error.to_string())?;
        Ok((old_paths, old_audio_paths))
    })();

    match result {
        Ok((old_paths, old_audio_paths)) => {
            for path in &staged_paths {
                if path.exists() {
                    fs::remove_file(path).map_err(|error| {
                        format!("Could not clean up temporary product photo: {error}")
                    })?;
                }
            }
            for path in &staged_audio_paths {
                if path.exists() {
                    fs::remove_file(path).map_err(|error| {
                        format!("Could not clean up temporary audio file: {error}")
                    })?;
                }
            }
            for path in old_paths {
                let parts: Vec<_> = Path::new(&path).components().collect();
                let expected_project_directory = project_id.to_string();
                if parts.len() != 3
                    || parts[0].as_os_str() != "product-images"
                    || parts[1].as_os_str().to_str() != Some(expected_project_directory.as_str())
                {
                    return Err("An old product photo reference is invalid.".to_string());
                }
                let old_file = asset_root.join(Path::new(&path));
                if old_file.exists() {
                    fs::remove_file(old_file).map_err(|error| {
                        format!("Could not remove an unused product photo: {error}")
                    })?;
                }
            }
            for (kind, id, file_name, content_type, size_bytes, relative_path) in old_audio_paths {
                let expected_relative = Path::new("audio-assets")
                    .join(project_id.to_string())
                    .join(format!(
                        "{kind}-{id}.{}",
                        audio_extension(&content_type)
                            .ok_or_else(|| "An old audio reference is invalid.".to_string())?
                    ));
                if Path::new(&relative_path) != expected_relative
                    || !is_matching_audio_extension(&file_name, &content_type)
                    || size_bytes <= 0
                {
                    return Err("An old audio file reference is invalid.".to_string());
                }
                let old_file = asset_root.join(expected_relative);
                if old_file.exists() {
                    fs::remove_file(old_file).map_err(|error| {
                        format!("Could not remove replaced audio copy: {error}")
                    })?;
                }
            }
            Ok(workflow.clone())
        }
        Err(error) => {
            for path in staged_paths
                .iter()
                .chain(final_paths.iter())
                .chain(staged_audio_paths.iter())
                .chain(final_audio_paths.iter())
            {
                if path.exists() {
                    let _ = fs::remove_file(path);
                }
            }
            Err(error)
        }
    }
}

fn get_affiliate_workflow_in(
    connection: &Connection,
    project_id: i64,
) -> Result<Option<AffiliateWorkflow>, String> {
    let project_type: Option<String> = connection
        .query_row(
            "SELECT production_type FROM projects WHERE id = ?1",
            [project_id],
            |row| row.get(0),
        )
        .optional()
        .map_err(|error| error.to_string())?;
    if project_type.as_deref() != Some("affiliate") {
        return Err("This affiliate project is no longer available.".to_string());
    }
    let json: Option<String> = connection
        .query_row(
            "SELECT data_json FROM affiliate_workflows WHERE project_id = ?1",
            [project_id],
            |row| row.get(0),
        )
        .optional()
        .map_err(|error| error.to_string())?;
    json.map(|data| {
        let workflow: AffiliateWorkflow = serde_json::from_str(&data)
            .map_err(|error| format!("Could not read saved workflow: {error}"))?;
        validate_workflow(&workflow)?;
        Ok(workflow)
    })
    .transpose()
}

fn read_affiliate_photo_bytes_in(
    connection: &Connection,
    asset_root: &Path,
    project_id: i64,
    image_id: &str,
) -> Result<(Vec<u8>, String), String> {
    let workflow = get_affiliate_workflow_in(connection, project_id)?
        .ok_or_else(|| "Save the product brief before opening its photos.".to_string())?;
    let photo = workflow
        .photos
        .iter()
        .find(|photo| photo.id == image_id)
        .ok_or_else(|| "This product photo is no longer part of the project.".to_string())?;
    let relative_path: String = connection
        .query_row(
            "SELECT relative_path FROM affiliate_photos WHERE project_id = ?1 AND id = ?2",
            params![project_id, image_id],
            |row| row.get(0),
        )
        .map_err(|error| format!("Could not find saved product photo: {error}"))?;
    let expected = expected_photo_path(asset_root, project_id, photo)?;
    let expected_relative = Path::new("product-images")
        .join(project_id.to_string())
        .join(format!(
            "{}.{}",
            photo.id,
            photo_extension(&photo.content_type).expect("validated photo format")
        ));
    if Path::new(&relative_path) != expected_relative {
        return Err("The saved product photo path is invalid.".to_string());
    }
    let bytes =
        fs::read(expected).map_err(|error| format!("Could not read product photo: {error}"))?;
    if !image_has_expected_format(&bytes, &photo.content_type) {
        return Err(format!(
            "Saved product photo “{}” is damaged.",
            photo.file_name
        ));
    }
    Ok((bytes, photo.content_type.clone()))
}

fn read_affiliate_photo_in(
    connection: &Connection,
    asset_root: &Path,
    project_id: i64,
    image_id: &str,
) -> Result<String, String> {
    let (bytes, content_type) =
        read_affiliate_photo_bytes_in(connection, asset_root, project_id, image_id)?;
    Ok(format!(
        "data:{};base64,{}",
        content_type,
        BASE64.encode(bytes)
    ))
}

/// Detects the content type of raw image bytes from their magic
/// header, for photos that arrive outside the saved-photo registry
/// (e.g. a staged upload that has not been saved yet).
fn sniff_image_content_type(bytes: &[u8]) -> Option<&'static str> {
    ["image/jpeg", "image/png", "image/webp"]
        .into_iter()
        .find(|content_type| image_has_expected_format(bytes, content_type))
}

fn registered_audio_path_in(
    connection: &Connection,
    asset_root: &Path,
    project_id: i64,
    kind: &str,
    asset: &AffiliateAudioAsset,
) -> Result<PathBuf, String> {
    let (file_name, content_type, size_bytes, relative_path): (String, String, i64, String) =
        connection
            .query_row(
                "SELECT file_name, content_type, size_bytes, relative_path
                 FROM affiliate_audio_assets WHERE project_id = ?1 AND kind = ?2 AND id = ?3",
                params![project_id, kind, asset.id],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
            )
            .map_err(|error| {
                format!(
                    "Could not find saved audio file “{}”: {error}",
                    asset.file_name
                )
            })?;
    let expected = expected_audio_path(asset_root, project_id, kind, asset)?;
    let expected_relative = Path::new("audio-assets")
        .join(project_id.to_string())
        .join(format!(
            "{kind}-{}.{}",
            asset.id,
            audio_extension(&asset.content_type).expect("validated audio format")
        ));
    if Path::new(&relative_path) != expected_relative
        || file_name != asset.file_name
        || content_type != asset.content_type
        || u64::try_from(size_bytes).ok() != Some(asset.size_bytes)
    {
        return Err("The saved audio file reference is invalid.".to_string());
    }
    let metadata = fs::metadata(&expected)
        .map_err(|error| format!("Could not find audio file “{}”: {error}", asset.file_name))?;
    if metadata.len() != asset.size_bytes || metadata.len() > 50 * 1024 * 1024 {
        return Err(format!(
            "The saved audio file “{}” is missing or damaged.",
            asset.file_name
        ));
    }
    let bytes = fs::read(&expected)
        .map_err(|error| format!("Could not read audio file “{}”: {error}", asset.file_name))?;
    if !audio_has_expected_format(&bytes, &asset.content_type) {
        return Err(format!(
            "The saved audio file “{}” is damaged.",
            asset.file_name
        ));
    }
    Ok(expected)
}

fn prepare_audio_track(
    app_data: &Path,
    project_id: i64,
    kind: &str,
    asset: &AffiliateAudioAsset,
    source: &(PathBuf, f64),
    assets_directory: &Path,
    volume: u8,
    start_offset_ms: u32,
    fade_in_seconds: u16,
    fade_out_seconds: u16,
) -> Result<AudioRenderTrack, String> {
    let expected_source = expected_audio_path(app_data, project_id, kind, asset)?;
    if source.0 != expected_source {
        return Err("The selected audio file path is invalid.".to_string());
    }
    let extension = audio_extension(&asset.content_type)
        .ok_or_else(|| "A selected audio file has an unsupported format.".to_string())?;
    let destination = assets_directory.join(format!("audio-{kind}.{extension}"));
    fs::copy(&source.0, &destination).map_err(|error| {
        format!(
            "Could not copy audio file “{}” for rendering: {error}",
            asset.file_name
        )
    })?;
    Ok(AudioRenderTrack {
        path: destination,
        volume,
        start_offset_ms,
        fade_in_seconds,
        fade_out_seconds,
        source_duration_seconds: source.1,
    })
}

/// Scene durations + absolute word timings from stored text sync, or None
/// when sync is disabled/stale (different voice-over or scene set). Mirrors
/// `syncSceneTimings` in src/lib/textSync.ts: boundaries sit in the pause
/// between scenes, the last scene holds briefly after the final word.
fn synced_scene_timings(
    workflow: &AffiliateWorkflow,
) -> Option<(Vec<f64>, Vec<Vec<TextSyncWord>>, f64)> {
    let sync = workflow.text_sync.as_ref()?;
    let voice_over = workflow.audio.voice_over.as_ref()?;
    if !sync.enabled
        || sync.voice_over_asset_id != voice_over.id
        || sync.scenes.len() != workflow.scenes.len()
        || sync
            .scenes
            .iter()
            .zip(&workflow.scenes)
            .any(|(synced, scene)| synced.scene_id != scene.id)
    {
        return None;
    }
    let offset = f64::from(workflow.audio.voice_over_start_offset_ms) / 1000.0;
    let mut boundaries = vec![0.0_f64];
    for index in 1..sync.scenes.len() {
        let previous = &sync.scenes[index - 1];
        let current = &sync.scenes[index];
        let gap = (current.start - previous.end).max(0.0);
        let boundary = previous.end + gap.mul_add(0.5, 0.0).min(0.35) + offset;
        boundaries.push(boundary.max(boundaries[index - 1] + 0.4));
    }
    let total = (boundaries[boundaries.len() - 1] + 0.4)
        .max(sync.scenes.last().map_or(0.0, |scene| scene.end) + offset + 0.45);
    if !total.is_finite() || total <= 0.0 || total > 1200.0 {
        return None;
    }
    let durations = boundaries
        .iter()
        .enumerate()
        .map(|(index, start)| {
            let end = boundaries.get(index + 1).copied().unwrap_or(total);
            (end - start).max(0.4)
        })
        .collect();
    let words = sync
        .scenes
        .iter()
        .map(|scene| {
            scene
                .words
                .iter()
                .map(|word| TextSyncWord {
                    text: word.text.clone(),
                    start: word.start + offset,
                    end: word.end + offset,
                    matched: word.matched,
                })
                .collect()
        })
        .collect();
    Some((durations, words, total))
}

// Total duration window for motion-graphic modes, storyboard or
// voice-synced. Keep in sync with MOTION_MIN/MAX_DURATION_SECONDS in
// src/lib/motionModes.ts. Classic mode keeps its wider legacy range.
const MOTION_MIN_DURATION_SECONDS: f64 = 10.0;
const MOTION_MAX_DURATION_SECONDS: f64 = 60.0;

fn validate_motion_duration(motion_mode: &str, duration_seconds: f64) -> Result<(), String> {
    if motion_mode != "classic"
        && !(MOTION_MIN_DURATION_SECONDS..=MOTION_MAX_DURATION_SECONDS).contains(&duration_seconds)
    {
        return Err(format!(
            "Mode motion butuh total durasi {}–{} detik (sekarang {duration_seconds:.1} detik). Sesuaikan durasi adegan atau narasi sebelum render.",
            MOTION_MIN_DURATION_SECONDS as u32, MOTION_MAX_DURATION_SECONDS as u32
        ));
    }
    Ok(())
}

fn prepare_render_job(
    app_data: &Path,
    output_root: &Path,
    project_id: i64,
    workflow: &AffiliateWorkflow,
    audio_sources: &std::collections::HashMap<String, (PathBuf, f64)>,
    profile: &AffiliateRenderProfile,
) -> Result<(PathBuf, u32, PreparedAudio), String> {
    validate_workflow(workflow)?;
    if project_id <= 0 {
        return Err("This affiliate project has an invalid ID.".to_string());
    }
    if workflow.scenes.is_empty() {
        return Err("Add at least one storyboard scene before rendering.".to_string());
    }

    let storyboard_seconds: u32 = workflow
        .scenes
        .iter()
        .map(|scene| u32::from(scene.duration))
        .sum();
    let mut selected_photos = HashSet::new();
    for scene in &workflow.scenes {
        let image_id = scene.image_id.as_ref().ok_or_else(|| {
            format!(
                "Select a product photo for “{}” before rendering.",
                scene.title
            )
        })?;
        selected_photos.insert(image_id.as_str());
    }
    if storyboard_seconds == 0 || storyboard_seconds > 1200 {
        return Err("Storyboard duration must be between 1 second and 20 minutes.".to_string());
    }
    // Text sync (when active for the current voice-over) moves scene
    // boundaries to speech pauses; otherwise storyboard durations rule.
    let synced = synced_scene_timings(workflow);
    let duration_seconds = synced
        .as_ref()
        .map_or(f64::from(storyboard_seconds), |(_, _, total)| *total);

    let mut photo_sources = std::collections::HashMap::new();
    for photo in &workflow.photos {
        if !selected_photos.contains(photo.id.as_str()) {
            continue;
        }
        let source = expected_photo_path(app_data, project_id, photo)?;
        let metadata = fs::metadata(&source).map_err(|error| {
            format!(
                "Could not find product photo “{}”: {error}",
                photo.file_name
            )
        })?;
        if metadata.len() > 8 * 1024 * 1024 {
            return Err(format!(
                "Product photo “{}” is larger than 8 MB.",
                photo.file_name
            ));
        }
        let bytes = fs::read(&source).map_err(|error| {
            format!(
                "Could not read product photo “{}”: {error}",
                photo.file_name
            )
        })?;
        if !image_has_expected_format(&bytes, &photo.content_type) {
            return Err(format!("Product photo “{}” is damaged.", photo.file_name));
        }
        photo_sources.insert(photo.id.clone(), (source, photo.clone()));
    }

    let created_at = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|error| format!("Could not determine render time: {error}"))?
        .as_millis();
    let render_root = output_root.join(project_id.to_string());
    fs::create_dir_all(&render_root)
        .map_err(|error| format!("Could not prepare the project render folder: {error}"))?;
    let render_directory = render_root.join(format!("render-{created_at}-{}", profile.id));
    fs::create_dir(&render_directory)
        .map_err(|error| format!("Could not create a render job folder: {error}"))?;
    let prepared = (|| {
        let assets_directory = render_directory.join("assets");
        fs::create_dir(&assets_directory)
            .map_err(|error| format!("Could not prepare render assets: {error}"))?;

        let mut copied_assets: std::collections::HashMap<String, String> =
            std::collections::HashMap::new();
        let mut render_scenes = Vec::with_capacity(workflow.scenes.len());
        for (scene_index, scene) in workflow.scenes.iter().enumerate() {
            let image_id = scene.image_id.as_ref().ok_or_else(|| {
                format!(
                    "Select a product photo for “{}” before rendering.",
                    scene.title
                )
            })?;
            let (source, photo) = photo_sources.get(image_id).ok_or_else(|| {
                format!(
                    "The selected product photo for “{}” is unavailable.",
                    scene.title
                )
            })?;
            let asset_path = if let Some(path) = copied_assets.get(image_id) {
                path.clone()
            } else {
                let extension = photo_extension(&photo.content_type).ok_or_else(|| {
                    "A selected product photo has an unsupported format.".to_string()
                })?;
                let file_name = format!("photo-{}.{}", photo.id, extension);
                let relative_path = format!("assets/{file_name}");
                fs::copy(source, assets_directory.join(file_name)).map_err(|error| {
                    format!(
                        "Could not copy product photo “{}”: {error}",
                        photo.file_name
                    )
                })?;
                copied_assets.insert(image_id.clone(), relative_path.clone());
                relative_path
            };
            let is_endcard = scene.style == "endcard"
                || (scene_index + 1 == workflow.scenes.len() && workflow.scenes.len() > 1 && scene.style.is_empty());
            let profile_cta = is_endcard.then(|| profile.cta_text.clone());
            render_scenes.push(RenderDemoScene {
                duration: synced
                    .as_ref()
                    .map_or(f64::from(scene.duration), |(durations, _, _)| {
                        durations[scene_index]
                    }),
                image: asset_path,
                title: scene.title.clone(),
                on_screen_text: profile_cta.clone().unwrap_or_else(|| scene.on_screen_text.clone()),
                camera_movement: scene.camera_movement.clone(),
                transition: scene.transition.clone(),
                style: if is_endcard {
                    "endcard".to_string()
                } else {
                    match scene.style.as_str() {
                        "hook" | "feature" => scene.style.clone(),
                        _ => "standard".to_string(),
                    }
                },
                image_fit: if scene.image_fit == "cover" {
                    "cover".to_string()
                } else {
                    "contain".to_string()
                },
                // Profile CTA wording differs per platform, so voice-sync
                // word timings for the old CTA cannot be reused on endcard.
                sync_words: if profile_cta.is_some() {
                    Vec::new()
                } else {
                    synced
                        .as_ref()
                        .map_or_else(Vec::new, |(_, words, _)| words[scene_index].clone())
                },
            });
        }

        let mut prepared_audio = PreparedAudio::default();
        if let Some(asset) = workflow.audio.voice_over.as_ref() {
            let source = audio_sources.get("voiceOver").ok_or_else(|| {
                format!("The saved voice-over “{}” is unavailable.", asset.file_name)
            })?;
            prepared_audio.voice_over = Some(prepare_audio_track(
                app_data,
                project_id,
                "voiceOver",
                asset,
                source,
                &assets_directory,
                workflow.audio.voice_over_volume,
                workflow.audio.voice_over_start_offset_ms,
                0,
                0,
            )?);
        }
        if let Some(asset) = workflow.audio.music.as_ref() {
            let source = audio_sources.get("music").ok_or_else(|| {
                format!("The saved music file “{}” is unavailable.", asset.file_name)
            })?;
            prepared_audio.music = Some(prepare_audio_track(
                app_data,
                project_id,
                "music",
                asset,
                source,
                &assets_directory,
                workflow.audio.music_volume,
                workflow.audio.music_start_offset_ms,
                workflow.audio.music_fade_in_seconds,
                workflow.audio.music_fade_out_seconds,
            )?);
        }

        // Motion-graphic modes (see MOTION_MODES in render-demo.html) render
        // the product as a floating object; anything unknown falls back to
        // the classic full-frame photo renderer.
        const MOTION_MODES: [&str; 20] = [
            "pastel-pop", "biru-segar", "pink-manis", "kuning-ceria",
            "mint-tenang", "lavender-lembut", "senja-oranye", "mono-elegan",
            "neon-malam", "krim-vintage", "merah-berani", "awan-lembut",
            "permen", "tropis", "emas-premium", "putih-bersih", "fajar",
            "elektrik", "stroberi", "kopi-susu",
        ];
        // A picked custom mode ("custom:<id>") renders through the same
        // engine with its validated definition snapshot from the workflow.
        let mut custom_motion_mode = if workflow.motion_mode.starts_with("custom:") {
            workflow
                .custom_motion_mode
                .as_ref()
                .and_then(validated_custom_motion_mode)
        } else {
            None
        };
        if let Some(mode) = custom_motion_mode.as_mut() {
            // Segment profile wins over free placement: locked Shopee can
            // never drift; social CTA/badge stay inside its safe zone.
            mode.title_free = false;
            mode.title_align = "center".to_string();
            mode.title_rotation = 0;
            mode.badge_x = profile.center_x_percent.round() as i32;
            mode.badge_y = (profile.safe_top_percent + 2.0).round() as i32;
            mode.cta_y = profile.cta_y_percent.round() as i32;
            mode.show_arrow = profile.show_arrow;
            mode.show_progress = true;
            if profile.segment == "shopee" {
                mode.product_size = 100;
                mode.product_y = (profile.photo_top_percent + 21.5).round() as i32;
                mode.bob_amount = 0;
                mode.title_y = (profile.text_block_y_percent - 58.0).round() as i32;
            }
        }
        let motion_mode = if custom_motion_mode.is_some() {
            "custom".to_string()
        } else if MOTION_MODES.contains(&workflow.motion_mode.as_str()) {
            workflow.motion_mode.clone()
        } else {
            "classic".to_string()
        };
        validate_motion_duration(&motion_mode, duration_seconds)?;

        let data = RenderDemoData {
            product_name: workflow.product.product_name.clone(),
            duration_seconds,
            scenes: render_scenes,
            motion_mode,
            custom_motion_mode,
            photo_scale: if profile.segment == "shopee" || workflow.photo_scale == 0 {
                100
            } else {
                workflow.photo_scale.clamp(55, 110)
            },
            profile: profile.clone(),
        };
        let data_json = serde_json::to_vec_pretty(&data)
            .map_err(|error| format!("Could not prepare render data: {error}"))?;
        fs::write(render_directory.join("render.json"), data_json)
            .map_err(|error| format!("Could not save render data: {error}"))?;
        fs::write(
            render_directory.join("index.html"),
            include_str!("render-demo.html"),
        )
        .map_err(|error| format!("Could not prepare the renderer page: {error}"))?;

        Ok((
            (duration_seconds * 24.0).round().max(1.0) as u32,
            prepared_audio,
        ))
    })();
    match prepared {
        Ok((total_frames, audio)) => Ok((render_directory, total_frames, audio)),
        Err(error) => {
            if render_directory.exists() {
                fs::remove_dir_all(&render_directory).map_err(|cleanup_error| {
                    format!("{error}; could not clean the failed render job: {cleanup_error}")
                })?;
            }
            Err(error)
        }
    }
}

fn emit_render_progress(
    app: &AppHandle,
    project_id: i64,
    phase: &str,
    current_frame: u32,
    total_frames: u32,
    message: impl Into<String>,
) {
    let progress = AffiliateRenderProgress {
        project_id,
        phase: phase.to_string(),
        current_frame,
        total_frames,
        message: message.into(),
    };
    if let Err(error) = app.emit("affiliate-render-progress", progress) {
        eprintln!("Could not notify the UI about render progress: {error}");
    }
}

fn emit_motion_graphics_progress(
    app: &AppHandle,
    phase: &str,
    current_frame: u32,
    total_frames: u32,
    message: impl Into<String>,
) {
    let progress = MotionGraphicsRenderProgress {
        phase: phase.to_string(),
        current_frame,
        total_frames,
        message: message.into(),
    };
    if let Err(error) = app.emit("motion-graphics-render-progress", progress) {
        eprintln!("Could not notify the UI about motion graphics progress: {error}");
    }
}

fn parse_renderer_progress(line: &str) -> Option<(u32, u32)> {
    let frame_data = line.split_whitespace().nth(1)?;
    let (current, total) = frame_data.split_once('/')?;
    let current = current.parse().ok()?;
    let total = total.parse().ok()?;
    (total > 0 && current <= total).then_some((current, total))
}

fn validate_renderer_paths(
    engine_path: &str,
    ffmpeg_directory: &str,
) -> Result<(PathBuf, Option<std::ffi::OsString>), String> {
    validate_renderer_paths_with_runtime(engine_path, ffmpeg_directory, true)
}

fn validate_production_renderer_paths(
    engine_path: &str,
    ffmpeg_directory: &str,
    fallback_root: &Path,
    require_engine_playwright: bool,
) -> Result<(PathBuf, Option<std::ffi::OsString>), String> {
    if require_engine_playwright {
        validate_renderer_paths_with_runtime(engine_path, ffmpeg_directory, true)
    } else {
        Ok((
            fallback_root.to_path_buf(),
            configured_ffmpeg_search_path(ffmpeg_directory)?,
        ))
    }
}

fn validate_renderer_paths_with_runtime(
    engine_path: &str,
    ffmpeg_directory: &str,
    require_engine_playwright: bool,
) -> Result<(PathBuf, Option<std::ffi::OsString>), String> {
    let engine_path = engine_path.trim();
    if engine_path.is_empty() {
        return Err(
            "Configure the Lemo-Opuscar folder in Settings → Cinematic Engine. It must contain core/render/video.mjs."
                .to_string(),
        );
    }
    let engine_root = PathBuf::from(engine_path)
        .canonicalize()
        .map_err(|error| format!("Could not open the configured Lemo-Opuscar folder: {error}"))?;
    let mut required_paths = vec![engine_root.join("core").join("render").join("video.mjs")];
    if require_engine_playwright {
        required_paths.push(
            engine_root
                .join("node_modules")
                .join("playwright-core")
                .join("package.json"),
        );
    }
    for required in required_paths {
        if !required.is_file() {
            return Err(if require_engine_playwright {
                format!(
                    "The configured engine is missing {}. Point Settings → Cinematic Engine to the installed Lemo-Opuscar repository, then install its Node dependencies and matching Chromium headless shell.",
                    required.display()
                )
            } else {
                format!(
                    "The configured Lemo-Opuscar folder is missing {}. Choose the installed repository that contains core/render/video.mjs.",
                    required.display()
                )
            });
        }
    }

    Ok((engine_root, configured_ffmpeg_search_path(ffmpeg_directory)?))
}

fn configured_ffmpeg_search_path(
    ffmpeg_directory: &str,
) -> Result<Option<std::ffi::OsString>, String> {
    let ffmpeg_directory = ffmpeg_directory.trim();
    if ffmpeg_directory.is_empty() {
        return Ok(None);
    }
    let ffmpeg_directory = PathBuf::from(ffmpeg_directory)
        .canonicalize()
        .map_err(|error| format!("Could not open the configured FFmpeg folder: {error}"))?;
    let ffmpeg_executable = ffmpeg_directory.join(if cfg!(windows) {
        "ffmpeg.exe"
    } else {
        "ffmpeg"
    });
    if !ffmpeg_executable.is_file() {
        return Err(format!(
            "Could not find ffmpeg in {}. Configure the folder that contains ffmpeg.exe, or leave this setting blank if FFmpeg 7+ with libx264 is already on PATH.",
            ffmpeg_directory.display()
        ));
    }

    let current_path = std::env::var_os("PATH").unwrap_or_default();
    let mut paths = vec![ffmpeg_directory];
    paths.extend(std::env::split_paths(&current_path));
    let path = std::env::join_paths(paths)
        .map_err(|error| format!("Could not prepare the FFmpeg search path: {error}"))?;
    Ok(Some(path))
}

fn verify_renderer_dependencies(
    engine_root: &Path,
    path: Option<&std::ffi::OsStr>,
    require_audio: bool,
) -> Result<(), String> {
    let playwright_package = engine_root
        .join("node_modules")
        .join("playwright-core")
        .join("package.json");
    verify_renderer_dependencies_with_package(path, require_audio, &playwright_package)
}

fn verify_production_renderer_dependencies(
    path: Option<&std::ffi::OsStr>,
    require_audio: bool,
    playwright_package: &Path,
) -> Result<(), String> {
    verify_renderer_dependencies_with_package(path, require_audio, playwright_package)
}

fn verify_renderer_dependencies_with_package(
    path: Option<&std::ffi::OsStr>,
    require_audio: bool,
    playwright_package: &Path,
) -> Result<(), String> {
    let mut node = Command::new("node");
    node.arg("--version");
    if let Some(path) = path {
        node.env("PATH", path);
    }
    let node_output = node.output().map_err(|error| {
        format!("Node.js 20 or newer is required to run the renderer. Install Node.js and add node.exe to PATH: {error}")
    })?;
    if !node_output.status.success() {
        return Err(
            "Could not run Node.js. Install Node.js 20 or newer and add node.exe to PATH."
                .to_string(),
        );
    }
    let version = String::from_utf8_lossy(&node_output.stdout);
    let major = version
        .trim()
        .trim_start_matches('v')
        .split('.')
        .next()
        .and_then(|part| part.parse::<u32>().ok())
        .ok_or_else(|| format!("Could not read the Node.js version: {}", version.trim()))?;
    if major < 20 {
        return Err(format!(
            "The renderer requires Node.js 20 or newer; found {}.",
            version.trim()
        ));
    }
    if !playwright_package.is_file() {
        return Err(format!(
            "The required Playwright Core package is missing at {}.",
            playwright_package.display()
        ));
    }

    let mut ffmpeg = Command::new("ffmpeg");
    ffmpeg.arg("-version");
    if let Some(path) = path {
        ffmpeg.env("PATH", path);
    }
    let output = ffmpeg.output().map_err(|error| {
        format!("FFmpeg 7+ with libx264 is required. Add its bin folder to PATH or configure it in Settings → Cinematic Engine: {error}")
    })?;
    if !output.status.success() {
        return Err("FFmpeg could not start. Configure a folder containing ffmpeg.exe or add FFmpeg 7+ to PATH.".to_string());
    }
    let version = String::from_utf8_lossy(&output.stdout);
    let major = version
        .lines()
        .next()
        .and_then(|line| line.split_whitespace().nth(2))
        .map(|part| part.trim_start_matches('n'))
        .and_then(|part| part.split('.').next())
        .and_then(|part| part.parse::<u32>().ok())
        .ok_or_else(|| "Could not verify the FFmpeg version.".to_string())?;
    if major < 7 {
        return Err(format!(
            "The renderer requires FFmpeg 7 or newer; found version {major}."
        ));
    }

    let mut encoders = Command::new("ffmpeg");
    encoders.args(["-hide_banner", "-encoders"]);
    if let Some(path) = path {
        encoders.env("PATH", path);
    }
    let output = encoders
        .output()
        .map_err(|error| format!("Could not inspect FFmpeg encoders: {error}"))?;
    let encoder_list = format!(
        "{}{}",
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr)
    );
    if !output.status.success() || !encoder_list.contains("libx264") {
        return Err(
            "This FFmpeg build does not provide libx264, which is required for H.264 MP4 output."
                .to_string(),
        );
    }
    if require_audio {
        if !encoder_list
            .lines()
            .any(|line| line.split_whitespace().nth(1) == Some("aac"))
        {
            return Err(
                "This FFmpeg build does not provide the AAC audio encoder required for audio output."
                    .to_string(),
            );
        }
        let mut probe = Command::new("ffprobe");
        probe.arg("-version");
        if let Some(path) = path {
            probe.env("PATH", path);
        }
        let output = probe.output().map_err(|error| {
            format!("FFprobe is required to validate audio files. Install FFmpeg with ffprobe.exe: {error}")
        })?;
        if !output.status.success() {
            return Err(
                "FFprobe is required to validate audio files. Install FFmpeg with ffprobe.exe."
                    .to_string(),
            );
        }
    }
    Ok(())
}

fn ffprobe_json(file: &Path, path: Option<&std::ffi::OsStr>) -> Result<serde_json::Value, String> {
    let mut probe = Command::new("ffprobe");
    probe
        .args([
            "-v",
            "error",
            "-show_entries",
            "stream=codec_type,codec_name,width,height,avg_frame_rate,duration",
            "-show_entries",
            "format=duration",
            "-of",
            "json",
        ])
        .arg(file);
    if let Some(path) = path {
        probe.env("PATH", path);
    }
    let output = probe.output().map_err(|error| {
        format!(
            "Could not start FFprobe to validate audio: {error}. Install FFmpeg with ffprobe.exe."
        )
    })?;
    if !output.status.success() {
        let detail = String::from_utf8_lossy(&output.stderr);
        return Err(format!(
            "FFprobe could not inspect {}: {}",
            file.display(),
            detail.trim()
        ));
    }
    serde_json::from_slice(&output.stdout)
        .map_err(|error| format!("FFprobe returned invalid media details: {error}"))
}

fn media_duration_seconds(value: &serde_json::Value) -> Option<f64> {
    value
        .as_str()
        .and_then(|duration| duration.parse::<f64>().ok())
        .or_else(|| value.as_f64())
        .filter(|duration| duration.is_finite() && *duration > 0.0)
}

fn probe_audio_duration(file: &Path, path: Option<&std::ffi::OsStr>) -> Result<f64, String> {
    let media = ffprobe_json(file, path)?;
    let streams = media["streams"]
        .as_array()
        .ok_or_else(|| format!("FFprobe found no audio stream in {}.", file.display()))?;
    let audio_stream = streams
        .iter()
        .find(|stream| stream["codec_type"].as_str() == Some("audio"))
        .ok_or_else(|| format!("The file {} contains no audio stream.", file.display()))?;
    media_duration_seconds(&audio_stream["duration"])
        .or_else(|| media_duration_seconds(&media["format"]["duration"]))
        .filter(|duration| *duration <= 43_200.0)
        .ok_or_else(|| {
            format!(
                "Could not read a supported duration from {}.",
                file.display()
            )
        })
}

fn parse_frame_rate(value: &str) -> Option<f64> {
    let (numerator, denominator) = value.split_once('/')?;
    let numerator = numerator.parse::<f64>().ok()?;
    let denominator = denominator.parse::<f64>().ok()?;
    (denominator > 0.0).then_some(numerator / denominator)
}

fn validate_final_audio_render(
    output_path: &Path,
    expected_duration: f64,
    path: Option<&std::ffi::OsStr>,
) -> Result<(), String> {
    let media = ffprobe_json(output_path, path)?;
    let streams = media["streams"]
        .as_array()
        .ok_or_else(|| "FFprobe found no streams in the final MP4.".to_string())?;
    let video = streams
        .iter()
        .find(|stream| stream["codec_type"].as_str() == Some("video"))
        .ok_or_else(|| "The final MP4 does not contain a video stream.".to_string())?;
    if video["codec_name"].as_str() != Some("h264")
        || video["width"].as_u64() != Some(1080)
        || video["height"].as_u64() != Some(1920)
        || video["avg_frame_rate"]
            .as_str()
            .and_then(parse_frame_rate)
            .is_none_or(|fps| (fps - 24.0).abs() > 0.001)
    {
        return Err(
            "The final MP4 does not match the required H.264, 1080 × 1920, 24 FPS video format."
                .to_string(),
        );
    }
    let audio = streams
        .iter()
        .find(|stream| stream["codec_type"].as_str() == Some("audio"))
        .ok_or_else(|| {
            "FFprobe did not find the expected audio stream in the final MP4.".to_string()
        })?;
    if audio["codec_name"].as_str() != Some("aac") {
        return Err("The final audio stream is not encoded as AAC.".to_string());
    }
    let duration = media_duration_seconds(&media["format"]["duration"])
        .ok_or_else(|| "FFprobe could not read the final MP4 duration.".to_string())?;
    if (duration - expected_duration).abs() > 0.25 {
        return Err(format!(
            "The final MP4 duration ({duration:.3}s) differs from the storyboard duration ({expected_duration:.3}s)."
        ));
    }
    Ok(())
}

fn audio_filter(duration_seconds: f64, audio: &PreparedAudio) -> Result<String, String> {
    let duration = duration_seconds;
    let mut input_index = 1;
    let mut tracks = Vec::new();
    let mut track_labels = Vec::new();
    for (label, track) in [
        ("voiceover", audio.voice_over.as_ref()),
        ("music", audio.music.as_ref()),
    ] {
        let Some(track) = track else {
            continue;
        };
        if track.volume > 100
            || !track.source_duration_seconds.is_finite()
            || track.source_duration_seconds <= 0.0
        {
            return Err("An audio track contains invalid rendering settings.".to_string());
        }
        let offset = f64::from(track.start_offset_ms) / 1000.0;
        let mut filters = vec![
            "asetpts=PTS-STARTPTS".to_string(),
            format!("adelay={}:all=1", track.start_offset_ms),
            format!("volume={:.2}", f64::from(track.volume) / 100.0),
        ];
        let effective_end = (offset + track.source_duration_seconds).min(duration);
        let available = (effective_end - offset).max(0.0);
        if label == "music" && available > 0.0 {
            if track.fade_in_seconds > 0 {
                let fade_duration = f64::from(track.fade_in_seconds).min(available);
                filters.push(format!("afade=t=in:st={offset:.3}:d={fade_duration:.3}"));
            }
            if track.fade_out_seconds > 0 {
                let fade_duration = f64::from(track.fade_out_seconds).min(available);
                let fade_start = effective_end - fade_duration;
                filters.push(format!(
                    "afade=t=out:st={fade_start:.3}:d={fade_duration:.3}"
                ));
            }
        }
        filters.push(format!("apad=pad_dur={duration:.3}"));
        filters.push(format!("atrim=duration={duration:.3}"));
        tracks.push(format!("[{input_index}:a:0]{}[{label}]", filters.join(",")));
        track_labels.push(format!("[{label}]"));
        input_index += 1;
    }
    if tracks.is_empty() {
        return Err("No audio files were selected for mixing.".to_string());
    }
    let labels = track_labels.join("");
    let mix = if tracks.len() == 1 {
        "anull".to_string()
    } else {
        "amix=inputs=2:duration=longest:dropout_transition=0:normalize=0".to_string()
    };
    let mut filters = tracks;
    filters.push(format!(
        "{labels}{mix},alimiter=limit=0.95,atrim=duration={duration:.3}[audioout]"
    ));
    Ok(filters.join(";"))
}

fn finalize_render_mp4(
    renderer_output_path: &Path,
    output_path: &Path,
    duration_seconds: f64,
    audio: &PreparedAudio,
    path: Option<&std::ffi::OsStr>,
) -> Result<bool, String> {
    let has_audio = audio.voice_over.is_some() || audio.music.is_some();
    let mut finalize = Command::new("ffmpeg");
    finalize
        .args(["-hide_banner", "-loglevel", "error", "-y", "-i"])
        .arg(renderer_output_path);
    if let Some(track) = &audio.voice_over {
        finalize.args(["-i"]).arg(&track.path);
    }
    if let Some(track) = &audio.music {
        finalize.args(["-i"]).arg(&track.path);
    }
    if has_audio {
        let filter = audio_filter(duration_seconds, audio)?;
        finalize
            .args([
                "-filter_complex",
                &filter,
                "-map",
                "0:v:0",
                "-map",
                "[audioout]",
            ])
            .args([
                "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-t",
            ])
            .arg(format!("{duration_seconds:.3}"))
            .args(["-movflags", "+faststart"]);
    } else {
        finalize
            .args(["-c", "copy", "-movflags", "+faststart"])
            .arg(output_path);
    }
    if has_audio {
        finalize.arg(output_path);
    }
    if let Some(path) = path {
        finalize.env("PATH", path);
    }
    let output = finalize
        .output()
        .map_err(|error| format!("Could not start FFmpeg to finalize the MP4: {error}"))?;
    if !output.status.success() {
        let detail = String::from_utf8_lossy(&output.stderr);
        let detail = detail.trim();
        return Err(if detail.is_empty() {
            format!("FFmpeg could not finalize the MP4: {}", output.status)
        } else {
            format!("FFmpeg could not finalize the MP4:\n{detail}")
        });
    }
    let metadata = fs::metadata(output_path)
        .map_err(|error| format!("FFmpeg did not create the final MP4 file: {error}"))?;
    if metadata.len() == 0 {
        return Err("FFmpeg created an empty final MP4 file.".to_string());
    }
    if has_audio {
        validate_final_audio_render(output_path, duration_seconds, path)?;
    }
    Ok(has_audio)
}

fn run_renderer(
    app: &AppHandle,
    project_id: i64,
    engine_root: &Path,
    render_directory: &Path,
    total_frames: u32,
    audio: &PreparedAudio,
    path: Option<&std::ffi::OsStr>,
    profile: &AffiliateRenderProfile,
    meta: &ProductionMeta,
) -> Result<AffiliateRenderResult, String> {
    emit_render_progress(
        app,
        project_id,
        "rendering",
        0,
        total_frames,
        format!("Rendering {} frames with Cinematic Engine V1…", profile.label),
    );
    let render_started_ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|elapsed| elapsed.as_millis() as u64)
        .unwrap_or(0);
    let file_name = production_file_name(
        &meta.product_name,
        &profile.id,
        f64::from(total_frames) / 24.0,
        render_started_ms,
    );
    let output_path = render_directory.join(&file_name);
    let renderer_output_path = render_directory.join("video-rendered.mp4");
    let mut command = Command::new("node");
    command
        .arg(engine_root.join("core").join("render").join("video.mjs"))
        .arg(render_directory)
        .args([
            "--fps",
            "24",
            "--workers",
            "1",
            "--size",
            "1080x1920",
            "--out",
        ])
        .arg(&renderer_output_path)
        .current_dir(engine_root)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    if let Some(path) = path {
        command.env("PATH", path);
    }
    let mut child = command.spawn().map_err(|error| {
        format!("Could not start the Lemo-Opuscar renderer with Node.js. Check the engine path and Node.js installation: {error}")
    })?;
    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| "Could not capture renderer progress.".to_string())?;
    let stderr = child
        .stderr
        .take()
        .ok_or_else(|| "Could not capture renderer diagnostics.".to_string())?;
    let stderr_reader = thread::spawn(move || {
        let mut tail = VecDeque::new();
        for line in BufReader::new(stderr).lines() {
            let line =
                line.map_err(|error| format!("Could not read renderer diagnostics: {error}"))?;
            tail.push_back(line);
            if tail.len() > 80 {
                tail.pop_front();
            }
        }
        Ok::<String, String>(tail.into_iter().collect::<Vec<_>>().join("\n"))
    });

    for line in BufReader::new(stdout).lines() {
        let line = match line {
            Ok(line) => line,
            Err(error) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(format!("Could not read renderer progress: {error}"));
            }
        };
        if let Some((current, total)) = parse_renderer_progress(&line) {
            emit_render_progress(
                app,
                project_id,
                "rendering",
                current,
                total,
                format!("{}: rendered {current} of {total} frames.", profile.label),
            );
        }
    }
    let status = child
        .wait()
        .map_err(|error| format!("Could not wait for the renderer to finish: {error}"))?;
    let diagnostics = stderr_reader
        .join()
        .map_err(|_| "The renderer diagnostics reader stopped unexpectedly.".to_string())??;
    if !status.success() {
        let detail = diagnostics.trim();
        return Err(if detail.is_empty() {
            format!("The Cinematic Engine renderer exited with status {status}.")
        } else {
            format!("The Cinematic Engine renderer failed:\n{detail}")
        });
    }
    let metadata = fs::metadata(&renderer_output_path)
        .map_err(|error| format!("The renderer did not create an MP4 file: {error}"))?;
    if metadata.len() == 0 {
        return Err("The renderer created an empty MP4 file.".to_string());
    }

    let finalize_message = if audio.voice_over.is_some() || audio.music.is_some() {
        "Mixing audio and preparing the MP4 for in-app preview…"
    } else {
        "Preparing the MP4 for in-app preview…"
    };
    emit_render_progress(
        app,
        project_id,
        "rendering",
        total_frames,
        total_frames,
        finalize_message,
    );
    let finalized = finalize_render_mp4(
        &renderer_output_path,
        &output_path,
        f64::from(total_frames) / 24.0,
        audio,
        path,
    );
    let cleanup = if renderer_output_path.exists() {
        fs::remove_file(&renderer_output_path)
            .map_err(|error| format!("Could not remove the renderer's intermediate MP4: {error}"))
    } else {
        Ok(())
    };
    let has_audio = match finalized {
        Ok(has_audio) => {
            cleanup?;
            has_audio
        }
        Err(error) => {
            let output_cleanup = if output_path.exists() {
                fs::remove_file(&output_path).map_err(|cleanup_error| {
                    format!("Could not remove the incomplete MP4: {cleanup_error}")
                })
            } else {
                Ok(())
            };
            let errors = [cleanup.err(), output_cleanup.err()]
                .into_iter()
                .flatten()
                .collect::<Vec<_>>();
            if errors.is_empty() {
                return Err(error);
            }
            return Err(format!("{error}; {}", errors.join("; ")));
        }
    };

    let created_at = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|error| format!("Could not determine render completion time: {error}"))?
        .as_millis()
        .try_into()
        .map_err(|_| "Render completion time is out of range.".to_string())?;
    let thumbnail_path =
        extract_production_thumbnail(&output_path, render_directory, path);
    let result = AffiliateRenderResult {
        profile_id: profile.id.clone(),
        profile_label: profile.label.clone(),
        variants: Vec::new(),
        output_path: output_path.to_string_lossy().into_owned(),
        output_directory: render_directory.to_string_lossy().into_owned(),
        width: profile.width,
        height: profile.height,
        fps: 24,
        duration_seconds: f64::from(total_frames) / 24.0,
        has_audio,
        created_at,
        project_id: meta.project_id,
        product_name: meta.product_name.clone(),
        file_name,
        description: meta.description.clone(),
        hashtags: meta.hashtags.clone(),
        description_source: meta.description_source.clone(),
        posted: false,
        size_bytes: fs::metadata(&output_path).map(|meta| meta.len()).unwrap_or(0),
        thumbnail_path,
    };
    let manifest = serde_json::to_vec_pretty(&result)
        .map_err(|error| format!("Could not save render details: {error}"))?;
    fs::write(render_directory.join("render-result.json"), manifest)
        .map_err(|error| format!("Could not save render details: {error}"))?;
    Ok(result)
}

// ---------- Hasil Produksi (production library) ----------

#[derive(Clone, Debug, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", default)]
struct ProductionSettings {
    /// Folder pilihan pengguna (mis. F:\Lemo Hasil Produksi).
    /// Kosong = folder bawaan di app data.
    output_root: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct ProductionLibrary {
    output_root: String,
    default_root: String,
    using_custom_folder: bool,
    /// Video yang masih di folder lama (di luar folder aktif).
    legacy_count: usize,
    legacy_bytes: u64,
    notice: String,
    items: Vec<AffiliateRenderResult>,
}

#[derive(Clone, Debug)]
struct ProductionMeta {
    project_id: i64,
    product_name: String,
    description: String,
    hashtags: Vec<String>,
    description_source: String,
}

fn production_settings_path(app_data: &Path) -> PathBuf {
    app_data.join("production-settings.json")
}

fn load_production_settings(app_data: &Path) -> ProductionSettings {
    fs::read(production_settings_path(app_data))
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default()
}

fn default_production_root(app_data: &Path) -> PathBuf {
    app_data.join("affiliate-renders")
}

/// Folder aktif untuk render baru.
fn resolved_production_root(app_data: &Path) -> PathBuf {
    let settings = load_production_settings(app_data);
    let custom = settings.output_root.trim();
    if custom.is_empty() {
        default_production_root(app_data)
    } else {
        PathBuf::from(custom)
    }
}

/// Semua folder yang dipindai: folder aktif dulu, lalu folder bawaan
/// (hasil lama tetap kelihatan sebelum dipindah).
fn production_roots(app_data: &Path) -> Vec<PathBuf> {
    let active = resolved_production_root(app_data);
    let default = default_production_root(app_data);
    if active == default {
        vec![active]
    } else {
        vec![active, default]
    }
}

/// "HABOTEST HT123!" -> "habotest-ht123" (aman untuk nama file Windows).
fn slugify_production_name(value: &str) -> String {
    let mut slug = String::new();
    let mut last_dash = true;
    for ch in value.chars() {
        let folded = match ch {
            'à'..='å' | 'À'..='Å' => 'a',
            'è'..='ë' | 'È'..='Ë' => 'e',
            'ì'..='ï' | 'Ì'..='Ï' => 'i',
            'ò'..='ö' | 'Ò'..='Ö' => 'o',
            'ù'..='ü' | 'Ù'..='Ü' => 'u',
            'ñ' | 'Ñ' => 'n',
            'ç' | 'Ç' => 'c',
            other => other,
        };
        if folded.is_ascii_alphanumeric() {
            slug.push(folded.to_ascii_lowercase());
            last_dash = false;
        } else if !last_dash {
            slug.push('-');
            last_dash = true;
        }
        if slug.chars().count() >= 60 {
            break;
        }
    }
    let slug = slug.trim_matches('-').to_string();
    if slug.is_empty() {
        "produk".to_string()
    } else {
        slug
    }
}

/// produk-platform-durasi-tanggal-jam.mp4
/// contoh: habotest-ht123-facebook-reels-27dtk-20261221-1802.mp4
fn production_file_name(
    product_name: &str,
    profile_id: &str,
    duration_seconds: f64,
    created_at_ms: u64,
) -> String {
    let platform = match profile_id {
        "shopee-video" | "shopee" => "shopee".to_string(),
        "" => "video".to_string(),
        other => slugify_production_name(other),
    };
    let seconds = duration_seconds.round().max(1.0) as u64;
    let stamp = chrono::DateTime::from_timestamp_millis(created_at_ms as i64)
        .map(|utc| {
            utc.with_timezone(&chrono::Local)
                .format("%Y%m%d-%H%M")
                .to_string()
        })
        .unwrap_or_else(|| "00000000-0000".to_string());
    format!(
        "{}-{platform}-{seconds}dtk-{stamp}.mp4",
        slugify_production_name(product_name)
    )
}

/// Deskripsi + hashtag posting dari brief & script yang sudah dibuat
/// di awal proses (script biasanya hasil generate AI). CTA mengikuti
/// platform, jadi versi Shopee dan sosmed beda sendiri.
fn build_posting_copy(
    workflow: &AffiliateWorkflow,
    profile: &AffiliateRenderProfile,
) -> (String, Vec<String>, String) {
    let product = &workflow.product;
    let mut parts: Vec<String> = Vec::new();
    let mut source = "brief".to_string();
    if let Some(script) = workflow.script.as_ref() {
        source = "brief-script-ai".to_string();
        for text in [
            script.hook.trim(),
            script.product_introduction.trim(),
            script.main_benefits.trim(),
        ] {
            if !text.is_empty() && !parts.iter().any(|part| part == text) {
                parts.push(text.to_string());
            }
        }
    }
    if parts.is_empty() && !product.description.trim().is_empty() {
        parts.push(product.description.trim().to_string());
    }
    if parts.is_empty() && !product.features.trim().is_empty() {
        parts.push(product.features.trim().replace('\n', ", "));
    }
    if parts.is_empty() {
        parts.push(product.product_name.trim().to_string());
    }
    let cta = if profile.cta_text.trim().is_empty() {
        product.call_to_action.trim().to_string()
    } else {
        profile.cta_text.trim().to_string()
    };
    if !cta.is_empty() && !parts.iter().any(|part| part.contains(&cta)) {
        parts.push(cta);
    }
    let description = parts.join(" ");

    let mut hashtags: Vec<String> = Vec::new();
    let mut push_tag = |raw: &str, tags: &mut Vec<String>| {
        let slug = slugify_production_name(raw).replace('-', "");
        if slug.chars().count() >= 3 {
            let tag = format!("#{slug}");
            if !tags.contains(&tag) && tags.len() < 8 {
                tags.push(tag);
            }
        }
    };
    push_tag(&product.product_name, &mut hashtags);
    push_tag(&product.category, &mut hashtags);
    for word in product.product_name.split_whitespace() {
        if word.chars().count() >= 4 {
            push_tag(word, &mut hashtags);
        }
    }
    for generic in ["rekomendasiproduk", "racunshopee", "fyp"] {
        if profile.id.starts_with("shopee") || generic != "racunshopee" {
            push_tag(generic, &mut hashtags);
        }
    }
    (description, hashtags, source)
}

fn read_render_manifest(directory: &Path) -> Option<AffiliateRenderResult> {
    let bytes = fs::read(directory.join("render-result.json")).ok()?;
    let mut result: AffiliateRenderResult = serde_json::from_slice(&bytes).ok()?;
    let output = PathBuf::from(&result.output_path);
    // Manifest harus menunjuk MP4 di folder render itu sendiri.
    if output.parent() != Some(directory)
        || output.extension().and_then(|ext| ext.to_str()) != Some("mp4")
        || !output.is_file()
    {
        return None;
    }
    result.output_directory = directory.to_string_lossy().into_owned();
    if result.file_name.is_empty() {
        result.file_name = output
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_default();
    }
    if result.size_bytes == 0 {
        result.size_bytes = fs::metadata(&output).map(|meta| meta.len()).unwrap_or(0);
    }
    if result.thumbnail_path.is_empty() {
        let thumb = directory.join("thumbnail.jpg");
        if thumb.is_file() {
            result.thumbnail_path = thumb.to_string_lossy().into_owned();
        }
    }
    Some(result)
}

/// Pindai root/<id-proyek>/render-*/render-result.json di semua root.
fn scan_production_items(
    roots: &[PathBuf],
    project_names: &std::collections::HashMap<i64, String>,
) -> Vec<AffiliateRenderResult> {
    let mut items = Vec::new();
    let mut seen = HashSet::new();
    for root in roots {
        let Ok(project_entries) = fs::read_dir(root) else {
            continue;
        };
        for project_entry in project_entries.flatten() {
            let project_dir = project_entry.path();
            if !project_dir.is_dir() {
                continue;
            }
            let folder_project_id: i64 = project_dir
                .file_name()
                .and_then(|name| name.to_str())
                .and_then(|name| name.parse().ok())
                .unwrap_or(0);
            let Ok(render_entries) = fs::read_dir(&project_dir) else {
                continue;
            };
            for render_entry in render_entries.flatten() {
                let directory = render_entry.path();
                if !directory.is_dir() || !seen.insert(directory.clone()) {
                    continue;
                }
                let Some(mut item) = read_render_manifest(&directory) else {
                    continue;
                };
                if item.project_id <= 0 {
                    item.project_id = folder_project_id;
                }
                if item.product_name.is_empty() {
                    if let Some(name) = project_names.get(&item.project_id) {
                        item.product_name = name.clone();
                    }
                }
                item.variants = Vec::new();
                items.push(item);
            }
        }
    }
    items.sort_by(|a, b| b.created_at.cmp(&a.created_at));
    items
}

fn production_library(
    app_data: &Path,
    project_names: &std::collections::HashMap<i64, String>,
    notice: String,
) -> ProductionLibrary {
    let roots = production_roots(app_data);
    let active = roots[0].clone();
    let items = scan_production_items(&roots, project_names);
    let legacy: Vec<&AffiliateRenderResult> = items
        .iter()
        .filter(|item| !Path::new(&item.output_directory).starts_with(&active))
        .collect();
    ProductionLibrary {
        using_custom_folder: active != default_production_root(app_data),
        output_root: active.to_string_lossy().into_owned(),
        default_root: default_production_root(app_data)
            .to_string_lossy()
            .into_owned(),
        legacy_count: legacy.len(),
        legacy_bytes: legacy.iter().map(|item| item.size_bytes).sum(),
        notice,
        items,
    }
}

/// Folder render yang sah: tepat root/<proyek>/<render> di salah satu
/// root yang dikenal, dengan manifest valid. Menolak path sembarangan.
fn validate_production_directory(
    app_data: &Path,
    directory: &Path,
) -> Result<AffiliateRenderResult, String> {
    let known = production_roots(app_data).iter().any(|root| {
        directory
            .strip_prefix(root)
            .map(|relative| relative.components().count() == 2)
            .unwrap_or(false)
    });
    if !known {
        return Err("Folder hasil produksi tidak dikenal, muat ulang daftar.".to_string());
    }
    read_render_manifest(directory)
        .ok_or_else(|| "Video hasil produksi tidak ditemukan di folder itu.".to_string())
}

fn write_render_manifest(directory: &Path, result: &AffiliateRenderResult) -> Result<(), String> {
    let manifest = serde_json::to_vec_pretty(result)
        .map_err(|error| format!("Gagal menyimpan data hasil produksi: {error}"))?;
    fs::write(directory.join("render-result.json"), manifest)
        .map_err(|error| format!("Gagal menyimpan data hasil produksi: {error}"))
}

/// Bersihkan sisa render saja: assets/, index.html, render.json,
/// video-rendered.mp4. MP4, manifest, dan thumbnail tetap aman.
/// Mengembalikan (jumlah item terhapus, byte terbebas).
fn cleanup_render_leftovers(directory: &Path) -> Result<(usize, u64), String> {
    fn dir_size(path: &Path) -> u64 {
        if path.is_file() {
            return fs::metadata(path).map(|meta| meta.len()).unwrap_or(0);
        }
        fs::read_dir(path)
            .map(|entries| {
                entries
                    .flatten()
                    .map(|entry| dir_size(&entry.path()))
                    .sum()
            })
            .unwrap_or(0)
    }
    let mut removed = 0usize;
    let mut freed = 0u64;
    for name in ["assets", "index.html", "render.json", "video-rendered.mp4"] {
        let target = directory.join(name);
        if !target.exists() {
            continue;
        }
        let size = dir_size(&target);
        let result = if target.is_dir() {
            fs::remove_dir_all(&target)
        } else {
            fs::remove_file(&target)
        };
        result.map_err(|error| format!("Gagal membersihkan {name}: {error}"))?;
        removed += 1;
        freed += size;
    }
    Ok((removed, freed))
}

/// Pindah satu folder render, lintas drive pun bisa (salin lalu hapus).
fn move_render_directory(source: &Path, destination: &Path) -> Result<(), String> {
    if destination.exists() {
        return Err("tujuan sudah ada".to_string());
    }
    if let Some(parent) = destination.parent() {
        fs::create_dir_all(parent)
            .map_err(|error| format!("Gagal menyiapkan folder tujuan: {error}"))?;
    }
    if fs::rename(source, destination).is_ok() {
        return Ok(());
    }
    fn copy_tree(source: &Path, destination: &Path) -> Result<(), String> {
        fs::create_dir_all(destination)
            .map_err(|error| format!("Gagal menyalin folder: {error}"))?;
        for entry in fs::read_dir(source)
            .map_err(|error| format!("Gagal membaca folder lama: {error}"))?
            .flatten()
        {
            let target = destination.join(entry.file_name());
            if entry.path().is_dir() {
                copy_tree(&entry.path(), &target)?;
            } else {
                fs::copy(entry.path(), &target)
                    .map_err(|error| format!("Gagal menyalin file: {error}"))?;
            }
        }
        Ok(())
    }
    copy_tree(source, destination)?;
    fs::remove_dir_all(source)
        .map_err(|error| format!("Sudah tersalin, tetapi folder lama gagal dihapus: {error}"))
}

/// Ambil satu frame jadi thumbnail.jpg. Gagal = diam saja, video tetap jadi.
fn extract_production_thumbnail(
    video_path: &Path,
    directory: &Path,
    path: Option<&std::ffi::OsStr>,
) -> String {
    let thumbnail = directory.join("thumbnail.jpg");
    let mut command = Command::new("ffmpeg");
    command
        .args(["-hide_banner", "-loglevel", "error", "-y", "-ss", "1", "-i"])
        .arg(video_path)
        .args(["-frames:v", "1", "-vf", "scale=270:-2", "-q:v", "4"])
        .arg(&thumbnail);
    if let Some(path) = path {
        command.env("PATH", path);
    }
    match command.output() {
        Ok(output) if output.status.success() && thumbnail.is_file() => {
            thumbnail.to_string_lossy().into_owned()
        }
        _ => String::new(),
    }
}

fn latest_render_for_project(
    app_data: &Path,
    project_id: i64,
) -> Result<Option<AffiliateRenderResult>, String> {
    let roots = production_roots(app_data);
    let items = scan_production_items(&roots, &std::collections::HashMap::new());
    Ok(items
        .into_iter()
        .find(|item| item.project_id == project_id))
}

fn production_specifications_in(
    connection: &Connection,
) -> Result<Vec<(i64, production_specification::ProductionSpecification)>, String> {
    let mut statement = connection
        .prepare("SELECT project_id, data_json FROM production_specifications ORDER BY project_id")
        .map_err(|error| format!("Could not read saved production specifications: {error}"))?;
    let rows = statement
        .query_map([], |row| {
            Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?))
        })
        .map_err(|error| format!("Could not read saved production specifications: {error}"))?;
    let mut specifications = Vec::new();
    for row in rows {
        let (project_id, data_json) = row
            .map_err(|error| format!("Could not read a saved production specification: {error}"))?;
        let specification: production_specification::ProductionSpecification =
            serde_json::from_str(&data_json).map_err(|error| {
                format!(
                    "Saved production specification for project {project_id} is invalid: {error}"
                )
            })?;
        if specification.project.project_id != project_id {
            return Err(format!(
                "Saved production specification for project {project_id} belongs to another project."
            ));
        }
        specifications.push((project_id, specification));
    }
    Ok(specifications)
}

fn validate_production_render_record(
    render_root: &Path,
    render_directory: &Path,
    record: &ProductionSpecificationRenderRecord,
) -> Result<bool, String> {
    if record.project_id <= 0
        || record.specification_updated_at_unix_ms == 0
        || render_directory.parent() != Some(render_root)
        || !render_directory
            .file_name()
            .and_then(|name| name.to_str())
            .is_some_and(|name| name.starts_with("render-"))
        || Path::new(&record.result.output_directory) != render_directory
        || Path::new(&record.result.output_path) != render_directory.join("video.mp4")
        || record.result.width == 0
        || record.result.height == 0
        || record.result.fps == 0
        || !record.result.duration_seconds.is_finite()
        || record.result.duration_seconds <= 0.0
        || record.result.created_at == 0
        || !record.result.codec.eq_ignore_ascii_case("h264")
    {
        return Err("Saved production render metadata is invalid.".to_string());
    }
    let directory_metadata = match fs::symlink_metadata(render_directory) {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(false),
        Err(error) => return Err(format!("Could not inspect a saved render folder: {error}")),
    };
    if !directory_metadata.file_type().is_dir() {
        return Ok(false);
    }
    let output_path = render_directory.join("video.mp4");
    let output_metadata = match fs::symlink_metadata(&output_path) {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(false),
        Err(error) => return Err(format!("Could not inspect a saved MP4: {error}")),
    };
    Ok(output_metadata.file_type().is_file() && output_metadata.len() > 0)
}

fn save_production_render_record(
    render_root: &Path,
    record: &ProductionSpecificationRenderRecord,
) -> Result<(), String> {
    let render_directory = Path::new(&record.result.output_directory);
    if !validate_production_render_record(render_root, render_directory, record)? {
        return Err(
            "The production MP4 is missing or is not in managed render storage.".to_string(),
        );
    }
    let manifest = serde_json::to_vec_pretty(record)
        .map_err(|error| format!("Could not serialize production render details: {error}"))?;
    fs::write(render_directory.join(PRODUCTION_RENDER_MANIFEST), manifest)
        .map_err(|error| format!("Could not save production render details: {error}"))
}

fn latest_production_render_for_project(
    app_data: &Path,
    project_id: i64,
    specifications: &[(i64, production_specification::ProductionSpecification)],
) -> Result<Option<ProductionSpecificationRenderRecord>, String> {
    let render_root = app_data.join("motion-graphics-renders");
    let root_metadata = match fs::symlink_metadata(&render_root) {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(format!("Could not inspect managed render storage: {error}")),
    };
    if !root_metadata.file_type().is_dir() {
        return Err("Managed render storage is not a directory.".to_string());
    }

    let entries = fs::read_dir(&render_root)
        .map_err(|error| format!("Could not read managed production renders: {error}"))?;
    let mut latest: Option<ProductionSpecificationRenderRecord> = None;
    for entry in entries {
        let entry =
            entry.map_err(|error| format!("Could not read a managed render entry: {error}"))?;
        if !entry
            .file_type()
            .map_err(|error| format!("Could not inspect a managed render entry: {error}"))?
            .is_dir()
        {
            continue;
        }
        let render_directory = entry.path();
        let manifest_path = render_directory.join(PRODUCTION_RENDER_MANIFEST);
        match fs::symlink_metadata(&manifest_path) {
            Ok(metadata) if metadata.file_type().is_file() => {
                let contents = fs::read(&manifest_path).map_err(|error| {
                    format!("Could not read saved production render details: {error}")
                })?;
                let record: ProductionSpecificationRenderRecord = serde_json::from_slice(&contents)
                    .map_err(|error| {
                        format!("Saved production render details are invalid: {error}")
                    })?;
                if record.project_id != project_id {
                    continue;
                }
                if validate_production_render_record(&render_root, &render_directory, &record)? {
                    if latest
                        .as_ref()
                        .is_none_or(|current| current.result.created_at < record.result.created_at)
                    {
                        latest = Some(record);
                    }
                }
                continue;
            }
            Ok(_) => {
                return Err("A production render manifest is not a regular file.".to_string());
            }
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => {
                return Err(format!(
                    "Could not inspect saved production render details: {error}"
                ));
            }
        }

        let scene_path = render_directory.join("scene.json");
        let output_path = render_directory.join("video.mp4");
        let scene_contents = match fs::read(&scene_path) {
            Ok(contents) => contents,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => continue,
            Err(error) => return Err(format!("Could not read legacy render scene data: {error}")),
        };
        let scene_value: serde_json::Value = match serde_json::from_slice(&scene_contents) {
            Ok(value) => value,
            Err(_) => continue,
        };
        if scene_value.get("kind").and_then(serde_json::Value::as_str)
            != Some("production-specification")
        {
            continue;
        }
        let document: production_render::ProductionRenderDocument =
            serde_json::from_value(scene_value).map_err(|error| {
                format!("Legacy production render scene data is invalid: {error}")
            })?;
        let output_metadata = match fs::symlink_metadata(&output_path) {
            Ok(metadata) if metadata.file_type().is_file() && metadata.len() > 0 => metadata,
            Ok(_) => continue,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => continue,
            Err(error) => {
                return Err(format!(
                    "Could not inspect a legacy production MP4: {error}"
                ));
            }
        };

        let matching_projects =
            production_render::matching_project_specifications(&document, specifications)?;
        if matching_projects.len() != 1 {
            if matching_projects
                .iter()
                .any(|(candidate_id, _)| *candidate_id == project_id)
            {
                return Err(
                    "A legacy production render matches multiple projects and cannot be safely restored."
                        .to_string(),
                );
            }
            continue;
        }

        let (matched_project_id, specification_updated_at_unix_ms) = matching_projects[0];
        let created_at = output_metadata
            .modified()
            .map_err(|error| format!("Could not determine legacy render time: {error}"))?
            .duration_since(UNIX_EPOCH)
            .map_err(|error| format!("Legacy render time is invalid: {error}"))?
            .as_millis()
            .try_into()
            .map_err(|_| "Legacy render time is out of range.".to_string())?;
        let record = ProductionSpecificationRenderRecord {
            project_id: matched_project_id,
            specification_updated_at_unix_ms,
            result: crate::motion_graphics::MotionGraphicsRenderResult {
                output_path: output_path.to_string_lossy().into_owned(),
                output_directory: render_directory.to_string_lossy().into_owned(),
                width: document.canvas.width,
                height: document.canvas.height,
                fps: document.canvas.fps,
                duration_seconds: document.duration_seconds,
                codec: "h264".to_string(),
                created_at,
            },
        };
        if !validate_production_render_record(&render_root, &render_directory, &record)? {
            continue;
        }
        save_production_render_record(&render_root, &record)?;
        if matched_project_id == project_id
            && latest
                .as_ref()
                .is_none_or(|current| current.result.created_at < record.result.created_at)
        {
            latest = Some(record);
        }
    }
    Ok(latest)
}

fn validate_project(name: &str, production_type: &str, description: &str) -> Result<(), String> {
    let name = name.trim();
    if name.is_empty() {
        return Err("Project name is required.".to_string());
    }
    if name.chars().count() > 80 {
        return Err("Project name must be 80 characters or fewer.".to_string());
    }
    if !matches!(production_type, "general" | "documentary" | "affiliate") {
        return Err("Choose a supported production type.".to_string());
    }
    if description.chars().count() > 1200 {
        return Err("Project description must be 1,200 characters or fewer.".to_string());
    }
    Ok(())
}

fn create_project_in(
    connection: &Connection,
    name: &str,
    production_type: &str,
    description: &str,
) -> Result<Project, String> {
    validate_project(name, production_type, description)?;
    connection
        .execute(
            "INSERT INTO projects (name, production_type, description)
             VALUES (?1, ?2, ?3)",
            params![name.trim(), production_type, description.trim()],
        )
        .map_err(|error| error.to_string())?;
    let id = connection.last_insert_rowid();
    connection
        .query_row(
            "SELECT id, name, production_type, description, created_at
             FROM projects WHERE id = ?1",
            [id],
            project_from_row,
        )
        .map_err(|error| error.to_string())
}

fn list_projects_in(connection: &Connection) -> rusqlite::Result<Vec<Project>> {
    let mut statement = connection.prepare(
        "SELECT id, name, production_type, description, created_at
         FROM projects ORDER BY id DESC",
    )?;
    statement
        .query_map([], project_from_row)?
        .collect::<rusqlite::Result<Vec<_>>>()
}

#[tauri::command]
fn create_project(
    store: State<'_, ProjectStore>,
    name: String,
    production_type: String,
    description: String,
) -> Result<Project, String> {
    let mut connection = store
        .0
        .lock()
        .map_err(|error| format!("Project storage is unavailable: {error}"))?;
    create_project_in(&connection, &name, &production_type, &description)
}

#[tauri::command]
fn list_projects(store: State<'_, ProjectStore>) -> Result<Vec<Project>, String> {
    let mut connection = store
        .0
        .lock()
        .map_err(|error| format!("Project storage is unavailable: {error}"))?;
    list_projects_in(&connection).map_err(|error| error.to_string())
}


/// Ringkasan hasil hapus proyek untuk UI.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct DeletedProject {
    id: i64,
    name: String,
    /// Jumlah folder aset milik proyek yang ikut terhapus.
    removed_asset_dirs: usize,
    /// Diisi bila ada folder aset yang gagal dibersihkan (proyeknya
    /// sendiri sudah terhapus dari database).
    asset_cleanup_warning: Option<String>,
}

/// Folder aset yang jelas milik satu proyek (nama folder = id proyek).
const PROJECT_ASSET_DIRS: [&str; 5] = [
    "product-images",
    "audio-assets",
    "production-specification-images",
    "affiliate-renders",
    "generation-assets",
];

/// Hapus proyek beserta semua data terkaitnya. Tabel anak
/// (affiliate_workflows, affiliate_photos, affiliate_audio_assets,
/// video_generation_jobs, production_specifications,
/// creative_treatments) semuanya `ON DELETE CASCADE`, jadi satu
/// DELETE di `projects` membersihkan database; folder aset per
/// proyek di `asset_root` dihapus sesudahnya.
fn delete_project_in(
    connection: &Connection,
    asset_root: Option<&Path>,
    project_id: i64,
) -> Result<DeletedProject, String> {
    if project_id <= 0 {
        return Err("Id proyek tidak valid.".to_string());
    }
    // Cascade hanya bekerja bila foreign_keys menyala di koneksi ini.
    connection
        .execute_batch("PRAGMA foreign_keys = ON;")
        .map_err(|error| format!("Gagal menyiapkan penghapusan proyek: {error}"))?;
    let name = connection
        .query_row(
            "SELECT name FROM projects WHERE id = ?1",
            [project_id],
            |row| row.get::<_, String>(0),
        )
        .optional()
        .map_err(|error| format!("Gagal membaca proyek: {error}"))?
        .ok_or_else(|| {
            "Proyek tidak ditemukan; mungkin sudah terhapus. Muat ulang daftar proyek."
                .to_string()
        })?;
    let deleted = connection
        .execute("DELETE FROM projects WHERE id = ?1", [project_id])
        .map_err(|error| format!("Gagal menghapus proyek “{name}”: {error}"))?;
    if deleted == 0 {
        return Err(
            "Proyek tidak ditemukan; mungkin sudah terhapus. Muat ulang daftar proyek."
                .to_string(),
        );
    }

    let mut removed_asset_dirs = 0usize;
    let mut warnings: Vec<String> = Vec::new();
    if let Some(root) = asset_root {
        for dir_name in PROJECT_ASSET_DIRS {
            let directory = root.join(dir_name).join(project_id.to_string());
            match fs::remove_dir_all(&directory) {
                Ok(()) => removed_asset_dirs += 1,
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
                Err(error) => warnings.push(format!("{}: {error}", directory.display())),
            }
        }
    }
    Ok(DeletedProject {
        id: project_id,
        name,
        removed_asset_dirs,
        asset_cleanup_warning: if warnings.is_empty() {
            None
        } else {
            Some(format!(
                "Proyek terhapus, tetapi sebagian file asetnya gagal dibersihkan: {}",
                warnings.join("; ")
            ))
        },
    })
}

#[tauri::command]
fn delete_project(
    app: AppHandle,
    store: State<'_, ProjectStore>,
    id: i64,
) -> Result<DeletedProject, String> {
    let asset_root = app.path().app_data_dir().ok();
    if let Some(root) = asset_root.as_deref() {
        let custom_project = resolved_production_root(root).join(id.to_string());
        if custom_project != root.join("affiliate-renders").join(id.to_string()) {
            let _ = fs::remove_dir_all(custom_project);
        }
    }
    let connection = store
        .0
        .lock()
        .map_err(|error| format!("Penyimpanan proyek tidak tersedia: {error}"))?;
    delete_project_in(&connection, asset_root.as_deref(), id)
}

#[tauri::command]
fn generate_local_production_specification(
    store: State<'_, ProjectStore>,
    mut request: production_specification::GenerateSpecificationRequest,
) -> Result<production_specification::ProductionSpecification, String> {
    let connection = store
        .0
        .lock()
        .map_err(|error| format!("Project storage is unavailable: {error}"))?;
    request.project_name = connection
        .query_row(
            "SELECT name FROM projects WHERE id = ?1",
            [request.project_id],
            |row| row.get::<_, String>(0),
        )
        .optional()
        .map_err(|error| error.to_string())?
        .ok_or_else(|| "The selected project does not exist.".to_string())?;
    production_specification::generate_local(&request)
}

#[tauri::command]
fn resequence_production_specification(
    specification: production_specification::ProductionSpecification,
    manual_scene_frames: Vec<Option<u32>>,
) -> Result<production_specification::ProductionSpecification, String> {
    production_specification::resequence(&specification, manual_scene_frames)
}

#[tauri::command]
fn validate_production_specification(
    specification: production_specification::ProductionSpecification,
) -> Result<(), String> {
    production_specification::validate_specification(&specification)
}

#[tauri::command]
fn save_production_specification(
    app: AppHandle,
    store: State<'_, ProjectStore>,
    project_id: i64,
    specification: production_specification::ProductionSpecification,
    uploads: Vec<ProductionSpecificationImageUpload>,
) -> Result<production_specification::ProductionSpecification, String> {
    production_specification::validate_specification(&specification)?;
    if specification.project.project_id != project_id {
        return Err("The production specification belongs to a different project.".to_string());
    }
    if uploads.len() > 8 {
        return Err("Save at most 8 production images at once.".to_string());
    }
    {
        let connection = store
            .0
            .lock()
            .map_err(|error| format!("Project storage is unavailable: {error}"))?;
        let exists: bool = connection
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM projects WHERE id = ?1)",
                [project_id],
                |row| row.get(0),
            )
            .map_err(|error| error.to_string())?;
        if !exists {
            return Err("The selected project does not exist.".to_string());
        }
    }
    let asset_root = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("Could not locate local project storage: {error}"))?;
    let mut uploaded_ids = HashSet::new();
    let mut total_bytes = 0usize;
    for upload in uploads {
        if !uploaded_ids.insert(upload.image_id.clone()) {
            return Err("A production image was uploaded more than once.".to_string());
        }
        let image = specification
            .product_images
            .iter()
            .find(|image| image.id == upload.image_id)
            .ok_or_else(|| {
                "An uploaded image is not referenced by this specification.".to_string()
            })?;
        if image.content_type != upload.content_type {
            return Err("An uploaded image type does not match its saved reference.".to_string());
        }
        let bytes = BASE64
            .decode(&upload.base64_data)
            .map_err(|_| format!("Could not read the uploaded image “{}”.", image.file_name))?;
        total_bytes = total_bytes
            .checked_add(bytes.len())
            .ok_or_else(|| "The production image upload size overflowed.".to_string())?;
        if total_bytes > MAX_PRODUCTION_IMAGE_TOTAL_BYTES {
            return Err("Keep total production image uploads below 100 MB per save.".to_string());
        }
        save_production_specification_image_in(&asset_root, project_id, image, &bytes)?;
    }
    let mut connection = store
        .0
        .lock()
        .map_err(|error| format!("Project storage is unavailable: {error}"))?;
    let transaction = connection
        .transaction()
        .map_err(|error| format!("Could not begin the specification save: {error}"))?;
    let saved = production_specification::save_in(&transaction, project_id, &specification)?;
    creative_treatment::invalidate_approval_in(&transaction, project_id)?;
    transaction
        .commit()
        .map_err(|error| format!("Could not finish saving the specification: {error}"))?;
    Ok(saved)
}

#[tauri::command]
fn read_production_specification_image(
    app: AppHandle,
    store: State<'_, ProjectStore>,
    project_id: i64,
    image_id: String,
) -> Result<Option<String>, String> {
    let image = {
        let connection = store
            .0
            .lock()
            .map_err(|error| format!("Project storage is unavailable: {error}"))?;
        let Some(specification) = production_specification::get_in(&connection, project_id)? else {
            return Ok(None);
        };
        specification
            .product_images
            .into_iter()
            .find(|image| image.id == image_id)
            .ok_or_else(|| {
                "The requested image is not part of this project specification.".to_string()
            })?
    };
    let asset_root = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("Could not locate local project storage: {error}"))?;
    read_production_specification_image_in(&asset_root, project_id, &image)
}

#[tauri::command]
fn get_production_specification(
    store: State<'_, ProjectStore>,
    project_id: i64,
) -> Result<Option<production_specification::ProductionSpecification>, String> {
    let connection = store
        .0
        .lock()
        .map_err(|error| format!("Project storage is unavailable: {error}"))?;
    production_specification::get_in(&connection, project_id)
}

#[tauri::command]
fn create_creative_treatment(
    store: State<'_, ProjectStore>,
    project_id: i64,
) -> Result<creative_treatment::CreativeTreatment, String> {
    let connection = store
        .0
        .lock()
        .map_err(|error| format!("Project storage is unavailable: {error}"))?;
    let specification = production_specification::get_in(&connection, project_id)?
        .ok_or_else(|| "Save a Production Specification before creating a treatment.".to_string())?;
    creative_treatment::from_specification(&specification)
}

#[tauri::command]
fn get_creative_treatment(
    store: State<'_, ProjectStore>,
    project_id: i64,
) -> Result<Option<creative_treatment::CreativeTreatment>, String> {
    let connection = store
        .0
        .lock()
        .map_err(|error| format!("Project storage is unavailable: {error}"))?;
    creative_treatment::get_in(&connection, project_id)
}

fn validate_creative_treatment_assets(
    asset_root: &Path,
    treatment: &creative_treatment::CreativeTreatment,
    specification: &production_specification::ProductionSpecification,
) -> Result<(), String> {
    let mut validated_ids = HashSet::new();
    for scene in &treatment.scenes {
        for slot in &scene.asset_slots {
            if !validated_ids.insert(slot.asset_id.as_str()) {
                continue;
            }
            let image = specification
                .product_images
                .iter()
                .find(|image| image.id == slot.asset_id)
                .ok_or_else(|| {
                    format!(
                        "Asset “{}” in scene “{}” is not a managed image in this project.",
                        slot.asset_id, scene.title
                    )
                })?;
            let path = production_specification_image_path(
                asset_root,
                treatment.project_id,
                image,
            )?;
            let metadata = fs::symlink_metadata(&path).map_err(|error| {
                format!(
                    "Managed image “{}” is unavailable: {error}",
                    image.file_name
                )
            })?;
            if !metadata.file_type().is_file()
                || metadata.len() == 0
                || metadata.len() > MAX_PRODUCTION_IMAGE_BYTES as u64
            {
                return Err(format!(
                    "Managed image “{}” is missing, invalid, or exceeds 25 MB.",
                    image.file_name
                ));
            }
            let bytes = fs::read(&path).map_err(|error| {
                format!("Could not read managed image “{}”: {error}", image.file_name)
            })?;
            if !image_has_expected_format(&bytes, &image.content_type) {
                return Err(format!(
                    "Managed image “{}” is damaged or has the wrong format.",
                    image.file_name
                ));
            }
        }
    }
    Ok(())
}

#[tauri::command]
fn save_creative_treatment(
    app: AppHandle,
    store: State<'_, ProjectStore>,
    project_id: i64,
    treatment: creative_treatment::CreativeTreatment,
) -> Result<creative_treatment::CreativeTreatment, String> {
    let asset_root = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("Could not locate local project storage: {error}"))?;
    let connection = store
        .0
        .lock()
        .map_err(|error| format!("Project storage is unavailable: {error}"))?;
    let specification = production_specification::get_in(&connection, project_id)?
        .ok_or_else(|| "Save a Production Specification before saving its treatment.".to_string())?;
    creative_treatment::validate_for_specification(&treatment, &specification)?;
    validate_creative_treatment_assets(&asset_root, &treatment, &specification)?;
    creative_treatment::save_in(&connection, project_id, &treatment, &specification)
}

#[tauri::command]
fn approve_creative_treatment(
    app: AppHandle,
    store: State<'_, ProjectStore>,
    project_id: i64,
) -> Result<creative_treatment::TreatmentApprovalResult, String> {
    let asset_root = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("Could not locate local project storage: {error}"))?;
    let mut connection = store
        .0
        .lock()
        .map_err(|error| format!("Project storage is unavailable: {error}"))?;
    let transaction = connection
        .transaction()
        .map_err(|error| format!("Could not begin treatment approval: {error}"))?;
    let treatment = creative_treatment::get_in(&transaction, project_id)?
        .ok_or_else(|| "Save a Creative Treatment before approving it.".to_string())?;
    let specification = production_specification::get_in(&transaction, project_id)?
        .ok_or_else(|| "The project has no saved Production Specification.".to_string())?;
    creative_treatment::validate_for_specification(&treatment, &specification)?;
    validate_creative_treatment_assets(&asset_root, &treatment, &specification)?;
    let converted =
        creative_treatment::convert_to_specification(&treatment, &specification)?;
    let saved_specification =
        production_specification::save_in(&transaction, project_id, &converted)?;
    let approved = creative_treatment::approve_in(
        &transaction,
        &treatment,
        saved_specification.metadata.updated_at_unix_ms,
    )?;
    transaction
        .commit()
        .map_err(|error| format!("Could not finish treatment approval: {error}"))?;
    Ok(creative_treatment::TreatmentApprovalResult {
        treatment: approved,
        specification: saved_specification,
    })
}

#[tauri::command]
fn get_latest_production_render(
    app: AppHandle,
    store: State<'_, ProjectStore>,
    project_id: i64,
) -> Result<Option<ProductionSpecificationRenderRecord>, String> {
    if project_id <= 0 {
        return Err("The selected project has an invalid ID.".to_string());
    }
    let specifications = {
        let connection = store
            .0
            .lock()
            .map_err(|error| format!("Project storage is unavailable: {error}"))?;
        production_specifications_in(&connection)?
    };
    if !specifications
        .iter()
        .any(|(saved_project_id, _)| *saved_project_id == project_id)
    {
        return Ok(None);
    }
    let app_data = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("Could not locate local project storage: {error}"))?;
    latest_production_render_for_project(&app_data, project_id, &specifications)
}

#[tauri::command]
fn get_affiliate_workflow(
    store: State<'_, ProjectStore>,
    project_id: i64,
) -> Result<Option<AffiliateWorkflow>, String> {
    let connection = store
        .0
        .lock()
        .map_err(|error| format!("Project storage is unavailable: {error}"))?;
    get_affiliate_workflow_in(&connection, project_id)
}

#[tauri::command]
fn save_affiliate_workflow(
    app: AppHandle,
    store: State<'_, ProjectStore>,
    project_id: i64,
    workflow: AffiliateWorkflow,
    uploads: Vec<ProductPhotoUpload>,
    audio_uploads: Vec<AffiliateAudioUpload>,
) -> Result<AffiliateWorkflow, String> {
    let asset_root = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("Could not locate local project storage: {error}"))?;
    let mut connection = store
        .0
        .lock()
        .map_err(|error| format!("Project storage is unavailable: {error}"))?;
    save_affiliate_workflow_in(
        &mut connection,
        &asset_root,
        project_id,
        &workflow,
        &uploads,
        &audio_uploads,
    )
}

#[tauri::command]
fn read_affiliate_photo(
    app: AppHandle,
    store: State<'_, ProjectStore>,
    project_id: i64,
    image_id: String,
) -> Result<String, String> {
    let asset_root = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("Could not locate local project storage: {error}"))?;
    let connection = store
        .0
        .lock()
        .map_err(|error| format!("Project storage is unavailable: {error}"))?;
    read_affiliate_photo_in(&connection, &asset_root, project_id, &image_id)
}

/// Word-level Whisper transcription of the project's saved voice-over,
/// for kinetic-text sync. The audio path comes from the project registry
/// (never from the frontend), and the script/product name seed Whisper's
/// initial prompt so brand words are heard more accurately.
#[tauri::command]
async fn transcribe_affiliate_voice_over(
    app: AppHandle,
    store: State<'_, ProjectStore>,
    project_id: i64,
    model: Option<String>,
    model_dir: Option<String>,
) -> Result<serde_json::Value, String> {
    if project_id <= 0 {
        return Err("Proyek afiliasi tidak valid.".to_string());
    }
    let app_data = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("Penyimpanan proyek tidak ditemukan: {error}"))?;
    let (audio_path, initial_prompt) = {
        let connection = store
            .0
            .lock()
            .map_err(|error| format!("Penyimpanan proyek tidak tersedia: {error}"))?;
        let workflow = get_affiliate_workflow_in(&connection, project_id)?
            .ok_or_else(|| "Simpan proyek dulu sebelum sinkron teks.".to_string())?;
        let asset = workflow.audio.voice_over.as_ref().ok_or_else(|| {
            "Pilih atau buat voice-over dulu, baru sinkronkan teksnya.".to_string()
        })?;
        let audio_path =
            registered_audio_path_in(&connection, &app_data, project_id, "voiceOver", asset)?;
        let narration = workflow
            .script
            .as_ref()
            .map(|script| script.narration.clone())
            .unwrap_or_else(|| {
                workflow
                    .scenes
                    .iter()
                    .map(|scene| scene.narration.clone())
                    .collect::<Vec<_>>()
                    .join(" ")
            });
        let prompt = format!(
            "Video afiliasi bahasa Indonesia tentang {}. {}",
            workflow.product.product_name, narration
        );
        (audio_path, prompt)
    };
    let transcribe_app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        clipper::transcribe_audio_path(&transcribe_app, &audio_path, &initial_prompt, model.as_deref(), model_dir.as_deref())
    })
    .await
    .map_err(|error| format!("Proses transkripsi berhenti: {error}"))?
}

/// Native background removal ("Lepas latar"). Runs the ISNet model
/// in-process via ONNX Runtime instead of inside the webview, whose
/// WASM build cannot run on WebKitGTK. Accepts either a saved photo
/// (`project_id` + `photo_id`) or a not-yet-saved photo as base64
/// (`source_base64`), and returns the transparent cut-out as base64
/// PNG so the frontend can keep using its staged-upload flow.
#[tauri::command]
async fn remove_photo_background(
    app: AppHandle,
    store: State<'_, ProjectStore>,
    project_id: Option<i64>,
    photo_id: Option<String>,
    source_base64: Option<String>,
) -> Result<String, String> {
    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("Could not locate local project storage: {error}"))?;
    let source_bytes: Vec<u8> = match (project_id, photo_id, source_base64) {
        (Some(project_id), Some(photo_id), _) => {
            let connection = store
                .0
                .lock()
                .map_err(|error| format!("Project storage is unavailable: {error}"))?;
            let (bytes, _content_type) =
                read_affiliate_photo_bytes_in(&connection, &app_data_dir, project_id, &photo_id)?;
            bytes
        }
        (_, _, Some(source_base64)) => {
            // Accept both plain base64 and a full data: URL.
            let encoded = source_base64
                .strip_prefix("data:")
                .and_then(|rest| rest.split_once(',').map(|(_, data)| data))
                .unwrap_or(&source_base64);
            BASE64
                .decode(encoded)
                .map_err(|error| format!("Foto sumber tidak valid: {error}"))?
        }
        _ => {
            return Err(
                "Tentukan foto tersimpan (projectId + photoId) atau foto baru (sourceBase64)."
                    .to_string(),
            );
        }
    };
    if source_bytes.is_empty() || source_bytes.len() > 8 * 1024 * 1024 {
        return Err("Foto sumber kosong atau melebihi 8 MB.".to_string());
    }
    if sniff_image_content_type(&source_bytes).is_none() {
        return Err("Format foto sumber tidak didukung (pakai JPEG, PNG, atau WebP).".to_string());
    }
    let png_bytes = tauri::async_runtime::spawn_blocking(move || {
        background_removal::remove_background(&app_data_dir, &source_bytes)
    })
    .await
    .map_err(|error| format!("Proses lepas latar berhenti: {error}"))??;
    Ok(BASE64.encode(png_bytes))
}

#[tauri::command]
async fn render_affiliate_video(
    app: AppHandle,
    store: State<'_, ProjectStore>,
    renders: State<'_, RenderManager>,
    project_id: i64,
    engine_path: String,
    ffmpeg_directory: String,
) -> Result<AffiliateRenderResult, String> {
    let app_data = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("Could not locate local project storage: {error}"))?;
    let (workflow, saved_audio_paths) = {
        let connection = store
            .0
            .lock()
            .map_err(|error| format!("Project storage is unavailable: {error}"))?;
        let workflow = get_affiliate_workflow_in(&connection, project_id)?
            .ok_or_else(|| "Save the affiliate workflow before rendering.".to_string())?;
        let mut audio_paths = std::collections::HashMap::new();
        if let Some(asset) = workflow.audio.voice_over.as_ref() {
            audio_paths.insert(
                "voiceOver".to_string(),
                registered_audio_path_in(&connection, &app_data, project_id, "voiceOver", asset)?,
            );
        }
        if let Some(asset) = workflow.audio.music.as_ref() {
            audio_paths.insert(
                "music".to_string(),
                registered_audio_path_in(&connection, &app_data, project_id, "music", asset)?,
            );
        }
        (workflow, audio_paths)
    };
    let active_render = renders.claim()?;
    let output_root = resolved_production_root(&app_data);
    let require_audio = workflow.audio.voice_over.is_some() || workflow.audio.music.is_some();
    let render_app = app.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let _active_render = active_render;
        emit_render_progress(
            &render_app,
            project_id,
            "preparing",
            0,
            0,
            "Checking dependencies and preparing project assets…",
        );
        let (engine_root, path) = validate_renderer_paths(&engine_path, &ffmpeg_directory)?;
        verify_renderer_dependencies(&engine_root, path.as_deref(), require_audio)?;
        let mut audio_sources = std::collections::HashMap::new();
        for (kind, audio_path) in saved_audio_paths {
            let duration = probe_audio_duration(&audio_path, path.as_deref())?;
            audio_sources.insert(kind, (audio_path, duration));
        }
        let profiles = render_profiles_for_workflow(&workflow);
        let mut variants = Vec::with_capacity(profiles.len());
        for profile in &profiles {
            let (render_directory, total_frames, audio) = prepare_render_job(
                &app_data,
                &output_root,
                project_id,
                &workflow,
                &audio_sources,
                profile,
            )?;
            emit_render_progress(
                &render_app,
                project_id,
                "preparing",
                0,
                total_frames,
                format!("Assets are ready. Rendering {}…", profile.label),
            );
            let (description, hashtags, description_source) =
                build_posting_copy(&workflow, profile);
            let meta = ProductionMeta {
                project_id,
                product_name: workflow.product.product_name.clone(),
                description,
                hashtags,
                description_source,
            };
            let render_result = run_renderer(
                &render_app,
                project_id,
                &engine_root,
                &render_directory,
                total_frames,
                &audio,
                path.as_deref(),
                profile,
                &meta,
            );
            match render_result {
                Ok(render) => variants.push(render),
                Err(error) => {
                    if render_directory.exists() {
                        fs::remove_dir_all(&render_directory).map_err(|cleanup_error| {
                            format!("{error}; could not clean the failed render job: {cleanup_error}")
                        })?;
                    }
                    return Err(format!("Render {} gagal: {error}", profile.label));
                }
            }
        }
        let mut result = variants
            .last()
            .cloned()
            .ok_or_else(|| "Tidak ada profil render yang dipilih.".to_string())?;
        if variants.len() > 1 {
            result.variants = variants;
        }
        Ok(result)
    })
    .await
    .map_err(|error| format!("The render worker stopped unexpectedly: {error}"))?;

    match result {
        Ok(render) => {
            emit_render_progress(
                &app,
                project_id,
                "complete",
                (render.duration_seconds * f64::from(render.fps)).round() as u32,
                (render.duration_seconds * f64::from(render.fps)).round() as u32,
                if render.variants.len() > 1 { "Dua versi MP4 selesai dirender." } else { "MP4 render completed." },
            );
            Ok(render)
        }
        Err(error) => {
            emit_render_progress(&app, project_id, "failed", 0, 0, error.clone());
            Err(error)
        }
    }
}

#[tauri::command]
fn get_motion_graphics_demo_scene() -> Result<motion_graphics::MotionGraphicsScene, String> {
    motion_graphics::demo_scene()
}

#[tauri::command]
async fn render_motion_graphics_video(
    app: AppHandle,
    renders: State<'_, RenderManager>,
    scene: motion_graphics::MotionGraphicsScene,
    engine_path: String,
    ffmpeg_directory: String,
) -> Result<motion_graphics::MotionGraphicsRenderResult, String> {
    motion_graphics::validate_scene(&scene)?;
    let app_data = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("Could not locate local project storage: {error}"))?;
    let active_render = renders.claim()?;
    let render_app = app.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let _active_render = active_render;
        emit_motion_graphics_progress(
            &render_app,
            "preparing",
            0,
            0,
            "Checking local renderer tools and preparing the demo scene…",
        );
        let (engine_root, path) = validate_renderer_paths(&engine_path, &ffmpeg_directory)?;
        verify_renderer_dependencies(&engine_root, path.as_deref(), false)?;
        let total_frames = (scene.duration_seconds * f64::from(scene.canvas.fps)).round() as u32;
        emit_motion_graphics_progress(
            &render_app,
            "rendering",
            0,
            total_frames,
            "Rendering the 2D motion graphics scene…",
        );
        motion_graphics::render(
            &scene,
            &engine_root,
            path.as_deref(),
            &app_data.join("motion-graphics-renders"),
            |current_frame, total_frames| {
                emit_motion_graphics_progress(
                    &render_app,
                    "rendering",
                    current_frame,
                    total_frames,
                    "Rendering deterministic frames and encoding H.264…",
                );
            },
        )
    })
    .await
    .map_err(|error| format!("The motion graphics render worker stopped unexpectedly: {error}"))?;

    match result {
        Ok(render) => {
            emit_motion_graphics_progress(
                &app,
                "complete",
                (render.duration_seconds * f64::from(render.fps)).round() as u32,
                (render.duration_seconds * f64::from(render.fps)).round() as u32,
                "MP4 export passed FFprobe and full-decode validation.",
            );
            Ok(render)
        }
        Err(error) => {
            emit_motion_graphics_progress(&app, "failed", 0, 0, error.clone());
            Err(error)
        }
    }
}

#[tauri::command]
async fn render_production_specification_video(
    app: AppHandle,
    store: State<'_, ProjectStore>,
    renders: State<'_, RenderManager>,
    project_id: i64,
    expected_updated_at_unix_ms: u64,
    renderer: String,
    engine_path: String,
    ffmpeg_directory: String,
) -> Result<motion_graphics::MotionGraphicsRenderResult, String> {
    if project_id <= 0 {
        return Err("The selected project has an invalid ID.".to_string());
    }
    let use_opuscar = match renderer.as_str() {
        "opuscar" => true,
        "phase6f-fallback" => false,
        _ => return Err("Choose Lemo-Opuscar or the Phase 6F fallback renderer.".to_string()),
    };
    let active_render = renders.claim()?;
    let (specification, treatment) = {
        let connection = store
            .0
            .lock()
            .map_err(|error| format!("Project storage is unavailable: {error}"))?;
        let specification = production_specification::get_in(&connection, project_id)?
            .ok_or_else(|| "This project has no saved production specification.".to_string())?;
        let treatment = creative_treatment::get_in(&connection, project_id)?;
        (specification, treatment)
    };
    if specification.project.project_id != project_id {
        return Err(
            "The saved production specification belongs to a different project.".to_string(),
        );
    }
    if specification.metadata.updated_at_unix_ms != expected_updated_at_unix_ms {
        return Err(
            "The saved production specification changed since it was reviewed. Reopen it, review the latest version, and validate it before rendering."
                .to_string(),
        );
    }
    production_specification::validate_specification(&specification)?;
    let app_data = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("Could not locate local project storage: {error}"))?;
    let studio_root = Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .ok_or_else(|| "Could not locate the Lemo Studio project directory.".to_string())?;
    let fallback_root = studio_root.to_path_buf();
    let playwright_package = studio_root
        .join("node_modules")
        .join("playwright-core")
        .join("package.json");
    let render_root = app_data.join("motion-graphics-renders");
    let worker_render_root = render_root.clone();
    let render_app = app.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let _active_render = active_render;
        emit_motion_graphics_progress(
            &render_app,
            "preparing",
            0,
            specification.video_format.total_frames,
            "Checking saved production data and preparing managed project images…",
        );
        let (engine_root, path) = validate_production_renderer_paths(
            &engine_path,
            &ffmpeg_directory,
            &fallback_root,
            use_opuscar,
        )?;
        let renderer_playwright_package = if use_opuscar {
            engine_root
                .join("node_modules")
                .join("playwright-core")
                .join("package.json")
        } else {
            playwright_package
        };
        verify_production_renderer_dependencies(
            path.as_deref(),
            false,
            &renderer_playwright_package,
        )?;
        let (document, assets) = production_render::adapt(&specification, &app_data)?;
        let narration = approved_treatment_narration_cues(treatment, &specification)?;
        emit_motion_graphics_progress(
            &render_app,
            "rendering",
            0,
            document.total_frames,
            if use_opuscar {
                "Rendering the approved production specification with Lemo-Opuscar…"
            } else {
                "Rendering the approved production specification with the Phase 6F fallback…"
            },
        );
        let mut report_progress = |current_frame, total_frames| {
            emit_motion_graphics_progress(
                &render_app,
                "rendering",
                current_frame,
                total_frames,
                if use_opuscar {
                    "Lemo-Opuscar is rendering scene frames and encoding H.264…"
                } else {
                    "Phase 6F is rendering scene frames and encoding H.264…"
                },
            );
        };
        if use_opuscar {
            motion_graphics::render_production_with_opuscar(
                &document,
                &assets,
                &narration,
                &engine_root,
                path.as_deref(),
                &worker_render_root,
                &mut report_progress,
            )
        } else {
            motion_graphics::render_production(
                &document,
                &assets,
                &engine_root,
                &renderer_playwright_package,
                path.as_deref(),
                &worker_render_root,
                &mut report_progress,
            )
        }
    })
    .await
    .map_err(|error| format!("The production render worker stopped unexpectedly: {error}"))?;

    match result {
        Ok(render) => {
            let record = ProductionSpecificationRenderRecord {
                project_id,
                specification_updated_at_unix_ms: expected_updated_at_unix_ms,
                result: render.clone(),
            };
            save_production_render_record(&render_root, &record).map_err(|error| {
                format!("The MP4 rendered, but its project link could not be saved: {error}")
            })?;
            let total_frames = (render.duration_seconds * f64::from(render.fps)).round() as u32;
            emit_motion_graphics_progress(
                &app,
                "complete",
                total_frames,
                total_frames,
                if use_opuscar {
                    "Lemo-Opuscar production MP4 passed FFprobe and full-decode validation."
                } else {
                    "Phase 6F fallback MP4 passed FFprobe and full-decode validation."
                },
            );
            Ok(render)
        }
        Err(error) => {
            emit_motion_graphics_progress(&app, "failed", 0, 0, error.clone());
            Err(error)
        }
    }
}

fn approved_treatment_narration_cues(
    treatment: Option<creative_treatment::CreativeTreatment>,
    specification: &production_specification::ProductionSpecification,
) -> Result<Vec<motion_graphics::OpuscarNarrationCue>, String> {
    let Some(treatment) = treatment else {
        return Ok(Vec::new());
    };
    if treatment.status != creative_treatment::TreatmentStatus::Approved
        || treatment.approved_specification_updated_at_unix_ms
            != Some(specification.metadata.updated_at_unix_ms)
    {
        return Ok(Vec::new());
    }
    creative_treatment::validate_for_specification(&treatment, specification)?;
    treatment
        .scenes
        .iter()
        .filter(|scene| !scene.narration_text.trim().is_empty())
        .map(|scene| {
            let saved_scene = specification
                .storyboard
                .iter()
                .find(|saved_scene| saved_scene.id == scene.id)
                .ok_or_else(|| {
                    format!(
                        "Approved narration refers to missing storyboard scene “{}”.",
                        scene.title
                    )
                })?;
            if scene.order != saved_scene.order
                || scene.start_frame != saved_scene.start_frame
                || scene.end_frame != saved_scene.end_frame
            {
                return Err(format!(
                    "Approved narration timing for “{}” does not match the saved storyboard.",
                    scene.title
                ));
            }
            Ok(motion_graphics::OpuscarNarrationCue {
                scene_id: scene.id.clone(),
                start_frame: scene.start_frame,
                end_frame: scene.end_frame,
                text: scene.narration_text.clone(),
            })
        })
        .collect()
}

#[tauri::command]
fn analyze_smart_composition(
    request: smart_composition::CompositionRequest,
) -> Result<smart_composition::CompositionResult, String> {
    smart_composition::analyze(&request)
}

#[tauri::command]
fn build_smart_timeline(
    request: smart_timeline::TimelineRequest,
) -> Result<smart_timeline::SmartTimeline, String> {
    smart_timeline::sequence(&request)
}

#[tauri::command]
fn get_latest_affiliate_render(
    app: AppHandle,
    store: State<'_, ProjectStore>,
    project_id: i64,
) -> Result<Option<AffiliateRenderResult>, String> {
    let connection = store
        .0
        .lock()
        .map_err(|error| format!("Project storage is unavailable: {error}"))?;
    get_affiliate_workflow_in(&connection, project_id)?
        .ok_or_else(|| "Save the affiliate workflow before opening render results.".to_string())?;
    let app_data = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("Could not locate local project storage: {error}"))?;
    latest_render_for_project(&app_data, project_id)
}

#[tauri::command]
fn open_affiliate_render_folder(
    app: AppHandle,
    store: State<'_, ProjectStore>,
    project_id: i64,
) -> Result<(), String> {
    let connection = store
        .0
        .lock()
        .map_err(|error| format!("Project storage is unavailable: {error}"))?;
    get_affiliate_workflow_in(&connection, project_id)?
        .ok_or_else(|| "Save the affiliate workflow before opening render results.".to_string())?;
    let app_data = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("Could not locate local project storage: {error}"))?;
    let render = latest_render_for_project(&app_data, project_id)?
        .ok_or_else(|| "This project does not have a completed render yet.".to_string())?;
    #[cfg(target_os = "windows")]
    {
        Command::new("explorer.exe")
            .arg(render.output_directory)
            .spawn()
            .map_err(|error| format!("Could not open the render folder: {error}"))?;
        Ok(())
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = render;
        Err("Opening the render folder is currently supported on Windows.".to_string())
    }
}

fn project_names_in(
    connection: &Connection,
) -> Result<std::collections::HashMap<i64, String>, String> {
    let mut statement = connection
        .prepare("SELECT id, name FROM projects")
        .map_err(|error| format!("Gagal membaca daftar proyek: {error}"))?;
    let rows = statement
        .query_map([], |row| Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?)))
        .map_err(|error| format!("Gagal membaca daftar proyek: {error}"))?;
    let mut names = std::collections::HashMap::new();
    for row in rows {
        let (id, name) = row.map_err(|error| format!("Gagal membaca proyek: {error}"))?;
        names.insert(id, name);
    }
    Ok(names)
}

fn production_app_data(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map_err(|error| format!("Folder data aplikasi tidak ditemukan: {error}"))
}

#[tauri::command]
fn get_production_library(
    app: AppHandle,
    store: State<'_, ProjectStore>,
) -> Result<ProductionLibrary, String> {
    let app_data = production_app_data(&app)?;
    let connection = store
        .0
        .lock()
        .map_err(|error| format!("Penyimpanan proyek tidak tersedia: {error}"))?;
    let names = project_names_in(&connection)?;
    Ok(production_library(&app_data, &names, String::new()))
}

/// Atur folder hasil produksi. folder kosong = kembali ke bawaan.
/// move_existing memindah hasil lama ke folder baru (tidak menimpa).
#[tauri::command]
fn set_production_output_folder(
    app: AppHandle,
    store: State<'_, ProjectStore>,
    folder: String,
    move_existing: bool,
) -> Result<ProductionLibrary, String> {
    let app_data = production_app_data(&app)?;
    let folder = folder.trim().to_string();
    let new_root = if folder.is_empty() {
        default_production_root(&app_data)
    } else {
        let path = PathBuf::from(&folder);
        if !path.is_absolute() {
            return Err(
                "Pilih folder dengan alamat lengkap, contoh F:\\Lemo Hasil Produksi."
                    .to_string(),
            );
        }
        path
    };
    fs::create_dir_all(&new_root).map_err(|error| {
        format!(
            "Folder {} tidak bisa dibuat/dipakai: {error}",
            new_root.display()
        )
    })?;
    // Pastikan benar-benar bisa ditulis sebelum disimpan.
    let probe = new_root.join(".lemo-write-test");
    fs::write(&probe, b"ok").map_err(|error| {
        format!(
            "Folder {} tidak bisa ditulis: {error}",
            new_root.display()
        )
    })?;
    let _ = fs::remove_file(&probe);

    let old_roots = production_roots(&app_data);
    let settings = ProductionSettings {
        output_root: if folder.is_empty() {
            String::new()
        } else {
            folder.clone()
        },
    };
    fs::create_dir_all(&app_data)
        .map_err(|error| format!("Folder data aplikasi tidak bisa dibuat: {error}"))?;
    let bytes = serde_json::to_vec_pretty(&settings)
        .map_err(|error| format!("Gagal menyimpan pengaturan folder: {error}"))?;
    fs::write(production_settings_path(&app_data), bytes)
        .map_err(|error| format!("Gagal menyimpan pengaturan folder: {error}"))?;

    let mut notice = String::new();
    if move_existing {
        let mut moved = 0usize;
        let mut skipped = 0usize;
        for root in old_roots.iter().filter(|root| *root != &new_root) {
            let Ok(project_entries) = fs::read_dir(root) else {
                continue;
            };
            for project_entry in project_entries.flatten() {
                let project_dir = project_entry.path();
                if !project_dir.is_dir() {
                    continue;
                }
                let Some(project_folder) = project_dir.file_name().map(|n| n.to_owned())
                else {
                    continue;
                };
                let Ok(render_entries) = fs::read_dir(&project_dir) else {
                    continue;
                };
                for render_entry in render_entries.flatten() {
                    let source = render_entry.path();
                    if !source.is_dir() || read_render_manifest(&source).is_none() {
                        continue;
                    }
                    let destination = new_root
                        .join(&project_folder)
                        .join(render_entry.file_name());
                    match move_render_directory(&source, &destination) {
                        Ok(()) => {
                            moved += 1;
                            if let Some(mut item) = read_render_manifest(&destination) {
                                item.output_directory =
                                    destination.to_string_lossy().into_owned();
                                item.output_path = destination
                                    .join(&item.file_name)
                                    .to_string_lossy()
                                    .into_owned();
                                if !item.thumbnail_path.is_empty() {
                                    item.thumbnail_path = destination
                                        .join("thumbnail.jpg")
                                        .to_string_lossy()
                                        .into_owned();
                                }
                                let _ = write_render_manifest(&destination, &item);
                            }
                        }
                        Err(_) => skipped += 1,
                    }
                }
            }
        }
        notice = format!("{moved} video dipindah ke folder baru");
        if skipped > 0 {
            notice.push_str(&format!(
                ", {skipped} dilewati karena tujuan sudah ada atau gagal dipindah"
            ));
        }
        notice.push('.');
    }

    let connection = store
        .0
        .lock()
        .map_err(|error| format!("Penyimpanan proyek tidak tersedia: {error}"))?;
    let names = project_names_in(&connection)?;
    Ok(production_library(&app_data, &names, notice))
}

#[tauri::command]
fn update_production_item(
    app: AppHandle,
    output_directory: String,
    description: String,
    hashtags: Vec<String>,
    posted: bool,
) -> Result<AffiliateRenderResult, String> {
    let app_data = production_app_data(&app)?;
    let directory = PathBuf::from(&output_directory);
    let mut item = validate_production_directory(&app_data, &directory)?;
    if description.chars().count() > 4000 {
        return Err("Deskripsi maksimal 4.000 karakter.".to_string());
    }
    item.description = description.trim().to_string();
    item.hashtags = hashtags
        .into_iter()
        .map(|tag| {
            let tag = tag.trim().trim_start_matches('#');
            format!("#{}", slugify_production_name(tag).replace('-', ""))
        })
        .filter(|tag| tag.chars().count() > 1)
        .take(20)
        .collect();
    item.posted = posted;
    item.description_source = "edit-sendiri".to_string();
    write_render_manifest(&directory, &item)?;
    Ok(item)
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct ProductionCleanupResult {
    removed_items: usize,
    freed_bytes: u64,
    item: AffiliateRenderResult,
}

/// Bersihkan sisa render; video + deskripsi tetap aman.
#[tauri::command]
fn cleanup_production_render(
    app: AppHandle,
    output_directory: String,
) -> Result<ProductionCleanupResult, String> {
    let app_data = production_app_data(&app)?;
    let directory = PathBuf::from(&output_directory);
    let item = validate_production_directory(&app_data, &directory)?;
    let (removed_items, freed_bytes) = cleanup_render_leftovers(&directory)?;
    Ok(ProductionCleanupResult {
        removed_items,
        freed_bytes,
        item,
    })
}

/// Hapus video beserta folder rendernya. Wajib konfirmasi nama file persis.
#[tauri::command]
fn delete_production_video(
    app: AppHandle,
    output_directory: String,
    confirm_file_name: String,
) -> Result<(), String> {
    let app_data = production_app_data(&app)?;
    let directory = PathBuf::from(&output_directory);
    let item = validate_production_directory(&app_data, &directory)?;
    if confirm_file_name.trim() != item.file_name {
        return Err(format!(
            "Konfirmasi tidak cocok. Ketik nama file persis: {}",
            item.file_name
        ));
    }
    fs::remove_dir_all(&directory)
        .map_err(|error| format!("Gagal menghapus video: {error}"))
}

#[tauri::command]
fn open_production_folder(
    app: AppHandle,
    output_directory: Option<String>,
) -> Result<(), String> {
    let app_data = production_app_data(&app)?;
    let directory = match output_directory {
        Some(value) if !value.trim().is_empty() => {
            let directory = PathBuf::from(value.trim());
            validate_production_directory(&app_data, &directory)?;
            directory
        }
        _ => {
            let root = resolved_production_root(&app_data);
            fs::create_dir_all(&root)
                .map_err(|error| format!("Folder hasil produksi tidak bisa dibuat: {error}"))?;
            root
        }
    };
    #[cfg(target_os = "windows")]
    let mut command = {
        let mut command = Command::new("explorer.exe");
        command.arg(&directory);
        command
    };
    #[cfg(target_os = "macos")]
    let mut command = {
        let mut command = Command::new("open");
        command.arg(&directory);
        command
    };
    #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
    let mut command = {
        let mut command = Command::new("xdg-open");
        command.arg(&directory);
        command
    };
    command
        .spawn()
        .map_err(|error| format!("Gagal membuka folder: {error}"))?;
    Ok(())
}


// ---------- Potong Video + Transkrip + Caption ----------

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct PotongProgress {
    phase: String,
    percent: f64,
}

fn emit_potong_progress(app: &AppHandle, phase: &str, percent: f64) {
    let _ = app.emit(
        "potong-render-progress",
        PotongProgress {
            phase: phase.to_string(),
            percent,
        },
    );
}

/// Izinkan file pilihan pengguna diputar pratinjau lewat asset protocol
/// (scope bawaan hanya folder app-data). Hanya file yang barusan
/// dipilih/dijatuhkan pengguna sendiri yang dibuka.
fn allow_preview_file(app: &AppHandle, path: &Path) {
    let _ = app.asset_protocol_scope().allow_file(path);
}

/// Probe satu video bahan + buka izin pratinjau file itu.
#[tauri::command]
async fn potong_probe_video(
    app: AppHandle,
    path: String,
) -> Result<captions::CaptionVideoProbe, String> {
    let probe_path = path.clone();
    let probe = tauri::async_runtime::spawn_blocking(move || {
        captions::probe_caption_video_inner(&probe_path)
    })
    .await
    .map_err(|error| format!("Probe video berhenti tidak wajar: {error}"))??;
    allow_preview_file(&app, Path::new(path.trim()));
    Ok(probe)
}


/// Filmstrip + waveform asli satu file bahan (di-cache di temp),
/// untuk garis waktu multi jalur. Frame dibuka izin pratinjaunya.
#[tauri::command]
async fn potong_clip_assets(
    app: AppHandle,
    path: String,
) -> Result<video_editor::ClipAssets, String> {
    let cache_root = std::env::temp_dir().join("lemo-potong-assets");
    let assets_path = path.clone();
    let assets = tauri::async_runtime::spawn_blocking(move || {
        video_editor::clip_assets(&assets_path, &cache_root)
    })
    .await
    .map_err(|error| format!("Siapkan filmstrip/waveform berhenti tidak wajar: {error}"))??;
    for frame in &assets.frame_paths {
        allow_preview_file(&app, Path::new(frame));
    }
    allow_preview_file(&app, Path::new(path.trim()));
    Ok(assets)
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PotongSaveRecordingRequest {
    base64_data: String,
    #[serde(default)]
    mime_type: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct PotongSavedRecording {
    path: String,
}

/// Simpan hasil rekam mic dari editor (MediaRecorder, base64) jadi
/// file audio sementara yang bisa dirender/ditranskrip seperti file
/// voice over biasa.
#[tauri::command]
async fn potong_save_voice_recording(
    app: AppHandle,
    request: PotongSaveRecordingRequest,
) -> Result<PotongSavedRecording, String> {
    let bytes = BASE64
        .decode(request.base64_data.trim())
        .map_err(|_| "Data rekaman voice over tidak valid.".to_string())?;
    if bytes.is_empty() {
        return Err("Rekaman voice over kosong. Coba rekam lagi.".to_string());
    }
    if bytes.len() > 50 * 1024 * 1024 {
        return Err("Rekaman voice over terlalu besar (maksimal 50 MB).".to_string());
    }
    let extension = if request.mime_type.contains("ogg") {
        "ogg"
    } else if request.mime_type.contains("mp4") || request.mime_type.contains("m4a") {
        "m4a"
    } else if request.mime_type.contains("wav") {
        "wav"
    } else {
        "webm"
    };
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let directory = std::env::temp_dir().join("lemo-potong-video");
    fs::create_dir_all(&directory)
        .map_err(|error| format!("Folder rekaman gagal dibuat: {error}"))?;
    let path = directory.join(format!("voice-over-{stamp}.{extension}"));
    fs::write(&path, &bytes)
        .map_err(|error| format!("Gagal menyimpan rekaman voice over: {error}"))?;
    allow_preview_file(&app, &path);
    Ok(PotongSavedRecording {
        path: path.to_string_lossy().into_owned(),
    })
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PotongTimelineRequest {
    segments: Vec<video_editor::EditorSegment>,
    #[serde(default)]
    extra_clips: Vec<video_editor::ExtraClip>,
    #[serde(default)]
    native_audio: video_editor::NativeAudioSettings,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct PotongTranscriptAudio {
    audio_path: String,
    duration_seconds: f64,
}

/// Render audio gabungan garis waktu hasil potongan (WAV sementara)
/// supaya transkrip Whisper mendengar persis hasil potongan, bukan
/// file asli. Progress fase "audio" lewat event potong-render-progress.
#[tauri::command]
async fn potong_prepare_transcript_audio(
    app: AppHandle,
    request: PotongTimelineRequest,
) -> Result<PotongTranscriptAudio, String> {
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let directory = std::env::temp_dir().join("lemo-potong-video");
    let audio_path = directory.join(format!("transkrip-{stamp}.wav"));
    let render_app = app.clone();
    let render_path = audio_path.clone();
    let duration = tauri::async_runtime::spawn_blocking(move || {
        let mut emit = |percent: f64| emit_potong_progress(&render_app, "audio", percent);
        video_editor::render_timeline_audio(&request.segments, &request.extra_clips, &request.native_audio, &render_path, &mut emit)
    })
    .await
    .map_err(|error| format!("Siapkan audio transkrip berhenti tidak wajar: {error}"))??;
    allow_preview_file(&app, &audio_path);
    Ok(PotongTranscriptAudio {
        audio_path: audio_path.to_string_lossy().into_owned(),
        duration_seconds: duration,
    })
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PotongRenderRequest {
    title: String,
    segments: Vec<video_editor::EditorSegment>,
    /// Klip jalur tambahan multi timeline (video/teks/musik/voiceover).
    #[serde(default)]
    extra_clips: Vec<video_editor::ExtraClip>,
    /// Jalur Suara bawaan: bisu/hapus/volume.
    #[serde(default)]
    native_audio: video_editor::NativeAudioSettings,
    #[serde(default)]
    use_caption: bool,
    #[serde(default)]
    words_json: String,
    #[serde(default)]
    preset_id: String,
    #[serde(default = "default_true")]
    use_model: bool,
    #[serde(default)]
    use_animation: bool,
    #[serde(default)]
    animation_id: String,
    #[serde(default)]
    box_animation_id: String,
    #[serde(default = "default_caption_x")]
    x_percent: f64,
    #[serde(default = "default_caption_y")]
    y_percent: f64,
    #[serde(default = "default_caption_align")]
    align: String,
    #[serde(default = "default_caption_scale")]
    scale_percent: f64,
    #[serde(default = "default_words_per_caption")]
    words_per_caption: u8,
    /// Cuplikan transkrip untuk deskripsi Hasil Produksi (boleh kosong).
    #[serde(default)]
    description: String,
}

fn default_caption_x() -> f64 {
    45.0
}
fn default_caption_y() -> f64 {
    58.0
}
fn default_caption_align() -> String {
    "tengah".to_string()
}
fn default_caption_scale() -> f64 {
    100.0
}

fn default_words_per_caption() -> u8 {
    4
}

/// Render garis waktu sekali jadi MP4 (dengan caption terbakar bila
/// diminta) langsung masuk Hasil Produksi: folder pilihan pengguna,
/// nama file otomatis judul-potong-video-durasi-tanggal-jam.mp4,
/// manifest + thumbnail seperti render afiliasi.
#[tauri::command]
async fn potong_render_video(
    app: AppHandle,
    request: PotongRenderRequest,
) -> Result<AffiliateRenderResult, String> {
    let app_data = production_app_data(&app)?;
    if request.use_caption {
        let words: serde_json::Value = serde_json::from_str(&request.words_json)
            .map_err(|_| "Data kata caption tidak valid. Transkrip ulang dulu.".to_string())?;
        if words.as_array().map(|list| list.is_empty()).unwrap_or(true) {
            return Err(
                "Caption belum ada isinya. Jalankan Transkrip otomatis dulu,                  atau render tanpa caption."
                    .to_string(),
            );
        }
    }
    let render_app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        potong_render_video_inner(&render_app, &app_data, &request)
    })
    .await
    .map_err(|error| format!("Render Potong Video berhenti tidak wajar: {error}"))?
}

fn potong_render_video_inner(
    app: &AppHandle,
    app_data: &Path,
    request: &PotongRenderRequest,
) -> Result<AffiliateRenderResult, String> {
    video_editor::validate_segments(&request.segments)?;
    let title = {
        let trimmed = request.title.trim();
        if trimmed.is_empty() {
            "Potong Video".to_string()
        } else {
            trimmed.chars().take(120).collect::<String>()
        }
    };
    let created_at: u64 = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|error| format!("Waktu render tidak terbaca: {error}"))?
        .as_millis()
        .try_into()
        .map_err(|_| "Waktu render di luar jangkauan.".to_string())?;
    // Id proyek negatif unik per render: folder hasil tetap pola
    // root/<id>/render-*/ yang dikenali Hasil Produksi, grupnya
    // memakai judul video ini.
    let project_id = -((created_at / 1000) as i64).max(1);
    let root = resolved_production_root(app_data);
    let render_directory = root
        .join(project_id.to_string())
        .join(format!("render-{created_at}-potong-video"));
    fs::create_dir_all(&render_directory).map_err(|error| {
        format!(
            "Folder hasil produksi {} tidak bisa dibuat: {error}",
            render_directory.display()
        )
    })?;

    let work = (|| -> Result<AffiliateRenderResult, String> {
        let timeline_seconds = request.extra_clips.iter().map(|c| c.end_at_seconds())
            .fold(video_editor::timeline_duration(&request.segments), f64::max);
        let file_name = production_file_name(
            &title,
            "potong-video",
            timeline_seconds,
            created_at,
        );
        let output_path = render_directory.join(&file_name);
        // Dengan caption: garis waktu dirender ke file sementara dulu,
        // lalu caption dibakar ke file final dalam render yang sama.
        let timeline_path = if request.use_caption {
            std::env::temp_dir()
                .join("lemo-potong-video")
                .join(format!("garis-waktu-{created_at}.mp4"))
        } else {
            output_path.clone()
        };
        if let Some(parent) = timeline_path.parent() {
            fs::create_dir_all(parent)
                .map_err(|error| format!("Folder sementara gagal dibuat: {error}"))?;
        }
        let mut emit_timeline = |percent: f64| {
            let mapped = if request.use_caption {
                percent * 0.55
            } else {
                percent
            };
            emit_potong_progress(app, "render", mapped);
        };
        let rendered_seconds = video_editor::render_timeline_mp4_extras(
            &request.segments,
            &request.extra_clips,
            &request.native_audio,
            &timeline_path,
            &mut emit_timeline,
        )?;

        let (duration_seconds, width, height, has_audio) = if request.use_caption {
            let caption_request = captions::CaptionRenderRequest {
                input_path: timeline_path.to_string_lossy().into_owned(),
                output_path: output_path.to_string_lossy().into_owned(),
                words_json: request.words_json.clone(),
                preset_id: request.preset_id.clone(),
                x_percent: request.x_percent,
                y_percent: request.y_percent,
                align: request.align.clone(),
                scale_percent: request.scale_percent,
                use_model: request.use_model,
                use_animation: request.use_animation,
                animation_id: request.animation_id.clone(),
                box_animation_id: request.box_animation_id.clone(),
                words_per_caption: Some(request.words_per_caption),
            };
            let mut emit_caption = |percent: f64| {
                emit_potong_progress(app, "caption", 55.0 + percent * 0.45);
            };
            let result =
                captions::render_caption_video_inner(&caption_request, &mut emit_caption);
            let _ = fs::remove_file(&timeline_path);
            let result = result?;
            (
                result.duration_seconds,
                result.width.min(u16::MAX as u32) as u16,
                result.height.min(u16::MAX as u32) as u16,
                result.has_audio,
            )
        } else {
            (
                rendered_seconds,
                video_editor::OUTPUT_WIDTH as u16,
                video_editor::OUTPUT_HEIGHT as u16,
                true,
            )
        };

        let thumbnail_path = extract_production_thumbnail(&output_path, &render_directory, None);
        let description = request.description.trim().chars().take(2000).collect::<String>();
        let mut hashtags: Vec<String> = Vec::new();
        for word in title.split_whitespace() {
            let slug = slugify_production_name(word).replace('-', "");
            if slug.chars().count() >= 3 && hashtags.len() < 6 {
                let tag = format!("#{slug}");
                if !hashtags.contains(&tag) {
                    hashtags.push(tag);
                }
            }
        }
        let result = AffiliateRenderResult {
            profile_id: "potong-video".to_string(),
            profile_label: if request.use_caption {
                "Potong Video + Caption".to_string()
            } else {
                "Potong Video".to_string()
            },
            variants: Vec::new(),
            output_path: output_path.to_string_lossy().into_owned(),
            output_directory: render_directory.to_string_lossy().into_owned(),
            width,
            height,
            fps: video_editor::OUTPUT_FPS as u16,
            duration_seconds,
            has_audio,
            created_at,
            project_id,
            product_name: title.clone(),
            file_name,
            description,
            hashtags,
            description_source: if request.use_caption {
                "transkrip-potong-video".to_string()
            } else {
                "potong-video".to_string()
            },
            posted: false,
            size_bytes: fs::metadata(&output_path).map(|meta| meta.len()).unwrap_or(0),
            thumbnail_path,
        };
        write_render_manifest(&render_directory, &result)?;
        emit_potong_progress(app, "selesai", 100.0);
        Ok(result)
    })();

    if work.is_err() {
        // Jangan tinggalkan folder hasil setengah jadi di Hasil Produksi.
        let _ = fs::remove_dir_all(&render_directory);
    }
    work
}


// --- Kerja Satu Lembar: render final satu encode ---------------------
//
// State proyek (src/lib/oneSheetProject.ts) dikirim utuh: segmen
// video + suara bawaan + voice over (state edit, bukan file hasil) +
// musik + caption. Backend: WAV voice over hasil bersih/mastering
// dibuat sekali dan di-cache berdasarkan signature, ASS sementara,
// lalu SATU FFmpeg membangun timeline + mix + bakar caption.
// Hasil masuk Hasil Produksi seperti render Edit Video.

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct OneSheetVoiceOver {
    source_path: String,
    #[serde(default)]
    source_name: String,
    /// Segmen file asli yang disimpan (buang hening/manual), urutan persis.
    keep_segments: Vec<audio::KeepSegment>,
    /// Durasi hasil edit menurut frontend (detik, sebelum speed).
    edited_seconds: f64,
    #[serde(default)]
    start_at_seconds: f64,
    #[serde(default = "default_volume_one")]
    volume: f64,
    #[serde(default = "default_volume_one")]
    speed: f64,
    /// Signature state VO dari frontend; kunci cache WAV mastering.
    signature: String,
    #[serde(default = "default_true")]
    hum_removal: bool,
    #[serde(default)]
    noise_reduction: bool,
    #[serde(default)]
    breath_reduction: bool,
    #[serde(default)]
    eq_preset: Option<String>,
    #[serde(default)]
    compressor_preset: Option<String>,
    #[serde(default)]
    mastering: bool,
    #[serde(default = "default_target_lufs_one_sheet")]
    target_lufs: f64,
    #[serde(default = "default_max_true_peak_one_sheet")]
    max_true_peak_dbtp: f64,
}

fn default_volume_one() -> f64 {
    1.0
}
fn default_target_lufs_one_sheet() -> f64 {
    -14.0
}
fn default_max_true_peak_one_sheet() -> f64 {
    -1.0
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct OneSheetRenderRequest {
    title: String,
    segments: Vec<video_editor::EditorSegment>,
    #[serde(default)]
    extra_clips: Vec<video_editor::ExtraClip>,
    #[serde(default)]
    native_audio: video_editor::NativeAudioSettings,
    #[serde(default)]
    voice_over: Option<OneSheetVoiceOver>,
    #[serde(default)]
    use_caption: bool,
    #[serde(default)]
    words_json: String,
    #[serde(default)]
    preset_id: String,
    #[serde(default = "default_true")]
    use_model: bool,
    #[serde(default)]
    use_animation: bool,
    #[serde(default)]
    animation_id: String,
    #[serde(default)]
    box_animation_id: String,
    #[serde(default = "default_caption_x")]
    x_percent: f64,
    #[serde(default = "default_caption_y")]
    y_percent: f64,
    #[serde(default = "default_caption_align")]
    align: String,
    #[serde(default = "default_caption_scale")]
    scale_percent: f64,
    #[serde(default = "default_words_per_caption")]
    words_per_caption: u8,
    #[serde(default)]
    cover: Option<video_editor::CoverSettings>,
    #[serde(default)]
    description: String,
    /// Folder tujuan pilihan pengguna; kosong = folder Hasil Produksi aktif.
    #[serde(default)]
    output_root: String,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct OneSheetTranscriptRequest {
    segments: Vec<video_editor::EditorSegment>,
    #[serde(default)]
    native_audio: video_editor::NativeAudioSettings,
    #[serde(default)]
    voice_over: Option<OneSheetVoiceOver>,
}

/// Hash FNV-1a sederhana untuk nama file cache (bukan keamanan).
fn one_sheet_cache_key(signature: &str) -> String {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for byte in signature.as_bytes() {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    format!("{hash:016x}")
}

/// WAV voice over hasil bersih/mastering, di-cache per signature:
/// signature sama = file lama dipakai, sidecar tidak jalan lagi.
/// Ditulis ke nama sementara lalu di-rename supaya cache tidak pernah
/// berisi file setengah jadi.
fn one_sheet_voice_over_wav(
    app: &AppHandle,
    voice_over: &OneSheetVoiceOver,
) -> Result<PathBuf, String> {
    if voice_over.keep_segments.is_empty() || voice_over.edited_seconds <= 0.05 {
        return Err(
            "Voice over hasil edit kosong. Periksa buang hening/edit manualnya.".to_string(),
        );
    }
    if !Path::new(&voice_over.source_path).is_file() {
        return Err(format!(
            "File voice over tidak ditemukan: {}",
            voice_over.source_path
        ));
    }
    let directory = std::env::temp_dir().join("lemo-satu-lembar");
    fs::create_dir_all(&directory)
        .map_err(|error| format!("Folder cache satu lembar gagal dibuat: {error}"))?;
    let cached = directory.join(format!(
        "vo-{}.wav",
        one_sheet_cache_key(&voice_over.signature)
    ));
    if fs::metadata(&cached).map(|meta| meta.len() > 0).unwrap_or(false) {
        return Ok(cached);
    }
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let temporary = directory.join(format!("vo-sementara-{stamp}.wav"));
    let request = audio::ProcessAudioRequest {
        input_path: voice_over.source_path.clone(),
        output_path: temporary.to_string_lossy().into_owned(),
        keep_segments: Some(voice_over.keep_segments.clone()),
        hum_removal: voice_over.hum_removal,
        noise_reduction: voice_over.noise_reduction,
        breath_reduction: voice_over.breath_reduction,
        eq_preset: voice_over.eq_preset.clone(),
        compressor_preset: voice_over.compressor_preset.clone(),
        mastering: voice_over.mastering,
        target_lufs: voice_over.target_lufs,
        max_true_peak_dbtp: voice_over.max_true_peak_dbtp,
    };
    let result = audio::process_audio_blocking(app, &request);
    if let Err(error) = result {
        let _ = fs::remove_file(&temporary);
        return Err(format!("Bersihkan voice over gagal: {error}"));
    }
    // Rename bisa gagal bila cache keburu dibuat proses lain; pakai
    // yang sudah ada dan buang sementara.
    if fs::rename(&temporary, &cached).is_err() {
        let _ = fs::remove_file(&temporary);
        if !cached.is_file() {
            return Err("WAV voice over hasil bersih gagal disimpan ke cache.".to_string());
        }
    }
    Ok(cached)
}

/// Klip jalur Voice Over yang menunjuk WAV cache hasil edit.
fn one_sheet_voice_over_clip(
    voice_over: &OneSheetVoiceOver,
    wav_path: &Path,
) -> video_editor::ExtraClip {
    video_editor::ExtraClip {
        id: "voiceover-satu-lembar".to_string(),
        kind: "voiceover".to_string(),
        source_path: wav_path.to_string_lossy().into_owned(),
        source_name: if voice_over.source_name.trim().is_empty() {
            "voice-over.wav".to_string()
        } else {
            voice_over.source_name.clone()
        },
        start_at_seconds: voice_over.start_at_seconds.max(0.0),
        start_seconds: 0.0,
        end_seconds: voice_over.edited_seconds,
        speed: voice_over.speed,
        volume: voice_over.volume,
        text: String::new(),
    }
}

/// Audio transkrip satu lembar: voice over hasil edit pada posisinya
/// di garis waktu (WAV cache yang sama dengan render), atau suara
/// bawaan hasil potongan bila tidak ada voice over.
#[tauri::command]
async fn one_sheet_prepare_transcript_audio(
    app: AppHandle,
    request: OneSheetTranscriptRequest,
) -> Result<PotongTranscriptAudio, String> {
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let directory = std::env::temp_dir().join("lemo-satu-lembar");
    let audio_path = directory.join(format!("transkrip-{stamp}.wav"));
    let render_app = app.clone();
    let render_path = audio_path.clone();
    let duration = tauri::async_runtime::spawn_blocking(move || {
        let mut extras: Vec<video_editor::ExtraClip> = Vec::new();
        if let Some(voice_over) = &request.voice_over {
            emit_potong_progress(&render_app, "audio", 5.0);
            let wav = one_sheet_voice_over_wav(&render_app, voice_over)?;
            extras.push(one_sheet_voice_over_clip(voice_over, &wav));
        }
        // Voice over dulu, video belum ada: transkrip dari WAV VO hasil
        // edit saja (dengan jeda awal sesuai posisinya), tanpa memaksa
        // timeline video terisi.
        if request.segments.is_empty() {
            if let Some(voice_over) = &request.voice_over {
                let wav = one_sheet_voice_over_wav(&render_app, voice_over)?;
                if let Some(parent) = render_path.parent() {
                    fs::create_dir_all(parent).map_err(|error| {
                        format!("Folder audio sementara gagal dibuat: {error}")
                    })?;
                }
                let delay_ms = (voice_over.start_at_seconds.max(0.0) * 1000.0).round() as i64;
                let total = voice_over.start_at_seconds.max(0.0) + voice_over.edited_seconds;
                let status = Command::new("ffmpeg")
                    .args(["-y", "-i"])
                    .arg(&wav)
                    .args([
                        "-af",
                        &format!("adelay={delay_ms}:all=1,apad,atrim=0:{total:.3}"),
                        "-ar",
                        "16000",
                        "-ac",
                        "1",
                    ])
                    .arg(&render_path)
                    .stdout(Stdio::null())
                    .stderr(Stdio::null())
                    .status()
                    .map_err(|error| format!("FFmpeg gagal jalan: {error}"))?;
                if !status.success() {
                    return Err("Siapkan audio transkrip dari voice over gagal.".to_string());
                }
                return Ok(total);
            }
            return Err("Muat voice over atau video dulu sebelum transkrip.".to_string());
        }
        let mut emit = |percent: f64| {
            emit_potong_progress(&render_app, "audio", 20.0 + percent * 0.8)
        };
        video_editor::render_timeline_audio(
            &request.segments,
            &extras,
            &request.native_audio,
            &render_path,
            &mut emit,
        )
    })
    .await
    .map_err(|error| format!("Siapkan audio transkrip berhenti tidak wajar: {error}"))??;
    allow_preview_file(&app, &audio_path);
    Ok(PotongTranscriptAudio {
        audio_path: audio_path.to_string_lossy().into_owned(),
        duration_seconds: duration,
    })
}

/// Render final satu lembar: satu klik, video di-encode sekali,
/// langsung masuk Hasil Produksi.
#[tauri::command]
async fn one_sheet_render(
    app: AppHandle,
    request: OneSheetRenderRequest,
) -> Result<AffiliateRenderResult, String> {
    let app_data = production_app_data(&app)?;
    if request.use_caption {
        let words: serde_json::Value = serde_json::from_str(&request.words_json)
            .map_err(|_| "Data kata caption tidak valid. Transkrip ulang dulu.".to_string())?;
        if words.as_array().map(|list| list.is_empty()).unwrap_or(true) {
            return Err(
                "Caption belum ada isinya. Jalankan Transkrip otomatis dulu, \
                 atau matikan caption."
                    .to_string(),
            );
        }
    }
    let render_app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        one_sheet_render_inner(&render_app, &app_data, &request)
    })
    .await
    .map_err(|error| format!("Render satu lembar berhenti tidak wajar: {error}"))?
}

fn one_sheet_render_inner(
    app: &AppHandle,
    app_data: &Path,
    request: &OneSheetRenderRequest,
) -> Result<AffiliateRenderResult, String> {
    video_editor::validate_segments(&request.segments)?;
    let title = {
        let trimmed = request.title.trim();
        if trimmed.is_empty() {
            "Kerja Satu Lembar".to_string()
        } else {
            trimmed.chars().take(120).collect::<String>()
        }
    };
    let created_at: u64 = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|error| format!("Waktu render tidak terbaca: {error}"))?
        .as_millis()
        .try_into()
        .map_err(|_| "Waktu render di luar jangkauan.".to_string())?;
    let project_id = -((created_at / 1000) as i64).max(1);
    let root = if request.output_root.trim().is_empty() {
        resolved_production_root(app_data)
    } else {
        let chosen = PathBuf::from(request.output_root.trim());
        if !chosen.is_absolute() {
            return Err(
                "Pilih folder hasil dengan alamat lengkap, contoh F:\\Production_ID."
                    .to_string(),
            );
        }
        chosen
    };
    let render_directory = root
        .join(project_id.to_string())
        .join(format!("render-{created_at}-satu-lembar"));
    fs::create_dir_all(&render_directory).map_err(|error| {
        format!(
            "Folder hasil produksi {} tidak bisa dibuat: {error}",
            render_directory.display()
        )
    })?;

    let work = (|| -> Result<AffiliateRenderResult, String> {
        // 1) Voice over: WAV bersih/mastering dari cache signature.
        let mut extras = request.extra_clips.clone();
        if let Some(voice_over) = &request.voice_over {
            emit_potong_progress(app, "audio", 5.0);
            let wav = one_sheet_voice_over_wav(app, voice_over)?;
            extras.push(one_sheet_voice_over_clip(voice_over, &wav));
        }
        // 2) ASS caption sementara (path relatif di folder kerjanya).
        let caption_dir = if request.use_caption {
            Some(captions::prepare_caption_ass_dir(
                &request.words_json,
                &request.preset_id,
                video_editor::OUTPUT_WIDTH,
                video_editor::OUTPUT_HEIGHT,
                request.x_percent,
                request.y_percent,
                &request.align,
                request.scale_percent,
                request.use_model,
                request.use_animation,
                &request.animation_id,
                &request.box_animation_id,
                Some(request.words_per_caption),
            )?)
        } else {
            None
        };
        let timeline_seconds = extras
            .iter()
            .map(|c| c.end_at_seconds())
            .fold(video_editor::timeline_duration(&request.segments), f64::max);
        let file_name =
            production_file_name(&title, "satu-lembar", timeline_seconds, created_at);
        let output_path = render_directory.join(&file_name);
        // 3) Satu FFmpeg: timeline + mix + caption, satu encode video.
        let mut emit_render = |percent: f64| {
            emit_potong_progress(app, "render", 10.0 + percent * 0.9);
        };
        let duration_seconds = video_editor::render_timeline_mp4_captioned(
            &request.segments,
            &extras,
            &request.native_audio,
            &output_path,
            caption_dir.as_ref().map(|dir| dir.path()),
            request.cover.as_ref(),
            &mut emit_render,
        )?;

        let thumbnail_path =
            extract_production_thumbnail(&output_path, &render_directory, None);
        let description = request.description.trim().chars().take(2000).collect::<String>();
        let mut hashtags: Vec<String> = Vec::new();
        for word in title.split_whitespace() {
            let slug = slugify_production_name(word).replace('-', "");
            if slug.chars().count() >= 3 && hashtags.len() < 6 {
                let tag = format!("#{slug}");
                if !hashtags.contains(&tag) {
                    hashtags.push(tag);
                }
            }
        }
        let result = AffiliateRenderResult {
            profile_id: "satu-lembar".to_string(),
            profile_label: if request.use_caption {
                "Kerja Satu Lembar + Caption".to_string()
            } else {
                "Kerja Satu Lembar".to_string()
            },
            variants: Vec::new(),
            output_path: output_path.to_string_lossy().into_owned(),
            output_directory: render_directory.to_string_lossy().into_owned(),
            width: video_editor::OUTPUT_WIDTH as u16,
            height: video_editor::OUTPUT_HEIGHT as u16,
            fps: video_editor::OUTPUT_FPS as u16,
            duration_seconds,
            has_audio: true,
            created_at,
            project_id,
            product_name: title.clone(),
            file_name,
            description,
            hashtags,
            description_source: if request.use_caption {
                "transkrip-satu-lembar".to_string()
            } else {
                "satu-lembar".to_string()
            },
            posted: false,
            size_bytes: fs::metadata(&output_path).map(|meta| meta.len()).unwrap_or(0),
            thumbnail_path,
        };
        write_render_manifest(&render_directory, &result)?;
        emit_potong_progress(app, "selesai", 100.0);
        Ok(result)
    })();

    if work.is_err() {
        let _ = fs::remove_dir_all(&render_directory);
    }
    work
}

fn resolve_generation_reference_image(
    connection: &Connection,
    storage_root: &Path,
    project_id: i64,
    image_id: &str,
) -> Result<PathBuf, String> {
    let workflow = get_affiliate_workflow_in(connection, project_id)?.ok_or_else(|| {
        "The reference image is not part of a saved affiliate workflow.".to_string()
    })?;
    let photo = workflow
        .photos
        .iter()
        .find(|photo| photo.id == image_id)
        .ok_or_else(|| "The selected reference image is not part of this project.".to_string())?;
    let extension = photo_extension(&photo.content_type)
        .ok_or_else(|| "The selected reference image type is unsupported.".to_string())?;
    let expected_relative = Path::new("product-images")
        .join(project_id.to_string())
        .join(format!("{image_id}.{extension}"));
    let stored_relative: String = connection
        .query_row(
            "SELECT relative_path FROM affiliate_photos WHERE project_id = ?1 AND id = ?2",
            params![project_id, image_id],
            |row| row.get(0),
        )
        .map_err(|error| format!("Could not find the saved reference image: {error}"))?;
    if Path::new(&stored_relative) != expected_relative {
        return Err("The saved reference image path is invalid.".to_string());
    }
    let path = expected_photo_path(storage_root, project_id, photo)?;
    let metadata = fs::symlink_metadata(&path)
        .map_err(|error| format!("Could not inspect the saved reference image: {error}"))?;
    if !metadata.file_type().is_file() {
        return Err("The saved reference image is not a regular file.".to_string());
    }
    Ok(path)
}

fn validate_generation_scene_reference(
    connection: &Connection,
    project_id: i64,
    scene_id: &str,
) -> Result<(), String> {
    let workflow = get_affiliate_workflow_in(connection, project_id)?.ok_or_else(|| {
        "The selected scene is not part of a saved affiliate workflow.".to_string()
    })?;
    if !workflow.scenes.iter().any(|scene| scene.id == scene_id) {
        return Err("The selected scene is not part of this project.".to_string());
    }
    Ok(())
}

#[tauri::command]
fn list_video_generation_providers(
    providers: State<'_, VideoProviderRegistry>,
) -> Result<Vec<video_generation::VideoProviderDescriptor>, String> {
    providers.list()
}

#[tauri::command]
fn list_compatible_video_generation_providers(
    providers: State<'_, VideoProviderRegistry>,
    requirements: GenerationRequirements,
) -> Result<Vec<video_generation::VideoProviderDescriptor>, String> {
    providers.compatible_providers(&requirements)
}

#[tauri::command]
fn create_video_generation_job(
    app: AppHandle,
    store: State<'_, ProjectStore>,
    request: GenerationJobRequest,
) -> Result<GenerationJob, String> {
    video_generation::validate_request(&request)?;
    let storage_root = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("Could not locate local project storage: {error}"))?;
    let connection = store
        .0
        .lock()
        .map_err(|error| format!("Project storage is unavailable: {error}"))?;
    if let Some(scene_id) = request.scene_id.as_deref() {
        validate_generation_scene_reference(&connection, request.project_id, scene_id)?;
    }
    if let Some(image_id) = request.reference_image_id.as_deref() {
        resolve_generation_reference_image(
            &connection,
            &storage_root,
            request.project_id,
            image_id,
        )?;
    }
    video_generation::create_generation_job(&connection, &request)
}

#[tauri::command]
fn list_video_generation_jobs(
    store: State<'_, ProjectStore>,
    project_id: i64,
) -> Result<Vec<GenerationJob>, String> {
    if project_id <= 0 {
        return Err("A valid project is required to list video generation jobs.".to_string());
    }
    let connection = store
        .0
        .lock()
        .map_err(|error| format!("Project storage is unavailable: {error}"))?;
    video_generation::list_generation_jobs(&connection, project_id)
}

#[tauri::command]
fn queue_video_generation_job(
    app: AppHandle,
    store: State<'_, ProjectStore>,
    providers: State<'_, VideoProviderRegistry>,
    job_id: i64,
    user_approved_cost: bool,
) -> Result<GenerationJob, String> {
    let storage_root = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("Could not locate local project storage: {error}"))?;
    let connection = store
        .0
        .lock()
        .map_err(|error| format!("Project storage is unavailable: {error}"))?;
    let job = video_generation::get_generation_job(&connection, job_id)?
        .ok_or_else(|| "Video generation job not found.".to_string())?;
    let reference_image = job
        .request
        .reference_image_id
        .as_deref()
        .map(|image_id| {
            resolve_generation_reference_image(
                &connection,
                &storage_root,
                job.request.project_id,
                image_id,
            )
        })
        .transpose()?;
    let queued = video_generation::queue_generation_job(
        &connection,
        &providers,
        job_id,
        user_approved_cost,
    )?;
    drop(connection);

    let database_path = storage_root.join("lemo-studio.db");
    let worker_storage_root = storage_root.clone();
    let worker_providers = providers.inner().clone();
    let worker_reference_image = reference_image.clone();
    let spawn_result = thread::Builder::new()
        .name(format!("video-generation-{job_id}"))
        .spawn(move || {
            let result = (|| {
                let connection = Connection::open(&database_path)
                    .map_err(|error| format!("Could not open project storage: {error}"))?;
                initialize_schema(&connection)
                    .map_err(|error| format!("Could not initialize project storage: {error}"))?;
                video_generation::process_queued_generation_job(
                    &connection,
                    &worker_providers,
                    job_id,
                    &worker_storage_root,
                    worker_reference_image.as_deref(),
                    OrchestratorConfig::default(),
                )
            })();
            if let Err(error) = result {
                eprintln!("[video-generation] job {job_id} failed: {error}");
            }
        });
    if let Err(error) = spawn_result {
        let message = format!("Could not start the video generation worker: {error}");
        let connection = store
            .0
            .lock()
            .map_err(|lock_error| format!("Project storage is unavailable: {lock_error}"))?;
        video_generation::fail_generation_job(
            &connection,
            job_id,
            "worker_start_failed",
            &message,
        )?;
        return Err(message);
    }
    Ok(queued)
}

#[tauri::command]
fn retry_video_generation_job(
    store: State<'_, ProjectStore>,
    job_id: i64,
) -> Result<GenerationJob, String> {
    let connection = store
        .0
        .lock()
        .map_err(|error| format!("Project storage is unavailable: {error}"))?;
    video_generation::retry_generation_job(&connection, job_id)
}

#[tauri::command]
async fn cancel_video_generation_job(
    app: AppHandle,
    providers: State<'_, VideoProviderRegistry>,
    job_id: i64,
) -> Result<GenerationJob, String> {
    let storage_root = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("Could not locate local project storage: {error}"))?;
    let database_path = storage_root.join("lemo-studio.db");
    let registry = providers.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let connection = Connection::open(&database_path)
            .map_err(|error| format!("Could not open project storage: {error}"))?;
        initialize_schema(&connection)
            .map_err(|error| format!("Could not initialize project storage: {error}"))?;
        video_generation::cancel_generation_job(&connection, &registry, job_id)
    })
    .await
    .map_err(|error| format!("The cancellation worker stopped unexpectedly: {error}"))?
}

fn open_database(path: &Path) -> Result<Connection, Box<dyn std::error::Error>> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let connection = Connection::open(path)?;
    initialize_schema(&connection)?;
    Ok(connection)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let database_path = app.path().app_data_dir()?.join("lemo-studio.db");
            let connection = open_database(&database_path)?;
            app.manage(ProjectStore(Mutex::new(connection)));
            app.manage(RenderManager::default());
            let providers = VideoProviderRegistry::default();
            providers.register(Arc::new(gemini_omni::GeminiOmniProvider::unconfigured()))?;
            providers.register(Arc::new(huggingface_wan22::HuggingFaceWan22Provider::new()))?;
            app.manage(providers.clone());
            let recovery_database_path = database_path.clone();
            let recovery_storage_root = app.path().app_data_dir()?;
            let recovery_providers = providers;
            thread::Builder::new()
                .name("video-generation-recovery".to_string())
                .spawn(move || {
                    let result = (|| {
                        let connection = Connection::open(&recovery_database_path)
                            .map_err(|error| error.to_string())?;
                        initialize_schema(&connection).map_err(|error| error.to_string())?;
                        video_generation::recover_interrupted_generation_jobs(
                            &connection,
                            &recovery_providers,
                            &recovery_storage_root,
                            OrchestratorConfig::default(),
                        )
                    })();
                    if let Err(error) = result {
                        eprintln!("[video-generation-recovery] {error}");
                    }
                })?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            create_project,
            list_projects,
            delete_project,
            generate_local_production_specification,
            resequence_production_specification,
            validate_production_specification,
            save_production_specification,
            read_production_specification_image,
            get_production_specification,
            create_creative_treatment,
            get_creative_treatment,
            save_creative_treatment,
            approve_creative_treatment,
            get_latest_production_render,
            get_affiliate_workflow,
            save_affiliate_workflow,
            read_affiliate_photo,
            transcribe_affiliate_voice_over,
            remove_photo_background,
            render_affiliate_video,
            get_latest_affiliate_render,
            open_affiliate_render_folder,
            get_production_library,
            set_production_output_folder,
            update_production_item,
            cleanup_production_render,
            delete_production_video,
            open_production_folder,
            get_motion_graphics_demo_scene,
            render_motion_graphics_video,
            render_production_specification_video,
            analyze_smart_composition,
            build_smart_timeline,
            list_video_generation_providers,
            list_compatible_video_generation_providers,
            create_video_generation_job,
            list_video_generation_jobs,
            queue_video_generation_job,
            retry_video_generation_job,
            cancel_video_generation_job,
            captions::list_caption_presets,
            captions::render_caption_ass,
            captions::list_text_animation_presets,
            captions::render_text_animation_ass,
            captions::probe_caption_video,
            captions::render_caption_ass_placed,
            captions::render_caption_video,
            captions::open_caption_output_folder,
            transitions::join_clips,
            potong_probe_video,
            potong_clip_assets,
            potong_prepare_transcript_audio,
            potong_save_voice_recording,
            potong_render_video,
            one_sheet_prepare_transcript_audio,
            one_sheet_render,
            product_animation::render_product_animation,
            downloader::downloader_probe,
            downloader::download_file,
            downloader::scan_download_link,
            downloader::download_selected_files,
            downloader::extract_remote_audio,
            downloader::check_ytdlp_update,
            downloader::update_ytdlp,
            converter::convert_media,
            audio::list_audio_presets,
            audio::analyze_audio,
            audio::process_audio,
            clipper::clipper_probe,
            clipper::whisper_validate_model_dir,
            clipper::whisper_download_model,
            clipper::run_clipper,
            clipper::clipper_transcribe,
            clipper::clipper_analyze,
            clipper::clipper_extract_audio,
            clipper::campaign_write_text_file,
            clipper::campaign_list_videos,
            clipper::campaign_probe_media,
            clipper::campaign_cut_pieces,
            clipper::campaign_preview_proxy,
            clipper::campaign_render_one,
            skills::list_skills,
            skills::read_skill,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Lemo Studio");
}

#[cfg(test)]
mod tests {
    use super::{
        AffiliateAudioAsset, AffiliateAudioSettings, AffiliateAudioUpload, AffiliateTextSync,
        AffiliateWorkflow,
        AudioRenderTrack, BASE64, MAX_PRODUCTION_IMAGE_BYTES, PreparedAudio, ProductBrief,
        ProductPhoto, ProductPhotoUpload, ProductionSpecificationRenderRecord, StoryboardScene,
        audio_has_expected_format, create_project_in, expected_audio_path, expected_photo_path,
        ffprobe_json, finalize_render_mp4, get_affiliate_workflow_in, initialize_schema,
        latest_production_render_for_project, list_projects_in, parse_frame_rate,
        parse_renderer_progress, prepare_render_job, probe_audio_duration,
        production_specification_image_path, read_affiliate_photo_in,
        read_production_specification_image_in, registered_audio_path_in,
        save_affiliate_workflow_in, save_production_render_record, synced_scene_timings,
        TextSyncScene, TextSyncWord, validate_workflow,
        save_production_specification_image_in,
    };
    use crate::production_specification;
    use base64::Engine;
    use rusqlite::Connection;
    use std::fs;
    use std::path::{Path, PathBuf};
    use std::process::Command;
    use std::sync::atomic::{AtomicU64, Ordering};

    static NEXT_TEST_DIRECTORY: AtomicU64 = AtomicU64::new(0);

    fn test_database() -> Connection {
        let connection = Connection::open_in_memory().expect("open in-memory database");
        initialize_schema(&connection).expect("initialize project schema");
        connection
    }

    fn test_directory() -> std::path::PathBuf {
        std::env::temp_dir().join(format!(
            "lemo-studio-affiliate-test-{}-{}",
            std::process::id(),
            NEXT_TEST_DIRECTORY.fetch_add(1, Ordering::Relaxed)
        ))
    }


    #[test]
    fn delete_project_removes_project_children_and_asset_dirs_only() {
        let connection = test_database();
        let doomed = create_project_in(&connection, "Proyek Hapus", "affiliate", "")
            .expect("create doomed project");
        let keeper = create_project_in(&connection, "Proyek Aman", "affiliate", "")
            .expect("create keeper project");
        // Data anak di semua tabel ber-cascade untuk kedua proyek.
        for project in [&doomed, &keeper] {
            connection
                .execute(
                    "INSERT INTO affiliate_workflows (project_id, data_json, status)
                     VALUES (?1, '{}', 'product')",
                    [project.id],
                )
                .expect("insert workflow");
            connection
                .execute(
                    "INSERT INTO affiliate_photos
                     (id, project_id, file_name, content_type, relative_path)
                     VALUES ('foto1', ?1, 'foto.jpg', 'image/jpeg', 'x')",
                    [project.id],
                )
                .expect("insert photo row");
            connection
                .execute(
                    "INSERT INTO production_specifications
                     (project_id, schema_version, data_json) VALUES (?1, 1, '{}')",
                    [project.id],
                )
                .expect("insert specification");
        }
        // Folder aset milik kedua proyek.
        let asset_root = test_directory();
        for project in [&doomed, &keeper] {
            for dir_name in super::PROJECT_ASSET_DIRS {
                let directory = asset_root.join(dir_name).join(project.id.to_string());
                fs::create_dir_all(&directory).expect("create asset dir");
                fs::write(directory.join("berkas.txt"), b"aset").expect("write asset");
            }
        }

        let deleted = delete_project_in(&connection, Some(&asset_root), doomed.id)
            .expect("delete project");
        assert_eq!(deleted.id, doomed.id);
        assert_eq!(deleted.name, "Proyek Hapus");
        assert_eq!(deleted.removed_asset_dirs, super::PROJECT_ASSET_DIRS.len());
        assert!(deleted.asset_cleanup_warning.is_none());

        // Proyek terhapus + anaknya hilang; proyek lain utuh semua.
        let remaining = list_projects_in(&connection).expect("list projects");
        assert_eq!(remaining.len(), 1);
        assert_eq!(remaining[0].id, keeper.id);
        for table in [
            "affiliate_workflows",
            "affiliate_photos",
            "production_specifications",
        ] {
            let doomed_rows: i64 = connection
                .query_row(
                    &format!("SELECT COUNT(*) FROM {table} WHERE project_id = ?1"),
                    [doomed.id],
                    |row| row.get(0),
                )
                .expect("count doomed rows");
            let keeper_rows: i64 = connection
                .query_row(
                    &format!("SELECT COUNT(*) FROM {table} WHERE project_id = ?1"),
                    [keeper.id],
                    |row| row.get(0),
                )
                .expect("count keeper rows");
            assert_eq!(doomed_rows, 0, "{table} proyek terhapus harus kosong");
            assert_eq!(keeper_rows, 1, "{table} proyek lain harus utuh");
        }
        for dir_name in super::PROJECT_ASSET_DIRS {
            assert!(
                !asset_root.join(dir_name).join(doomed.id.to_string()).exists(),
                "folder {dir_name} proyek terhapus harus hilang"
            );
            assert!(
                asset_root
                    .join(dir_name)
                    .join(keeper.id.to_string())
                    .join("berkas.txt")
                    .exists(),
                "folder {dir_name} proyek lain harus utuh"
            );
        }

        // Hapus ulang / id tidak valid ditolak dengan pesan jelas.
        assert!(delete_project_in(&connection, Some(&asset_root), doomed.id).is_err());
        assert!(delete_project_in(&connection, Some(&asset_root), 0).is_err());
        let _ = fs::remove_dir_all(&asset_root);
    }

    #[test]
    fn restores_only_render_records_owned_by_the_requested_project() {
        let app_data = test_directory();
        let render_root = app_data.join("motion-graphics-renders");
        let mut records = Vec::new();
        for project_id in [1, 2] {
            let directory = render_root.join(format!("render-{project_id}"));
            fs::create_dir_all(&directory).expect("create project render folder");
            let output_path = directory.join("video.mp4");
            fs::write(&output_path, b"fixture MP4").expect("write fixture render");
            records.push(ProductionSpecificationRenderRecord {
                project_id,
                specification_updated_at_unix_ms: 100 + project_id as u64,
                result: crate::motion_graphics::MotionGraphicsRenderResult {
                    output_path: output_path.to_string_lossy().into_owned(),
                    output_directory: directory.to_string_lossy().into_owned(),
                    width: 720,
                    height: 1280,
                    fps: 24,
                    duration_seconds: 15.0,
                    codec: "h264".to_string(),
                    created_at: 1000 + project_id as u64,
                },
            });
        }
        for record in &records {
            save_production_render_record(&render_root, record)
                .expect("save project-scoped render record");
        }

        for project_id in [1, 2] {
            let restored = latest_production_render_for_project(&app_data, project_id, &[])
                .expect("restore project render")
                .expect("project render exists");
            assert_eq!(restored.project_id, project_id);
            assert_eq!(
                restored.result.output_path,
                records[(project_id - 1) as usize].result.output_path
            );
        }
        assert!(
            latest_production_render_for_project(&app_data, 3, &[])
                .expect("query project without render")
                .is_none()
        );
        fs::remove_dir_all(app_data).expect("remove render fixture");
    }

    fn test_ffmpeg_path(directory: &Path) -> Option<std::ffi::OsString> {
        let current_path = std::env::var_os("PATH").unwrap_or_default();
        let mut paths = vec![directory.to_path_buf()];
        paths.extend(std::env::split_paths(&current_path));
        std::env::join_paths(paths).ok()
    }

    fn generate_test_tone(
        directory: &Path,
        file_name: &str,
        frequency: u16,
        duration: u16,
        path: &std::ffi::OsStr,
    ) -> PathBuf {
        let output_path = directory.join(file_name);
        let output = Command::new("ffmpeg")
            .args([
                "-hide_banner",
                "-loglevel",
                "error",
                "-y",
                "-f",
                "lavfi",
                "-i",
                &format!("sine=frequency={frequency}:duration={duration}"),
                "-c:a",
                "pcm_s16le",
            ])
            .arg(&output_path)
            .env("PATH", path)
            .output()
            .expect("start FFmpeg to create test tone");
        assert!(
            output.status.success(),
            "FFmpeg could not create test tone: {}",
            String::from_utf8_lossy(&output.stderr)
        );
        output_path
    }

    fn test_audio_track(
        path: PathBuf,
        source_duration_seconds: f64,
        volume: u8,
        start_offset_ms: u32,
        fade_in_seconds: u16,
        fade_out_seconds: u16,
    ) -> AudioRenderTrack {
        AudioRenderTrack {
            path,
            volume,
            start_offset_ms,
            fade_in_seconds,
            fade_out_seconds,
            source_duration_seconds,
        }
    }

    fn assert_test_render(output_path: &Path, expected_audio: bool, path: &std::ffi::OsStr) {
        let media = ffprobe_json(output_path, Some(path)).expect("probe finalized test render");
        let streams = media["streams"].as_array().expect("streams array");
        let video = streams
            .iter()
            .find(|stream| stream["codec_type"].as_str() == Some("video"))
            .expect("video stream");
        assert_eq!(video["codec_name"].as_str(), Some("h264"));
        assert_eq!(video["width"].as_u64(), Some(1080));
        assert_eq!(video["height"].as_u64(), Some(1920));
        assert_eq!(
            video["avg_frame_rate"].as_str().and_then(parse_frame_rate),
            Some(24.0)
        );
        let duration = media["format"]["duration"]
            .as_str()
            .expect("format duration")
            .parse::<f64>()
            .expect("numeric format duration");
        assert!((duration - 15.0).abs() <= 0.25);
        let audio_streams: Vec<_> = streams
            .iter()
            .filter(|stream| stream["codec_type"].as_str() == Some("audio"))
            .collect();
        assert_eq!(audio_streams.len(), if expected_audio { 1 } else { 0 });
        if expected_audio {
            assert_eq!(audio_streams[0]["codec_name"].as_str(), Some("aac"));
        }
        let decoded = Command::new("ffmpeg")
            .args(["-hide_banner", "-loglevel", "error", "-i"])
            .arg(output_path)
            .args(["-f", "null", "-"])
            .env("PATH", path)
            .output()
            .expect("start FFmpeg to decode test render");
        assert!(
            decoded.status.success(),
            "FFmpeg could not decode test render: {}",
            String::from_utf8_lossy(&decoded.stderr)
        );
    }

    fn test_workflow() -> AffiliateWorkflow {
        AffiliateWorkflow {
            segment_selection: "shopee".to_string(),
            social_platform: "tiktok".to_string(),
            shopee_profile_choice: "bawaan".to_string(),
            custom_shopee_profile: None,
            product: ProductBrief {
                product_name: "Ceramic cup".to_string(),
                category: "Homeware".to_string(),
                description: "A hand-finished ceramic cup.".to_string(),
                price: String::new(),
                features: "Hand-finished".to_string(),
                target_audience: String::new(),
                call_to_action: "See the full details".to_string(),
                duration: 30,
                aspect_ratio: "9:16".to_string(),
            },
            photos: vec![ProductPhoto {
                id: "image-1".to_string(),
                file_name: "cup.jpg".to_string(),
                content_type: "image/jpeg".to_string(),
            }],
            script: None,
            scenes: Vec::new(),
            audio: AffiliateAudioSettings::default(),
            text_sync: None,
            status: "product".to_string(),
            motion_mode: "classic".to_string(),
            custom_motion_mode: None,
            photo_scale: 75,
        }
    }

    #[test]
    fn creates_and_lists_projects_in_newest_first_order() {
        let connection = test_database();
        let first = create_project_in(
            &connection,
            "First story",
            "documentary",
            "A quiet portrait.",
        )
        .expect("create first project");
        let second = create_project_in(&connection, "Second story", "affiliate", "")
            .expect("create second project");

        assert_eq!(first.production_type, "documentary");
        assert_eq!(second.name, "Second story");
        let projects = list_projects_in(&connection).expect("list projects");
        assert_eq!(projects.len(), 2);
        assert_eq!(projects[0].id, second.id);
        assert_eq!(projects[1].id, first.id);
    }

    #[test]
    fn rejects_blank_names_and_unsupported_types() {
        let connection = test_database();

        assert!(create_project_in(&connection, "  ", "general", "").is_err());
        assert!(create_project_in(&connection, "Story", "unknown", "").is_err());
        assert!(
            list_projects_in(&connection)
                .expect("list projects")
                .is_empty()
        );
    }

    #[test]
    fn migrates_existing_projects_without_losing_metadata() {
        let connection = Connection::open_in_memory().expect("open legacy database");
        connection
            .execute_batch(
                "CREATE TABLE projects (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    name TEXT NOT NULL,
                    production_type TEXT NOT NULL,
                    description TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL DEFAULT '2026-01-01 00:00:00'
                );
                INSERT INTO projects (name, production_type, description)
                VALUES ('Existing project', 'general', 'Keep this project');",
            )
            .expect("create legacy projects table");

        initialize_schema(&connection).expect("apply workflow migration");
        initialize_schema(&connection).expect("apply migration again safely");

        let projects = list_projects_in(&connection).expect("read preserved projects");
        assert_eq!(projects.len(), 1);
        assert_eq!(projects[0].name, "Existing project");
        let version: i64 = connection
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .expect("read schema version");
        assert_eq!(version, 7);
        let audio_table_exists: bool = connection
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'affiliate_audio_assets')",
                [],
                |row| row.get(0),
            )
            .expect("check audio migration");
        assert!(audio_table_exists);
        let generation_table_exists: bool = connection
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'video_generation_jobs')",
                [],
                |row| row.get(0),
            )
            .expect("check video generation migration");
        assert!(generation_table_exists);
        let specification_table_exists: bool = connection
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'production_specifications')",
                [],
                |row| row.get(0),
            )
            .expect("check production specification migration");
        assert!(specification_table_exists);
        let treatment_table_exists: bool = connection
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'creative_treatments')",
                [],
                |row| row.get(0),
            )
            .expect("check Creative Treatment migration");
        assert!(treatment_table_exists);
    }

    #[test]
    fn upgrades_v5_database_preserving_project_and_generation_job() {
        let connection = Connection::open_in_memory().expect("open version-five database");
        connection
            .execute_batch(
                // The v5 tables include cost columns; v6 adds specifications and v7 treatments.
                "CREATE TABLE projects (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    name TEXT NOT NULL,
                    production_type TEXT NOT NULL,
                    description TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL DEFAULT '2026-01-01 00:00:00'
                );
                INSERT INTO projects (id, name, production_type, description)
                VALUES (1, 'Existing v5 project', 'general', 'Preserve this project');
                CREATE TABLE video_generation_jobs (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
                    scene_id TEXT,
                    request_json TEXT NOT NULL,
                    provider_id TEXT NOT NULL,
                    model_id TEXT NOT NULL,
                    status TEXT NOT NULL,
                    progress INTEGER,
                    provider_job_id TEXT,
                    result_relative_path TEXT,
                    result_metadata_json TEXT,
                    error_code TEXT,
                    error_message TEXT,
                    retry_of_job_id INTEGER,
                    estimated_cost_usd REAL,
                    cost_currency TEXT,
                    cost_approved INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL DEFAULT '2026-01-01 00:00:00',
                    updated_at TEXT NOT NULL DEFAULT '2026-01-01 00:00:00',
                    finished_at TEXT,
                    UNIQUE (provider_id, provider_job_id)
                );
                INSERT INTO video_generation_jobs
                    (id, project_id, request_json, provider_id, model_id, status,
                     estimated_cost_usd, cost_currency, cost_approved)
                VALUES (7, 1, '{\"prompt\":\"existing\"}', 'fixture', 'fixture-model',
                        'failed', 1.25, 'USD', 1);
                PRAGMA user_version = 5;",
            )
            .expect("create version-five schema and existing rows");

        let table_exists_before: bool = connection
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'table'
                 AND name = 'production_specifications')",
                [],
                |row| row.get(0),
            )
            .expect("check v5 specification table");
        assert!(!table_exists_before);

        initialize_schema(&connection).expect("upgrade version-five schema");

        let version: i64 = connection
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .expect("read upgraded schema version");
        assert_eq!(version, 7);
        let table_exists_after: bool = connection
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'table'
                 AND name = 'production_specifications')",
                [],
                |row| row.get(0),
            )
            .expect("check v6 specification table");
        assert!(table_exists_after);
        let treatment_table_exists: bool = connection
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'table'
                 AND name = 'creative_treatments')",
                [],
                |row| row.get(0),
            )
            .expect("check v7 treatment table");
        assert!(treatment_table_exists);

        let project: (String, String) = connection
            .query_row(
                "SELECT name, description FROM projects WHERE id = 1",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .expect("read preserved project");
        assert_eq!(
            project,
            (
                "Existing v5 project".to_string(),
                "Preserve this project".to_string()
            )
        );

        let job: (
            i64,
            String,
            String,
            String,
            String,
            Option<f64>,
            Option<String>,
            i64,
        ) = connection
            .query_row(
                "SELECT project_id, request_json, provider_id, model_id, status,
                            estimated_cost_usd, cost_currency, cost_approved
                     FROM video_generation_jobs WHERE id = 7",
                [],
                |row| {
                    Ok((
                        row.get(0)?,
                        row.get(1)?,
                        row.get(2)?,
                        row.get(3)?,
                        row.get(4)?,
                        row.get(5)?,
                        row.get(6)?,
                        row.get(7)?,
                    ))
                },
            )
            .expect("read preserved generation job");
        assert_eq!(
            job,
            (
                1,
                "{\"prompt\":\"existing\"}".to_string(),
                "fixture".to_string(),
                "fixture-model".to_string(),
                "failed".to_string(),
                Some(1.25),
                Some("USD".to_string()),
                1
            )
        );
    }

    #[test]
    fn upgrades_v4_generation_jobs_with_cost_approval_columns() {
        let connection = Connection::open_in_memory().expect("open version-four database");
        connection
            .execute_batch(
                "CREATE TABLE projects (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    name TEXT NOT NULL,
                    production_type TEXT NOT NULL,
                    description TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL DEFAULT '2026-01-01 00:00:00'
                );
                INSERT INTO projects (name, production_type)
                VALUES ('Existing generation project', 'general');
                CREATE TABLE video_generation_jobs (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    project_id INTEGER NOT NULL,
                    scene_id TEXT,
                    request_json TEXT NOT NULL,
                    provider_id TEXT NOT NULL,
                    model_id TEXT NOT NULL,
                    status TEXT NOT NULL,
                    progress INTEGER,
                    provider_job_id TEXT,
                    result_relative_path TEXT,
                    result_metadata_json TEXT,
                    error_code TEXT,
                    error_message TEXT,
                    retry_of_job_id INTEGER,
                    created_at TEXT NOT NULL DEFAULT '2026-01-01 00:00:00',
                    updated_at TEXT NOT NULL DEFAULT '2026-01-01 00:00:00',
                    finished_at TEXT,
                    UNIQUE (provider_id, provider_job_id)
                );
                INSERT INTO video_generation_jobs
                    (project_id, request_json, provider_id, model_id, status)
                VALUES (1, '{}', 'legacy', 'legacy-model', 'draft');
                PRAGMA user_version = 4;",
            )
            .expect("create version-four schema");

        initialize_schema(&connection).expect("upgrade schema");
        let (estimate, currency, approved): (Option<f64>, Option<String>, i64) = connection
            .query_row(
                "SELECT estimated_cost_usd, cost_currency, cost_approved
                 FROM video_generation_jobs",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .expect("read new cost fields");
        assert_eq!((estimate, currency, approved), (None, None, 0));
        let version: i64 = connection
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .expect("read upgraded schema version");
        assert_eq!(version, 7);
    }

    #[test]
    fn saves_and_reopens_workflow_and_original_photo_copy() {
        let mut connection = test_database();
        let project =
            create_project_in(&connection, "Ceramic cup", "affiliate", "").expect("create project");
        let directory = test_directory();
        let image_bytes = b"\xff\xd8\xfftest image contents";
        let upload = ProductPhotoUpload {
            id: "image-1".to_string(),
            file_name: "cup.jpg".to_string(),
            content_type: "image/jpeg".to_string(),
            base64_data: base64::engine::general_purpose::STANDARD.encode(image_bytes),
        };
        let workflow = test_workflow();

        save_affiliate_workflow_in(
            &mut connection,
            &directory,
            project.id,
            &workflow,
            &[upload],
            &[],
        )
        .expect("save affiliate brief and photo");
        let reopened = get_affiliate_workflow_in(&connection, project.id)
            .expect("read workflow")
            .expect("workflow exists");
        assert_eq!(reopened, workflow);
        assert_eq!(
            read_affiliate_photo_in(&connection, &directory, project.id, "image-1")
                .expect("read saved photo"),
            format!(
                "data:image/jpeg;base64,{}",
                base64::engine::general_purpose::STANDARD.encode(image_bytes)
            )
        );

        fs::remove_dir_all(&directory).expect("clean test image directory");
    }

    #[test]
    fn saves_reopens_and_removes_audio_copies_without_touching_source_files() {
        let mut connection = test_database();
        let project =
            create_project_in(&connection, "Ceramic cup", "affiliate", "").expect("create project");
        let directory = test_directory();
        let source_path = directory.join("source.wav");
        let audio_bytes = b"RIFF0000WAVE test audio";
        fs::create_dir_all(&directory).expect("create test asset directory");
        fs::write(&source_path, audio_bytes).expect("write selected source audio");

        let mut workflow = test_workflow();
        let audio_asset = AffiliateAudioAsset {
            id: "voice-1".to_string(),
            file_name: "voice.wav".to_string(),
            content_type: "audio/wav".to_string(),
            size_bytes: audio_bytes.len() as u64,
            duration_seconds: Some(5.0),
        };
        workflow.audio.voice_over = Some(audio_asset.clone());
        let image_bytes = b"\xff\xd8\xfftest image contents";
        let photo_upload = ProductPhotoUpload {
            id: "image-1".to_string(),
            file_name: "cup.jpg".to_string(),
            content_type: "image/jpeg".to_string(),
            base64_data: base64::engine::general_purpose::STANDARD.encode(image_bytes),
        };
        let audio_upload = AffiliateAudioUpload {
            id: audio_asset.id.clone(),
            kind: "voiceOver".to_string(),
            file_name: audio_asset.file_name.clone(),
            content_type: audio_asset.content_type.clone(),
            base64_data: base64::engine::general_purpose::STANDARD.encode(audio_bytes),
        };

        save_affiliate_workflow_in(
            &mut connection,
            &directory,
            project.id,
            &workflow,
            &[photo_upload],
            &[audio_upload],
        )
        .expect("save workflow and audio copy");
        let reopened = get_affiliate_workflow_in(&connection, project.id)
            .expect("read workflow")
            .expect("workflow exists");
        assert_eq!(reopened, workflow);
        let stored_path = expected_audio_path(&directory, project.id, "voiceOver", &audio_asset)
            .expect("resolve managed audio copy");
        assert_eq!(
            fs::read(&stored_path).expect("read managed copy"),
            audio_bytes
        );
        assert_eq!(
            registered_audio_path_in(
                &connection,
                &directory,
                project.id,
                "voiceOver",
                &audio_asset
            )
            .expect("validate saved audio path"),
            stored_path
        );
        assert_eq!(
            fs::read(&source_path).expect("read original source"),
            audio_bytes
        );

        workflow.audio.voice_over = None;
        save_affiliate_workflow_in(&mut connection, &directory, project.id, &workflow, &[], &[])
            .expect("remove workflow audio selection");
        assert!(!stored_path.exists());
        assert_eq!(
            fs::read(&source_path).expect("original remains untouched"),
            audio_bytes
        );
        fs::remove_dir_all(&directory).expect("clean test audio directory");
    }

    #[test]
    fn accepts_legacy_workflow_json_without_audio_settings() {
        let mut value = serde_json::to_value(test_workflow()).expect("serialize workflow");
        value
            .as_object_mut()
            .expect("workflow object")
            .remove("audio");
        let reopened: AffiliateWorkflow =
            serde_json::from_value(value).expect("deserialize legacy workflow");
        assert_eq!(reopened.audio, AffiliateAudioSettings::default());
    }

    #[test]
    fn rejects_audio_with_mismatched_file_signature() {
        let mut connection = test_database();
        let project =
            create_project_in(&connection, "Ceramic cup", "affiliate", "").expect("create project");
        let directory = test_directory();
        let audio_bytes = b"not an audio file";
        let mut workflow = test_workflow();
        workflow.photos.clear();
        workflow.audio.voice_over = Some(AffiliateAudioAsset {
            id: "voice-1".to_string(),
            file_name: "voice.wav".to_string(),
            content_type: "audio/wav".to_string(),
            size_bytes: audio_bytes.len() as u64,
            duration_seconds: None,
        });
        let upload = AffiliateAudioUpload {
            id: "voice-1".to_string(),
            kind: "voiceOver".to_string(),
            file_name: "voice.wav".to_string(),
            content_type: "audio/wav".to_string(),
            base64_data: base64::engine::general_purpose::STANDARD.encode(audio_bytes),
        };

        assert!(
            save_affiliate_workflow_in(
                &mut connection,
                &directory,
                project.id,
                &workflow,
                &[],
                &[upload],
            )
            .is_err()
        );
        assert!(
            get_affiliate_workflow_in(&connection, project.id)
                .expect("read workflow")
                .is_none()
        );
        assert!(!directory.exists());
    }

    #[test]
    fn recognizes_supported_audio_file_signatures() {
        assert!(audio_has_expected_format(b"RIFF1234WAVE", "audio/wav"));
        assert!(audio_has_expected_format(b"ID3\x04\x00\x00", "audio/mpeg"));
        assert!(audio_has_expected_format(
            b"\x00\x00\x00\x18ftypM4A \x00\x00\x00\x00",
            "audio/mp4"
        ));
        assert!(audio_has_expected_format(b"\xff\xf1\x50\x80", "audio/aac"));
        assert!(!audio_has_expected_format(b"not audio", "audio/wav"));
    }

    #[test]
    fn rejects_invalid_photo_content_without_saving_workflow() {
        let mut connection = test_database();
        let project =
            create_project_in(&connection, "Ceramic cup", "affiliate", "").expect("create project");
        let directory = test_directory();
        let upload = ProductPhotoUpload {
            id: "image-1".to_string(),
            file_name: "cup.jpg".to_string(),
            content_type: "image/jpeg".to_string(),
            base64_data: base64::engine::general_purpose::STANDARD.encode(b"not an image"),
        };

        assert!(
            save_affiliate_workflow_in(
                &mut connection,
                &directory,
                project.id,
                &test_workflow(),
                &[upload],
                &[],
            )
            .is_err()
        );
        assert!(
            get_affiliate_workflow_in(&connection, project.id)
                .expect("read workflow")
                .is_none()
        );
        assert!(!directory.exists());
    }

    #[test]
    fn parses_only_measurable_renderer_frame_progress() {
        assert_eq!(parse_renderer_progress("w0 60/360 5s"), Some((60, 360)));
        assert_eq!(parse_renderer_progress("w0 360/360 14s"), Some((360, 360)));
        assert_eq!(
            parse_renderer_progress("done output.mp4 360 frames 14s"),
            None
        );
        assert_eq!(parse_renderer_progress("w0 361/360 14s"), None);
    }

    #[test]
    fn finalizes_audio_matrix_when_test_media_is_configured() {
        let Some(video_path) = std::env::var_os("LEMO_STUDIO_AUDIO_TEST_VIDEO") else {
            eprintln!("Set LEMO_STUDIO_AUDIO_TEST_VIDEO to run the FFmpeg audio matrix.");
            return;
        };
        let Some(ffmpeg_directory) = std::env::var_os("LEMO_STUDIO_FFMPEG_DIR") else {
            eprintln!("Set LEMO_STUDIO_FFMPEG_DIR to run the FFmpeg audio matrix.");
            return;
        };
        let ffmpeg_directory = PathBuf::from(ffmpeg_directory);
        assert!(ffmpeg_directory.is_dir(), "configured FFmpeg folder exists");
        let path = test_ffmpeg_path(&ffmpeg_directory).expect("prepare test FFmpeg PATH");
        let video_path = PathBuf::from(video_path);
        assert!(video_path.is_file(), "configured test video exists");
        let directory = test_directory();
        fs::create_dir_all(&directory).expect("create audio-matrix directory");

        let short_voice = generate_test_tone(&directory, "voice-short.wav", 440, 3, &path);
        let regular_voice = generate_test_tone(&directory, "voice-regular.wav", 440, 12, &path);
        let long_voice = generate_test_tone(&directory, "voice-long.wav", 440, 25, &path);
        let short_music = generate_test_tone(&directory, "music-short.wav", 220, 3, &path);
        let long_music = generate_test_tone(&directory, "music-long.wav", 220, 25, &path);

        let short_voice_duration =
            probe_audio_duration(&short_voice, Some(&path)).expect("probe short voice-over");
        let regular_voice_duration =
            probe_audio_duration(&regular_voice, Some(&path)).expect("probe regular voice-over");
        let long_voice_duration =
            probe_audio_duration(&long_voice, Some(&path)).expect("probe long voice-over");
        let short_music_duration =
            probe_audio_duration(&short_music, Some(&path)).expect("probe short music");
        let long_music_duration =
            probe_audio_duration(&long_music, Some(&path)).expect("probe long music");

        let cases = [
            (
                "voice-and-music",
                PreparedAudio {
                    voice_over: Some(test_audio_track(
                        short_voice.clone(),
                        short_voice_duration,
                        100,
                        250,
                        0,
                        0,
                    )),
                    music: Some(test_audio_track(
                        long_music.clone(),
                        long_music_duration,
                        18,
                        0,
                        2,
                        3,
                    )),
                },
                true,
            ),
            (
                "voice-only",
                PreparedAudio {
                    voice_over: Some(test_audio_track(
                        regular_voice,
                        regular_voice_duration,
                        100,
                        0,
                        0,
                        0,
                    )),
                    music: None,
                },
                true,
            ),
            (
                "music-only",
                PreparedAudio {
                    voice_over: None,
                    music: Some(test_audio_track(
                        long_music,
                        long_music_duration,
                        18,
                        0,
                        1,
                        2,
                    )),
                },
                true,
            ),
            ("video-only", PreparedAudio::default(), false),
            (
                "audio-shorter-than-video",
                PreparedAudio {
                    voice_over: None,
                    music: Some(test_audio_track(
                        short_music,
                        short_music_duration,
                        18,
                        0,
                        1,
                        1,
                    )),
                },
                true,
            ),
            (
                "audio-longer-than-video",
                PreparedAudio {
                    voice_over: Some(test_audio_track(
                        long_voice,
                        long_voice_duration,
                        100,
                        0,
                        0,
                        0,
                    )),
                    music: None,
                },
                true,
            ),
        ];

        for (case_name, audio, expected_audio) in cases {
            let output_path = directory.join(format!("{case_name}.mp4"));
            let has_audio = finalize_render_mp4(&video_path, &output_path, 15.0, &audio, Some(&path))
                .unwrap_or_else(|error| panic!("finalize {case_name}: {error}"));
            assert_eq!(has_audio, expected_audio, "{case_name} audio flag");
            assert_test_render(&output_path, expected_audio, &path);
        }

        fs::remove_dir_all(&directory).expect("clean audio-matrix directory");
    }

    #[test]
    fn motion_duration_allows_voice_synced_27_seconds() {
        // Regression: a 27s voice-synced storyboard was rejected by the
        // old 15-25s motion window.
        assert!(validate_motion_duration("pastel-pop", 27.0).is_ok());
        assert!(validate_motion_duration("custom", 27.0).is_ok());
        assert!(validate_motion_duration("pastel-pop", 10.0).is_ok());
        assert!(validate_motion_duration("pastel-pop", 60.0).is_ok());
        // Legacy projects inside the old window keep rendering.
        assert!(validate_motion_duration("pastel-pop", 15.0).is_ok());
        assert!(validate_motion_duration("pastel-pop", 25.0).is_ok());
        // Classic keeps its wider legacy range.
        assert!(validate_motion_duration("classic", 5.0).is_ok());
        assert!(validate_motion_duration("classic", 90.0).is_ok());
        let error = validate_motion_duration("pastel-pop", 61.0)
            .expect_err("over-long motion render must be rejected");
        assert!(error.contains("10–60 detik"), "{error}");
        assert!(error.contains("61.0 detik"), "{error}");
        assert!(validate_motion_duration("pastel-pop", 9.9).is_err());
    }

    #[test]
    fn prepares_render_job_with_ordered_scenes_and_unchanged_photo_copies() {
        let project_id = 7;
        let directory = test_directory();
        let image_bytes = base64::engine::general_purpose::STANDARD
            .decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADUlEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC")
            .expect("decode tiny PNG fixture");
        let photos: Vec<ProductPhoto> = (1..=3)
            .map(|index| ProductPhoto {
                id: format!("photo-{index}"),
                file_name: format!("vaseline-{index}.png"),
                content_type: "image/png".to_string(),
            })
            .collect();
        for photo in &photos {
            let source = expected_photo_path(&directory, project_id, photo)
                .expect("resolve project photo path");
            fs::create_dir_all(source.parent().expect("photo parent"))
                .expect("create project photo folder");
            fs::write(source, &image_bytes).expect("write product photo fixture");
        }

        let mut workflow = test_workflow();
        workflow.product.product_name = "Vaseline".to_string();
        workflow.product.duration = 15;
        workflow.product.aspect_ratio = "9:16".to_string();
        workflow.photos = photos;
        workflow.status = "preview".to_string();
        workflow.scenes = vec![
            StoryboardScene {
                id: "scene-1".to_string(),
                title: "Opening".to_string(),
                duration: 5,
                image_id: Some("photo-1".to_string()),
                visual_description: "Product image one".to_string(),
                camera_movement: "zoom".to_string(),
                on_screen_text: "Vaseline".to_string(),
                narration: String::new(),
                transition: "cut".to_string(),
                style: String::new(),
                image_fit: String::new(),
            },
            StoryboardScene {
                id: "scene-2".to_string(),
                title: "Detail".to_string(),
                duration: 5,
                image_id: Some("photo-2".to_string()),
                visual_description: "Product image two".to_string(),
                camera_movement: "pan".to_string(),
                on_screen_text: "Vaseline".to_string(),
                narration: String::new(),
                transition: "dissolve".to_string(),
                style: String::new(),
                image_fit: String::new(),
            },
            StoryboardScene {
                id: "scene-3".to_string(),
                title: "Closing".to_string(),
                duration: 5,
                image_id: Some("photo-3".to_string()),
                visual_description: "Product image three".to_string(),
                camera_movement: "static".to_string(),
                on_screen_text: "Vaseline".to_string(),
                narration: String::new(),
                transition: "fade".to_string(),
                style: String::new(),
                image_fit: String::new(),
            },
        ];

        let (render_directory, total_frames, audio) = prepare_render_job(
            &directory,
            &directory.join("affiliate-renders"),
            project_id,
            &workflow,
            &std::collections::HashMap::new(),
            &shopee_video_profile(),
        )
        .expect("prepare render job");
        assert_eq!(total_frames, 360);
        assert!(audio.voice_over.is_none());
        assert!(audio.music.is_none());
        let render_data: serde_json::Value = serde_json::from_slice(
            &fs::read(render_directory.join("render.json")).expect("read render data"),
        )
        .expect("parse render data");
        assert_eq!(render_data["durationSeconds"].as_f64(), Some(15.0));
        assert_eq!(
            render_data["scenes"][0]["image"],
            "assets/photo-photo-1.png"
        );
        assert_eq!(render_data["scenes"][1]["cameraMovement"], "pan");
        assert_eq!(render_data["scenes"][1]["transition"], "dissolve");
        assert_eq!(render_data["scenes"][2]["onScreenText"], "Cek keranjang kiri bawah!");
        assert_eq!(render_data["scenes"][2]["style"], "endcard");
        assert_eq!(render_data["profile"]["id"], "shopee-video");
        assert_eq!(render_data["profile"]["locked"], true);
        assert_eq!(render_data["profile"]["safeBottomPercent"], 35.0);
        assert_eq!(render_data["profile"]["textBottomPercent"], 65.0);
        assert_eq!(render_data["photoScale"], 100);
        assert!(render_directory.join("index.html").is_file());
        for index in 1..=3 {
            assert_eq!(
                fs::read(
                    render_directory
                        .join("assets")
                        .join(format!("photo-photo-{index}.png"))
                )
                .expect("read copied photo"),
                image_bytes
            );
        }

        fs::remove_dir_all(&directory).expect("clean render fixture directory");
    }

    #[test]
    fn text_sync_moves_scene_boundaries_to_speech_pauses() {
        let mut workflow = test_workflow();
        workflow.status = "preview".to_string();
        workflow.scenes = ["scene-1", "scene-2"]
            .iter()
            .map(|id| StoryboardScene {
                id: id.to_string(),
                title: id.to_string(),
                duration: 5,
                image_id: Some("image-1".to_string()),
                visual_description: String::new(),
                camera_movement: "static".to_string(),
                on_screen_text: "Halo dunia".to_string(),
                narration: "Halo dunia".to_string(),
                transition: "fade".to_string(),
                style: String::new(),
                image_fit: String::new(),
            })
            .collect();
        workflow.audio.voice_over = Some(AffiliateAudioAsset {
            id: "vo-1".to_string(),
            file_name: "narasi.wav".to_string(),
            content_type: "audio/wav".to_string(),
            size_bytes: 10,
            duration_seconds: Some(8.0),
        });
        workflow.text_sync = Some(AffiliateTextSync {
            enabled: true,
            source: "whisper".to_string(),
            voice_over_asset_id: "vo-1".to_string(),
            model: Some("base".to_string()),
            language: Some("id".to_string()),
            matched_words: 4,
            total_words: 4,
            scenes: vec![
                TextSyncScene {
                    scene_id: "scene-1".to_string(),
                    start: 0.2,
                    end: 2.8,
                    words: vec![TextSyncWord {
                        text: "Halo".to_string(),
                        start: 0.2,
                        end: 0.8,
                        matched: true,
                    }],
                },
                TextSyncScene {
                    scene_id: "scene-2".to_string(),
                    start: 3.6,
                    end: 6.2,
                    words: vec![TextSyncWord {
                        text: "Halo".to_string(),
                        start: 3.6,
                        end: 4.2,
                        matched: true,
                    }],
                },
            ],
            created_at: 1,
        });
        assert!(validate_workflow(&workflow).is_ok());
        let (durations, words, total) =
            synced_scene_timings(&workflow).expect("active sync timings");
        // Boundary sits in the 2.8-3.6 pause, total holds after last word.
        assert!(durations[0] > 2.8 && durations[0] < 3.6);
        assert!((total - 6.65).abs() < 0.001);
        assert_eq!(words[1][0].start, 3.6);
        // Stale sync (different voice-over) is ignored, never rendered.
        workflow.audio.voice_over.as_mut().expect("voice-over").id = "vo-2".to_string();
        assert!(synced_scene_timings(&workflow).is_none());
    }

    #[test]
    fn production_specification_images_persist_outside_sqlite_and_restore_on_reopen() {
        let directory = test_directory();
        let image = production_specification::ProductImageReference {
            id: "image-1-product".to_string(),
            file_name: "product.png".to_string(),
            content_type: "image/png".to_string(),
            width: 1,
            height: 1,
        };
        let bytes = b"\x89PNG\r\n\x1a\nimage-fixture";

        save_production_specification_image_in(&directory, 7, &image, bytes)
            .expect("save managed production image");
        let restored = read_production_specification_image_in(&directory, 7, &image)
            .expect("read managed production image")
            .expect("saved image exists");
        assert_eq!(
            BASE64.decode(restored).expect("decode restored image"),
            bytes
        );
        assert!(
            production_specification_image_path(&directory, 7, &image)
                .expect("resolve managed image")
                .is_file()
        );

        fs::remove_dir_all(&directory).expect("clean managed image fixture");
    }

    #[test]
    fn missing_production_specification_image_is_a_recoverable_preview_state() {
        let directory = test_directory();
        let image = production_specification::ProductImageReference {
            id: "image-1-product".to_string(),
            file_name: "product.png".to_string(),
            content_type: "image/png".to_string(),
            width: 1,
            height: 1,
        };
        assert_eq!(
            read_production_specification_image_in(&directory, 7, &image)
                .expect("missing image is not an I/O failure"),
            None
        );
        assert!(!directory.exists());
    }

    #[test]
    fn production_specification_image_upload_enforces_file_size_and_path_safe_ids() {
        let directory = test_directory();
        let mut image = production_specification::ProductImageReference {
            id: "../outside".to_string(),
            file_name: "product.png".to_string(),
            content_type: "image/png".to_string(),
            width: 1,
            height: 1,
        };
        assert!(production_specification_image_path(&directory, 7, &image).is_err());
        image.id = "image-1-product".to_string();
        let oversized = vec![0; MAX_PRODUCTION_IMAGE_BYTES + 1];
        assert!(
            save_production_specification_image_in(&directory, 7, &image, &oversized)
                .unwrap_err()
                .contains("25 MB")
        );
        assert!(!directory.exists());
    }

    #[test]
    fn affiliate_segment_profiles_lock_shopee_and_resolve_social() {
        let mut workflow = test_workflow();
        let shopee = render_profiles_for_workflow(&workflow);
        assert_eq!(shopee.len(), 1);
        assert!(shopee[0].locked);
        assert_eq!((shopee[0].width, shopee[0].height), (1080, 1920));
        assert_eq!(shopee[0].safe_bottom_percent, 35.0);
        assert_eq!(shopee[0].safe_right_percent, 14.0);
        assert_eq!(shopee[0].safe_top_percent, 8.0);
        assert_eq!(shopee[0].text_bottom_percent, 65.0);
        assert_eq!(shopee[0].cta_text, "Cek keranjang kiri bawah!");

        workflow.segment_selection = "keduanya".to_string();
        workflow.social_platform = "instagram-reels".to_string();
        let both = render_profiles_for_workflow(&workflow);
        assert_eq!(both.iter().map(|p| p.id.as_str()).collect::<Vec<_>>(), ["shopee-video", "instagram-reels"]);
        assert_eq!(both[1].safe_bottom_percent, 20.0);
        assert_eq!(both[1].safe_top_percent, 12.0);
        assert_eq!(both[1].cta_text, "Klik link di bio!");

        workflow.segment_selection = "keduanya".to_string();
        workflow.social_platform = "facebook-reels".to_string();
        assert!(validate_workflow(&workflow).is_ok());
        let both_fb = render_profiles_for_workflow(&workflow);
        assert_eq!(both_fb.iter().map(|p| p.id.as_str()).collect::<Vec<_>>(), ["shopee-video", "facebook-reels"]);
        assert_eq!(both_fb[1].safe_bottom_percent, 32.0);
        assert_eq!(both_fb[1].safe_right_percent, 14.0);
        assert_eq!(both_fb[1].text_bottom_percent, 68.0);
        assert_eq!(both_fb[1].cta_y_percent, 62.0);
        assert_eq!(both_fb[1].cta_text, "Klik link-nya ya!");

        workflow.segment_selection = "sosmed".to_string();
        workflow.social_platform = "youtube-shorts".to_string();
        let social = render_profiles_for_workflow(&workflow);
        assert_eq!(social[0].text_bottom_percent, 82.0);
        assert!(!social[0].locked);
    }

    #[test]
    fn custom_shopee_profile_is_validated_and_default_stays_locked() {
        let mut workflow = test_workflow();
        workflow.shopee_profile_choice = "saya".to_string();
        workflow.custom_shopee_profile = Some(CustomShopeeProfileSettings {
            safe_bottom_percent: 30.0,
            safe_right_percent: 10.0,
            safe_top_percent: 6.0,
            photo_center_x_percent: 48.0,
            photo_top_percent: 12.0,
            photo_width_percent: 68.0,
            text_bottom_percent: 70.0,
            text_block_y_percent: 62.0,
            cta_text: "Klik keranjangnya ya!".to_string(),
        });
        assert!(validate_workflow(&workflow).is_ok());
        let profiles = render_profiles_for_workflow(&workflow);
        assert_eq!(profiles[0].label, "Profil Shopee saya");
        assert!(!profiles[0].locked);
        assert!(profiles[0].custom);
        assert_eq!(profiles[0].safe_bottom_percent, 30.0);
        assert_eq!(profiles[0].photo_center_x_percent, 48.0);
        assert_eq!(profiles[0].cta_y_percent, 64.0);
        assert_eq!(shopee_video_profile().safe_bottom_percent, 35.0);
        assert!(shopee_video_profile().locked);

        workflow.custom_shopee_profile.as_mut().unwrap().safe_bottom_percent = 99.0;
        assert!(validate_workflow(&workflow).is_err());
        let clamped = custom_shopee_video_profile(workflow.custom_shopee_profile.as_ref().unwrap());
        assert_eq!(clamped.safe_bottom_percent, 45.0);
    }

    #[test]
    fn custom_motion_mode_validation_accepts_supported_and_rejects_the_rest() {
        let valid: CustomMotionMode = serde_json::from_value(serde_json::json!({
            "label": "  Ungu Brand Saya  ",
            "bg": ["#DBEAFE", "#fdf4ff"],
            "ink": "#1e1b4b",
            "accent": "#7c3aed",
            "accent2": "#f59e0b",
            "pattern": "blobs",
            "enter": "pop",
            "textFx": "pop",
            "transition": "zoom",
            "confetti": true,
            "bgAngle": 999,
            "badgeText": "PROMO",
            "productFrame": "circle"
        }))
        .expect("custom mode json");
        let _unused = CustomMotionMode {
            label: "  Ungu Brand Saya  ".to_string(),
            bg: ["#DBEAFE".to_string(), "#fdf4ff".to_string()],
            ink: "#1e1b4b".to_string(),
            accent: "#7c3aed".to_string(),
            accent2: "#f59e0b".to_string(),
            pattern: "blobs".to_string(),
            enter: "pop".to_string(),
            text_fx: "pop".to_string(),
            transition: "zoom".to_string(),
            confetti: true,
            dark: false,
            ..valid.clone()
        };
        let cleaned = validated_custom_motion_mode(&valid).expect("valid custom mode");
        assert_eq!(cleaned.label, "Ungu Brand Saya");
        assert_eq!(cleaned.bg[0], "#dbeafe");
        assert_eq!(cleaned.bg_angle, 360);
        assert_eq!(cleaned.badge_text, "PROMO");
        assert_eq!(cleaned.product_frame, "circle");
        assert_eq!(cleaned.pattern_opacity, 100);

        let mut bad_hex = valid.clone();
        bad_hex.accent = "red; } </style><script>".to_string();
        assert!(validated_custom_motion_mode(&bad_hex).is_none());

        let mut bad_pattern = valid.clone();
        bad_pattern.pattern = "checkerboard".to_string();
        assert!(validated_custom_motion_mode(&bad_pattern).is_none());

        let mut bad_transition = valid.clone();
        bad_transition.transition = "explode".to_string();
        assert!(validated_custom_motion_mode(&bad_transition).is_none());

        let mut empty_label = valid;
        empty_label.label = "   ".to_string();
        assert!(validated_custom_motion_mode(&empty_label).is_none());
    }

    #[test]
    fn production_file_name_uses_product_platform_duration_stamp() {
        // 2026-12-21 18:02 WIB = 11:02 UTC; stamp follows local time,
        // so only shape + slug + duration are asserted here.
        let name = super::production_file_name(
            "HABOTEST Multimeter HT123!",
            "facebook-reels",
            27.4,
            1_797_888_120_000,
        );
        assert!(name.starts_with("habotest-multimeter-ht123-facebook-reels-27dtk-"), "{name}");
        assert!(name.ends_with(".mp4"));
        let shopee = super::production_file_name("Tisu Sepatu", "shopee-video", 20.0, 0);
        assert!(shopee.starts_with("tisu-sepatu-shopee-20dtk-"), "{shopee}");
        assert_eq!(super::slugify_production_name("  !!!  "), "produk");
    }

    #[test]
    fn cleanup_leftovers_keeps_video_and_manifest() {
        let directory = std::env::temp_dir().join(format!(
            "lemo-cleanup-test-{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&directory);
        fs::create_dir_all(directory.join("assets")).expect("assets");
        fs::write(directory.join("assets/photo-1.jpg"), b"photo").expect("photo");
        fs::write(directory.join("index.html"), b"<html>").expect("index");
        fs::write(directory.join("render.json"), b"{}").expect("render json");
        fs::write(directory.join("video.mp4"), b"mp4").expect("video");
        fs::write(directory.join("render-result.json"), b"{}").expect("manifest");
        let (removed, freed) =
            super::cleanup_render_leftovers(&directory).expect("cleanup");
        assert_eq!(removed, 3);
        assert!(freed > 0);
        assert!(directory.join("video.mp4").is_file());
        assert!(directory.join("render-result.json").is_file());
        assert!(!directory.join("assets").exists());
        let _ = fs::remove_dir_all(&directory);
    }
}
