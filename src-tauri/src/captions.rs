//! Captions module: merged from the `caption-maker` repository.
//!
//! The rendering engine lives in the local `caption-core` crate
//! (`crates/caption-core`). Whisper transcription stays behind the
//! optional `captions-whisper` Cargo feature of this package, so the
//! default build needs no cmake/clang/whisper.cpp toolchain.

use caption_core::{
    builtin_presets, find_preset, find_text_animation_preset, group_words, parse_ffprobe_json,
    plain_caption_preset, render_ass_with_preset,
    render_text_animation_ass as render_text_animation, setup_work_dir, text_animation_presets,
    CaptionAlignment, CaptionPosition, PresetOptions, TextAnimationOptions, TextAnimationPreset,
    VideoGeometry, Word, WordsPerLine, WorkDirGuard,
};
use serde::{Deserialize, Serialize};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use tauri::Emitter;

/// Event progress render caption burn-in; payload `{ percent }` (0..=100).
pub const CAPTION_RENDER_PROGRESS_EVENT: &str = "caption-render-progress";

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

/// Saklar model caption / animasi teks dari UI.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct CaptionSwitches {
    pub use_model: bool,
    /// Id animasi teks bila saklar animasi menyala.
    pub animation_id: Option<String>,
    /// Id animasi kotak hidup; None = kotak diam.
    pub box_animation_id: Option<String>,
    /// Pilihan kata per caption 1..=7; None = bawaan model.
    pub words_per_caption: Option<WordsPerLine>,
}

/// Id animasi kotak yang dikenal UI + caption-core.
pub const BOX_ANIMATION_IDS: [&str; 5] = [
    "sorotan-berjalan",
    "kotak-berdenyut",
    "sapuan-masuk",
    "kotak-memanjang",
    "kotak-diam",
];

impl Default for CaptionSwitches {
    fn default() -> Self {
        Self {
            use_model: true,
            animation_id: None,
            box_animation_id: None,
            words_per_caption: None,
        }
    }
}

impl CaptionSwitches {
    fn from_input(
        use_model: bool,
        use_animation: bool,
        animation_id: &str,
        box_animation_id: &str,
        words_per_caption: Option<u8>,
    ) -> Result<Self, String> {
        let animation_id = if use_animation {
            let id = animation_id.trim();
            if find_text_animation_preset(id).is_none() {
                return Err(format!(
                    "Animasi teks \"{id}\" tidak dikenal. Pilih animasi dari galeri dulu."
                ));
            }
            Some(id.to_string())
        } else {
            None
        };
        let box_id = box_animation_id.trim();
        let box_animation_id = if box_id.is_empty() || box_id == "kotak-diam" {
            None
        } else if BOX_ANIMATION_IDS.contains(&box_id) {
            Some(box_id.to_string())
        } else {
            return Err(format!(
                "Animasi kotak \"{box_id}\" tidak dikenal. Pilih animasi kotak dari chip dulu."
            ));
        };
        let words_per_caption = words_per_caption
            .map(WordsPerLine::from_count)
            .transpose()?;
        Ok(Self {
            use_model,
            animation_id,
            box_animation_id,
            words_per_caption,
        })
    }
}

fn render_ass_from_words_json(
    words_json: &str,
    preset_id: &str,
    width: u32,
    height: u32,
) -> Result<String, String> {
    render_ass_placed_from_words_json(
        words_json,
        preset_id,
        width,
        height,
        None,
        &CaptionSwitches::default(),
    )
}

/// Seperti `render_ass_from_words_json`, tetapi menghormati posisi bebas
/// caption (x/y persen, perataan kiri/tengah/kanan, skala font) bila ada.
fn render_ass_placed_from_words_json(
    words_json: &str,
    preset_id: &str,
    width: u32,
    height: u32,
    position: Option<CaptionPosition>,
    switches: &CaptionSwitches,
) -> Result<String, String> {
    if width == 0 || height == 0 {
        return Err("Lebar dan tinggi video harus lebih dari nol.".to_string());
    }
    if let Some(position) = position {
        position.validate()?;
    }
    let words: Vec<Word> = serde_json::from_str(words_json).map_err(|error| {
        format!(
            "JSON kata tidak valid: {error}. Formatnya array objek \
             {{\"text\": \"...\", \"start_ms\": 0, \"end_ms\": 500}}."
        )
    })?;
    if words.is_empty() {
        return Err("JSON kata kosong, tidak ada kata untuk di-caption.".to_string());
    }
    if let Some(word) = words.iter().find(|word| word.end_ms <= word.start_ms) {
        return Err(format!(
            "Kata \"{}\" selesai sebelum atau tepat saat mulai ({}ms..{}ms).",
            word.text, word.start_ms, word.end_ms
        ));
    }
    // Model mati: preset terpilih tidak wajib ada, gaya polos yang dipakai.
    let preset = if switches.use_model {
        find_preset(preset_id)?
    } else if preset_id.trim().is_empty() {
        plain_caption_preset()
    } else {
        find_preset(preset_id)?
    };
    // Pilihan pengguna menang atas bawaan model, termasuk saat model
    // mati: 1 kata berarti benar-benar satu kata tampil di render.
    let effective_words_per_line = match switches.words_per_caption {
        Some(words) => words,
        None if switches.use_model => preset.words_per_line_enum()?,
        None => plain_caption_preset().words_per_line_enum()?,
    };
    let groups = group_words(&words, effective_words_per_line);
    Ok(render_ass_with_preset(
        &groups,
        &preset,
        VideoGeometry { width, height },
        &PresetOptions {
            caption_position: position,
            use_model: switches.use_model,
            text_animation: switches.animation_id.clone(),
            box_animation: switches.box_animation_id.clone(),
            words_per_line: Some(effective_words_per_line),
            ..PresetOptions::default()
        },
    ))
}

/// Bangun + validasi posisi bebas dari parameter UI.
/// Folder sementara berisi sub.ass + fonts bundel untuk filter
/// `ass=sub.ass:fontsdir=fonts` (path relatif, aman dari escape path
/// Windows). Dipakai render satu lembar: ASS ditempel ke filtergraph
/// timeline yang sama sehingga video hanya di-encode sekali.
/// Folder terhapus saat struct ini drop.
pub struct CaptionAssDir {
    guard: WorkDirGuard,
}

impl CaptionAssDir {
    pub fn path(&self) -> &Path {
        self.guard.path()
    }
}

/// Bangun ASS posisi bebas + siapkan folder kerjanya (satu lembar).
#[allow(clippy::too_many_arguments)]
pub fn prepare_caption_ass_dir(
    words_json: &str,
    preset_id: &str,
    width: u32,
    height: u32,
    x_percent: f64,
    y_percent: f64,
    align: &str,
    scale_percent: f64,
    use_model: bool,
    use_animation: bool,
    animation_id: &str,
    box_animation_id: &str,
    words_per_caption: Option<u8>,
) -> Result<CaptionAssDir, String> {
    let position = caption_position_from_input(x_percent, y_percent, align, scale_percent)?;
    let switches =
        CaptionSwitches::from_input(
        use_model,
        use_animation,
        animation_id,
        box_animation_id,
        words_per_caption,
    )?;
    let ass = render_ass_placed_from_words_json(
        words_json,
        preset_id,
        width,
        height,
        Some(position),
        &switches,
    )?;
    let guard = WorkDirGuard::new("lemo-satu-lembar")?;
    setup_work_dir(guard.path(), &ass)?;
    Ok(CaptionAssDir { guard })
}

fn caption_position_from_input(
    x_percent: f64,
    y_percent: f64,
    align: &str,
    scale_percent: f64,
) -> Result<CaptionPosition, String> {
    let position = CaptionPosition {
        x_percent,
        y_percent,
        alignment: CaptionAlignment::parse(align)?,
        scale_percent,
    };
    position.validate()?;
    Ok(position)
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

/// Animasi teks mandiri (pop, memantul, mesin tik, dst.) — bukan caption
/// kata-per-kata. Validasi rinci (preset dikenal, teks tidak kosong,
/// rentang durasi/kanvas/font/posisi) dilakukan `caption-core`.
#[allow(clippy::too_many_arguments)]
fn render_text_animation_from_input(
    preset_id: &str,
    text: &str,
    start_ms: u32,
    duration_ms: u32,
    width: u32,
    height: u32,
    font_size: Option<u32>,
    y_percent: f64,
) -> Result<String, String> {
    if width == 0 || height == 0 {
        return Err("Lebar dan tinggi kanvas harus lebih dari nol.".to_string());
    }
    render_text_animation(
        preset_id,
        text,
        &TextAnimationOptions {
            start_ms,
            duration_ms,
            canvas_width: width,
            canvas_height: height,
            font_size,
            y_percent,
            font_family: None,
            ..Default::default()
        },
    )
}

#[tauri::command]
pub fn list_text_animation_presets() -> Vec<TextAnimationPreset> {
    text_animation_presets().to_vec()
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub fn render_text_animation_ass(
    preset_id: String,
    text: String,
    start_ms: u32,
    duration_ms: u32,
    width: u32,
    height: u32,
    font_size: Option<u32>,
    y_percent: f64,
) -> Result<String, String> {
    render_text_animation_from_input(
        &preset_id,
        &text,
        start_ms,
        duration_ms,
        width,
        height,
        font_size,
        y_percent,
    )
}

// === Alur Caption baru: probe video, ASS posisi bebas, render burn-in ===

/// Hasil probe video untuk alur Caption.
#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CaptionVideoProbe {
    pub duration_seconds: f64,
    pub width: u32,
    pub height: u32,
    pub fps: f64,
    pub has_audio: bool,
}

/// Permintaan render caption burn-in ke video baru.
#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CaptionRenderRequest {
    pub input_path: String,
    pub output_path: String,
    pub words_json: String,
    pub preset_id: String,
    /// Posisi bebas titik jangkar caption, persen lebar/tinggi (0..=100).
    #[serde(default = "default_caption_x_percent")]
    pub x_percent: f64,
    #[serde(default = "default_caption_y_percent")]
    pub y_percent: f64,
    /// "kiri" | "tengah" | "kanan".
    #[serde(default = "default_caption_align")]
    pub align: String,
    /// Skala ukuran font caption persen (50..=250).
    #[serde(default = "default_caption_scale_percent")]
    pub scale_percent: f64,
    /// Saklar model caption; false = gaya polos.
    #[serde(default = "default_true")]
    pub use_model: bool,
    /// Saklar animasi teks; true = animasi ikut terbakar ke MP4.
    #[serde(default)]
    pub use_animation: bool,
    /// Id animasi teks terpilih (wajib dikenal bila use_animation).
    #[serde(default)]
    pub animation_id: String,
    /// Id animasi kotak hidup (sorotan-berjalan, dst.); kosong/diam = tanpa.
    #[serde(default)]
    pub box_animation_id: String,
    /// Kata per caption 1..=7; kosong = bawaan model.
    #[serde(default)]
    pub words_per_caption: Option<u8>,
}

fn default_true() -> bool {
    true
}

fn default_caption_x_percent() -> f64 {
    50.0
}
fn default_caption_y_percent() -> f64 {
    58.0
}
fn default_caption_align() -> String {
    "tengah".to_string()
}
fn default_caption_scale_percent() -> f64 {
    100.0
}

/// Hasil render caption burn-in.
#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CaptionRenderResult {
    pub ok: bool,
    pub output_path: String,
    pub duration_seconds: f64,
    pub width: u32,
    pub height: u32,
    pub has_audio: bool,
}

/// Payload event `caption-render-progress`.
#[derive(Clone, Copy, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CaptionRenderProgress {
    pub percent: f64,
}

/// Cari FFmpeg/ffprobe dari env (`LEMO_FFMPEG`/`LEMO_FFPROBE`) dulu, lalu
/// PATH — pola sama dengan modul Animasi Produk/Konverter.
fn find_tool(env_var: &str, program: &str, label: &str) -> Result<String, String> {
    let candidate = match std::env::var(env_var) {
        Ok(value) if !value.trim().is_empty() => value.trim().to_string(),
        _ => program.to_string(),
    };
    match Command::new(&candidate).arg("-version").output() {
        Ok(output) if output.status.success() => Ok(candidate),
        Ok(_) => Err(format!(
            "{label} di {candidate} tidak bisa dijalankan. Periksa instalasi \
             FFmpeg, atau atur {env_var} ke path {program} yang benar."
        )),
        Err(error) => Err(format!(
            "{label} tidak ditemukan (dicoba: {candidate}: {error}). Install \
             FFmpeg dan pastikan {program} ada di PATH, atau atur {env_var} \
             ke path-nya."
        )),
    }
}

fn stderr_tail(stderr: &[u8]) -> String {
    let text = String::from_utf8_lossy(stderr);
    let trimmed = text.trim();
    let tail: String = trimmed
        .chars()
        .skip(trimmed.chars().count().saturating_sub(1200))
        .collect();
    tail.trim().to_string()
}

/// Parse "30000/1001" / "30/1" / "29.97" dari ffprobe menjadi fps.
fn parse_frame_rate(value: &str) -> f64 {
    let value = value.trim();
    if let Some((num, den)) = value.split_once('/') {
        let num: f64 = num.trim().parse().unwrap_or(0.0);
        let den: f64 = den.trim().parse().unwrap_or(0.0);
        if den > 0.0 {
            return num / den;
        }
        return 0.0;
    }
    value.parse().unwrap_or(0.0)
}

fn probe_with_ffprobe(ffprobe: &str, path: &str) -> Result<CaptionVideoProbe, String> {
    let output = Command::new(ffprobe)
        .args([
            "-v",
            "error",
            "-show_streams",
            "-show_format",
            "-of",
            "json",
            path,
        ])
        .output()
        .map_err(|error| format!("Gagal menjalankan ffprobe: {error}"))?;
    if !output.status.success() {
        return Err(format!(
            "Video tidak bisa dibaca ({path}). Detail ffprobe: {}",
            stderr_tail(&output.stderr)
        ));
    }
    let json = String::from_utf8_lossy(&output.stdout);
    // parse_ffprobe_json menangani rotasi (lebar/tinggi tertukar 90/270).
    let info = parse_ffprobe_json(&json)
        .map_err(|error| format!("Video tidak bisa dibaca ({path}): {error}"))?;
    if info.width == 0 || info.height == 0 {
        return Err(format!(
            "Video tidak punya ukuran gambar yang valid: {path}"
        ));
    }
    let value: serde_json::Value = serde_json::from_str(&json)
        .map_err(|_| format!("Video tidak bisa dibaca ({path})."))?;
    let fps = value
        .get("streams")
        .and_then(|streams| streams.as_array())
        .and_then(|streams| {
            streams.iter().find(|stream| {
                stream.get("codec_type").and_then(|kind| kind.as_str()) == Some("video")
            })
        })
        .map(|video| {
            let avg = video
                .get("avg_frame_rate")
                .and_then(|rate| rate.as_str())
                .map(parse_frame_rate)
                .unwrap_or(0.0);
            if avg > 0.0 {
                avg
            } else {
                video
                    .get("r_frame_rate")
                    .and_then(|rate| rate.as_str())
                    .map(parse_frame_rate)
                    .unwrap_or(0.0)
            }
        })
        .unwrap_or(0.0);
    Ok(CaptionVideoProbe {
        duration_seconds: info.duration_s,
        width: info.width,
        height: info.height,
        fps,
        has_audio: info.audio_codec.is_some(),
    })
}

/// Probe video pilihan pengguna. Blocking; command menjalankannya di
/// thread terpisah.
pub fn probe_caption_video_inner(path: &str) -> Result<CaptionVideoProbe, String> {
    let path = path.trim();
    if path.is_empty() {
        return Err("Video belum dipilih.".to_string());
    }
    if !Path::new(path).is_file() {
        return Err(format!("File video tidak ditemukan: {path}"));
    }
    let ffprobe = find_tool("LEMO_FFPROBE", "ffprobe", "ffprobe")?;
    probe_with_ffprobe(&ffprobe, path)
}

fn same_path(a: &Path, b: &Path) -> bool {
    if let (Ok(a), Ok(b)) = (a.canonicalize(), b.canonicalize()) {
        return a == b;
    }
    match (std::path::absolute(a), std::path::absolute(b)) {
        (Ok(a), Ok(b)) => a == b,
        _ => a == b,
    }
}

fn validate_caption_render_request(request: &CaptionRenderRequest) -> Result<(), String> {
    let input = request.input_path.trim();
    let output = request.output_path.trim();
    if input.is_empty() {
        return Err("Video sumber belum dipilih.".to_string());
    }
    if output.is_empty() {
        return Err("Path file hasil belum dipilih.".to_string());
    }
    let extension = Path::new(output)
        .extension()
        .and_then(|ext| ext.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if extension != "mp4" {
        return Err("File hasil harus berakhiran .mp4.".to_string());
    }
    if same_path(Path::new(input), Path::new(output)) {
        return Err(
            "File hasil tidak boleh sama dengan video sumber; pilih nama lain.".to_string(),
        );
    }
    if !Path::new(input).is_file() {
        return Err(format!("File video tidak ditemukan: {input}"));
    }
    if let Some(parent) = Path::new(output).parent() {
        if !parent.as_os_str().is_empty() && !parent.is_dir() {
            return Err(format!(
                "Folder tujuan tidak ditemukan: {}",
                parent.display()
            ));
        }
    }
    caption_position_from_input(
        request.x_percent,
        request.y_percent,
        &request.align,
        request.scale_percent,
    )?;
    CaptionSwitches::from_input(
        request.use_model,
        request.use_animation,
        &request.animation_id,
        &request.box_animation_id,
        request.words_per_caption,
    )?;
    Ok(())
}

/// Parse `time=HH:MM:SS.xx` dari baris statistik stderr FFmpeg.
fn parse_ffmpeg_time_seconds(line: &str) -> Option<f64> {
    let start = line.find("time=")? + "time=".len();
    let rest = &line[start..];
    let token: String = rest
        .chars()
        .take_while(|ch| ch.is_ascii_digit() || *ch == ':' || *ch == '.')
        .collect();
    let mut parts = token.split(':');
    let hours: f64 = parts.next()?.parse().ok()?;
    let minutes: f64 = parts.next()?.parse().ok()?;
    let seconds: f64 = parts.next()?.parse().ok()?;
    if parts.next().is_some() {
        return None;
    }
    Some(hours * 3600.0 + minutes * 60.0 + seconds)
}

fn progress_percent_from_line(line: &str, duration_seconds: f64) -> Option<f64> {
    if !duration_seconds.is_finite() || duration_seconds <= 0.0 {
        return None;
    }
    let done = parse_ffmpeg_time_seconds(line)?;
    Some((done / duration_seconds * 100.0).clamp(0.0, 100.0))
}

/// Jalankan FFmpeg burn-in sambil membaca stderr untuk progress `time=`.
/// stderr dipotong per `\r`/`\n` karena statistik FFmpeg memakai `\r`.
fn run_ffmpeg_burn(
    ffmpeg: &str,
    args: &[String],
    work_dir: &Path,
    duration_seconds: f64,
    on_progress: &mut dyn FnMut(f64),
) -> Result<(), String> {
    let mut child = Command::new(ffmpeg)
        .args(args)
        .current_dir(work_dir)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|error| format!("Gagal menjalankan FFmpeg: {error}"))?;
    let mut stderr = child
        .stderr
        .take()
        .ok_or_else(|| "Gagal membaca keluaran FFmpeg.".to_string())?;
    let mut tail = String::new();
    let mut pending: Vec<u8> = Vec::new();
    let mut buffer = [0u8; 4096];
    loop {
        match stderr.read(&mut buffer) {
            Ok(0) => break,
            Ok(read) => {
                pending.extend_from_slice(&buffer[..read]);
                while let Some(pos) = pending.iter().position(|byte| *byte == b'\r' || *byte == b'\n')
                {
                    let line: Vec<u8> = pending.drain(..=pos).collect();
                    let line = String::from_utf8_lossy(&line);
                    if let Some(percent) = progress_percent_from_line(&line, duration_seconds) {
                        on_progress(percent);
                    }
                    tail.push_str(&line);
                    if tail.len() > 8192 {
                        let cut = tail.len() - 8192;
                        tail.drain(..cut);
                    }
                }
            }
            Err(error) => {
                let _ = child.kill();
                return Err(format!("Gagal membaca keluaran FFmpeg: {error}"));
            }
        }
    }
    if !pending.is_empty() {
        let line = String::from_utf8_lossy(&pending);
        if let Some(percent) = progress_percent_from_line(&line, duration_seconds) {
            on_progress(percent);
        }
        tail.push_str(&line);
    }
    let status = child
        .wait()
        .map_err(|error| format!("Gagal menunggu FFmpeg selesai: {error}"))?;
    if status.success() {
        Ok(())
    } else {
        Err(format!(
            "Render caption gagal. Detail FFmpeg: {}",
            stderr_tail(tail.as_bytes())
        ))
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum CaptionAudioMode {
    /// Salin audio asli apa adanya.
    Copy,
    /// Encode ulang ke AAC (cadangan bila copy ditolak muxer MP4).
    Aac,
    /// Video sumber tidak punya audio.
    None,
}

fn build_caption_burn_args(
    request: &CaptionRenderRequest,
    probe: &CaptionVideoProbe,
    audio_mode: CaptionAudioMode,
) -> Vec<String> {
    // Filter memakai path RELATIF (sub.ass + fonts di workdir) agar aman
    // dari escape path Windows, sama seperti burn-in caption-core.
    let mut filter = "ass=sub.ass:fontsdir=fonts".to_string();
    if probe.width % 2 == 1 || probe.height % 2 == 1 {
        // libx264 yuv420p butuh dimensi genap.
        filter.push_str(",scale=trunc(iw/2)*2:trunc(ih/2)*2");
    }
    let mut args: Vec<String> = vec![
        "-y".into(),
        "-i".into(),
        request.input_path.trim().to_string(),
        "-map".into(),
        "0:v:0".into(),
        "-map".into(),
        "0:a?".into(),
        "-vf".into(),
        filter,
        "-c:v".into(),
        "libx264".into(),
        "-crf".into(),
        "18".into(),
        "-preset".into(),
        "medium".into(),
        "-pix_fmt".into(),
        "yuv420p".into(),
    ];
    match audio_mode {
        CaptionAudioMode::Copy => {
            args.push("-c:a".into());
            args.push("copy".into());
        }
        CaptionAudioMode::Aac => {
            args.push("-c:a".into());
            args.push("aac".into());
            args.push("-b:a".into());
            args.push("192k".into());
        }
        CaptionAudioMode::None => {}
    }
    args.push("-movflags".into());
    args.push("+faststart".into());
    args.push(request.output_path.trim().to_string());
    args
}

/// Render caption burn-in: probe geometri video sumber, buat ASS posisi
/// bebas, bakar dengan FFmpeg/libass + font bundel, audio asli
/// dipertahankan (coba `-c:a copy`, bila gagal ulangi dengan AAC).
/// Blocking; command Tauri menjalankannya di thread terpisah.
/// `on_progress` menerima persen 0..=100 (tidak pernah mundur).
pub fn render_caption_video_inner(
    request: &CaptionRenderRequest,
    on_progress: &mut dyn FnMut(f64),
) -> Result<CaptionRenderResult, String> {
    validate_caption_render_request(request)?;
    let position = caption_position_from_input(
        request.x_percent,
        request.y_percent,
        &request.align,
        request.scale_percent,
    )?;
    let ffmpeg = find_tool("LEMO_FFMPEG", "ffmpeg", "FFmpeg")?;
    let ffprobe = find_tool("LEMO_FFPROBE", "ffprobe", "ffprobe")?;
    let probe = probe_with_ffprobe(&ffprobe, request.input_path.trim())?;
    let switches = CaptionSwitches::from_input(
        request.use_model,
        request.use_animation,
        &request.animation_id,
        &request.box_animation_id,
        request.words_per_caption,
    )?;
    let ass = render_ass_placed_from_words_json(
        &request.words_json,
        &request.preset_id,
        probe.width,
        probe.height,
        Some(position),
        &switches,
    )?;

    let work_dir = WorkDirGuard::new("lemo-caption")?;
    // Menulis sub.ass + fonts/ berisi BUNDLED_FONTS caption-core.
    setup_work_dir(work_dir.path(), &ass)?;

    let mut last_percent = 0.0_f64;
    on_progress(0.0);
    let attempts: &[CaptionAudioMode] = if probe.has_audio {
        &[CaptionAudioMode::Copy, CaptionAudioMode::Aac]
    } else {
        &[CaptionAudioMode::None]
    };
    let mut copy_error: Option<String> = None;
    let mut rendered = false;
    for mode in attempts {
        let args = build_caption_burn_args(request, &probe, *mode);
        let mut report = |percent: f64| {
            if percent > last_percent {
                last_percent = percent;
                on_progress(percent);
            }
        };
        match run_ffmpeg_burn(
            &ffmpeg,
            &args,
            work_dir.path(),
            probe.duration_seconds,
            &mut report,
        ) {
            Ok(()) => {
                rendered = true;
                break;
            }
            Err(error) => {
                // Hapus hasil setengah jadi sebelum mencoba lagi / menyerah.
                let _ = std::fs::remove_file(request.output_path.trim());
                if *mode == CaptionAudioMode::Copy {
                    copy_error = Some(error);
                } else if let Some(copy_error) = copy_error.take() {
                    return Err(format!(
                        "{error} (Percobaan menyalin audio asli juga gagal: {copy_error})"
                    ));
                } else {
                    return Err(error);
                }
            }
        }
    }
    if !rendered {
        return Err(copy_error.unwrap_or_else(|| "Render caption gagal.".to_string()));
    }

    let output_probe = probe_with_ffprobe(&ffprobe, request.output_path.trim())?;
    if last_percent < 100.0 {
        on_progress(100.0);
    }
    Ok(CaptionRenderResult {
        ok: true,
        output_path: request.output_path.trim().to_string(),
        duration_seconds: output_probe.duration_seconds,
        width: output_probe.width,
        height: output_probe.height,
        has_audio: output_probe.has_audio,
    })
}

fn open_folder(folder: &Path) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    let program = "explorer.exe";
    #[cfg(target_os = "macos")]
    let program = "open";
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    let program = "xdg-open";
    Command::new(program)
        .arg(folder)
        .spawn()
        .map_err(|error| {
            format!(
                "Gagal membuka folder {}: {error}",
                folder.display()
            )
        })?;
    Ok(())
}

fn open_caption_output_folder_inner(output_path: &str) -> Result<(), String> {
    let output_path = output_path.trim();
    if output_path.is_empty() {
        return Err("Path file hasil belum dipilih.".to_string());
    }
    let folder: PathBuf = match Path::new(output_path).parent() {
        Some(parent) if !parent.as_os_str().is_empty() => parent.to_path_buf(),
        _ => PathBuf::from("."),
    };
    if !folder.is_dir() {
        return Err(format!("Folder hasil tidak ditemukan: {}", folder.display()));
    }
    open_folder(&folder)
}

/// Probe video untuk alur Caption.
/// Frontend: `invoke('probe_caption_video', { path })`.
#[tauri::command]
pub async fn probe_caption_video(path: String) -> Result<CaptionVideoProbe, String> {
    tauri::async_runtime::spawn_blocking(move || probe_caption_video_inner(&path))
        .await
        .map_err(|error| format!("Probe video berhenti tidak wajar: {error}"))?
}

/// ASS caption dengan posisi bebas (x/y persen, align kiri/tengah/kanan,
/// skala font persen) untuk preview/render.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub fn render_caption_ass_placed(
    words_json: String,
    preset_id: String,
    width: u32,
    height: u32,
    x_percent: f64,
    y_percent: f64,
    align: String,
    scale_percent: f64,
    use_model: bool,
    use_animation: bool,
    animation_id: String,
    box_animation_id: String,
    words_per_caption: Option<u8>,
) -> Result<String, String> {
    let position = caption_position_from_input(x_percent, y_percent, &align, scale_percent)?;
    let switches = CaptionSwitches::from_input(
        use_model,
        use_animation,
        &animation_id,
        &box_animation_id,
        words_per_caption,
    )?;
    render_ass_placed_from_words_json(
        &words_json,
        &preset_id,
        width,
        height,
        Some(position),
        &switches,
    )
}

/// Render video hasil caption burn-in. Progress dikirim lewat event
/// `caption-render-progress` (payload `{ percent }`).
/// Frontend: `invoke('render_caption_video', { request })`.
#[tauri::command]
pub async fn render_caption_video(
    app: tauri::AppHandle,
    request: CaptionRenderRequest,
) -> Result<CaptionRenderResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut emit = |percent: f64| {
            if let Err(error) = app.emit(
                CAPTION_RENDER_PROGRESS_EVENT,
                CaptionRenderProgress { percent },
            ) {
                eprintln!("Tidak bisa mengirim progress render caption ke UI: {error}");
            }
        };
        render_caption_video_inner(&request, &mut emit)
    })
    .await
    .map_err(|error| format!("Proses render caption berhenti tidak wajar: {error}"))?
}

/// Buka folder induk file hasil render caption di file manager.
#[tauri::command]
pub fn open_caption_output_folder(output_path: String) -> Result<(), String> {
    open_caption_output_folder_inner(&output_path)
}

#[cfg(test)]
mod tests {
    use super::{
        caption_position_from_input, list_text_animation_presets, parse_ffmpeg_time_seconds,
        parse_frame_rate, preset_summaries, probe_caption_video_inner,
        progress_percent_from_line, render_ass_from_words_json,
        render_ass_placed_from_words_json, render_caption_video_inner,
        render_text_animation_from_input, validate_caption_render_request, CaptionRenderRequest,
    };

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
    fn lists_text_animation_presets() {
        let presets = list_text_animation_presets();
        assert_eq!(presets.len(), 15);
        assert!(presets.iter().any(|preset| preset.id == "pop"));
        assert!(presets.iter().any(|preset| preset.id == "highlight-kata"));
    }

    #[test]
    fn renders_text_animation_ass() {
        let ass = render_text_animation_from_input(
            "slide-up",
            "sepatu kotor jadi bersih",
            0,
            3000,
            1080,
            1920,
            None,
            58.0,
        )
        .expect("render succeeds");
        assert!(ass.contains("[Script Info]"));
        assert!(ass.contains("\\move("));
        assert!(ass.contains("sepatu kotor jadi bersih"));
    }

    #[test]
    fn rejects_bad_text_animation_input() {
        let render = |preset: &str, text: &str, duration_ms: u32, width: u32| {
            render_text_animation_from_input(preset, text, 0, duration_ms, width, 1920, None, 58.0)
        };
        assert!(render("tidak-ada", "halo", 3000, 1080).is_err());
        assert!(render("pop", "  ", 3000, 1080).is_err());
        assert!(render("pop", "halo", 100, 1080).is_err());
        assert!(render("pop", "halo", 3000, 0).is_err());
    }

    #[test]
    fn renders_placed_ass_with_free_position() {
        // x 25% dari 1080 = 270, y 70% dari 1920 = 1344, kiri -> \an4,
        // skala 150% -> font preset 96 jadi 144.
        let position = caption_position_from_input(25.0, 70.0, "kiri", 150.0)
            .expect("posisi valid");
        let ass = render_ass_placed_from_words_json(
            WORDS_JSON,
            "kata-tebal-putih",
            1080,
            1920,
            Some(position),
            &super::CaptionSwitches::default(),
        )
        .expect("render placed succeeds");
        assert!(ass.contains("{\\an4\\pos(270,1344)}"), "{ass}");
        let style = ass
            .lines()
            .find(|line| line.starts_with("Style: Default,"))
            .expect("style line");
        assert_eq!(style.split(',').nth(2), Some("144"), "{style}");
    }

    #[test]
    fn saklar_kombinasi_render_ass() {
        let position = caption_position_from_input(45.0, 58.0, "tengah", 100.0).unwrap();
        // Keduanya: kotak merah + mesin tik per kata.
        let switches = super::CaptionSwitches::from_input(true, true, "typewriter", "kotak-memanjang", None).unwrap();
        let ass = render_ass_placed_from_words_json(
            WORDS_JSON, "kata-kotak-merah", 1080, 1920, Some(position), &switches,
        ).unwrap();
        assert!(ass.contains("S|"), "{ass}");
        assert!(ass.contains("SEPATU"), "{ass}");
        // Animasi saja: gaya polos, preset boleh kosong.
        let switches = super::CaptionSwitches::from_input(false, true, "pop", "", None).unwrap();
        let ass = render_ass_placed_from_words_json(
            WORDS_JSON, "", 1080, 1920, Some(position), &switches,
        ).unwrap();
        assert!(ass.contains("sepatu kotor langsung"), "{ass}");
        // Animasi tidak dikenal ditolak; saklar mati tidak peduli id.
        assert!(super::CaptionSwitches::from_input(true, true, "tidak-ada", "", None).is_err());
        assert!(super::CaptionSwitches::from_input(true, false, "tidak-ada", "kotak-diam", None).is_ok());
        // Pilihan 1/2/3 kata menang atas bawaan model (3 kata).
        let render_count = |count: u8| {
            let switches = super::CaptionSwitches::from_input(
                true, false, "", "", Some(count),
            ).unwrap();
            render_ass_placed_from_words_json(
                WORDS_JSON, "stabilo-lime", 1080, 1920, Some(position), &switches,
            ).unwrap()
        };
        let one = render_count(1);
        assert_eq!(one.matches("Dialogue:").count(), 4, "{one}");
        assert!(!one.contains("sepatu kotor"), "{one}");
        let two = render_count(2);
        assert_eq!(two.matches("Dialogue:").count(), 2, "{two}");
        assert!(two.contains("sepatu kotor"), "{two}");
        assert!(!two.contains("kotor langsung"), "{two}");
        let three = render_count(3);
        assert!(three.contains("sepatu kotor langsung"), "{three}");
        assert!(!three.contains("langsung bersih"), "{three}");
        assert!(super::CaptionSwitches::from_input(
            true, false, "", "", Some(8),
        ).is_err());
    }

    #[test]
    fn rejects_bad_placed_position_input() {
        assert!(caption_position_from_input(25.0, 70.0, "atas", 100.0).is_err());
        assert!(caption_position_from_input(25.0, 70.0, "kiri", 49.0).is_err());
        assert!(caption_position_from_input(25.0, 70.0, "kiri", 251.0).is_err());
        assert!(caption_position_from_input(-1.0, 70.0, "kiri", 100.0).is_err());
        assert!(caption_position_from_input(25.0, 101.0, "kanan", 100.0).is_err());
        assert!(caption_position_from_input(90.0, 70.0, "kanan", 250.0).is_ok());
    }

    #[test]
    fn parses_ffmpeg_progress_time() {
        let line = "frame=  120 fps= 30 q=23.0 size= 1024kB time=00:00:04.00 bitrate=...";
        assert_eq!(parse_ffmpeg_time_seconds(line), Some(4.0));
        assert_eq!(progress_percent_from_line(line, 8.0), Some(50.0));
        assert_eq!(
            parse_ffmpeg_time_seconds("time=01:02:03.50"),
            Some(3723.5)
        );
        assert_eq!(parse_ffmpeg_time_seconds("tidak ada waktu"), None);
        assert_eq!(progress_percent_from_line(line, 0.0), None);
    }

    #[test]
    fn parses_frame_rates() {
        assert!((parse_frame_rate("30000/1001") - 29.97).abs() < 0.01);
        assert_eq!(parse_frame_rate("30/1"), 30.0);
        assert_eq!(parse_frame_rate("0/0"), 0.0);
        assert_eq!(parse_frame_rate(""), 0.0);
    }

    fn render_request(input: &str, output: &str) -> CaptionRenderRequest {
        CaptionRenderRequest {
            input_path: input.to_string(),
            output_path: output.to_string(),
            words_json: WORDS_JSON.to_string(),
            preset_id: "kata-tebal-putih".to_string(),
            x_percent: 25.0,
            y_percent: 70.0,
            align: "kiri".to_string(),
            scale_percent: 150.0,
            use_model: true,
            use_animation: false,
            animation_id: String::new(),
            box_animation_id: String::new(),
            words_per_caption: Some(4),
        }
    }

    #[test]
    fn validates_caption_render_request_paths() {
        // Output harus .mp4.
        assert!(
            validate_caption_render_request(&render_request("in.mp4", "out.mov")).is_err()
        );
        // Input dan output tidak boleh sama.
        assert!(
            validate_caption_render_request(&render_request("sama.mp4", "sama.mp4")).is_err()
        );
        // Input tidak ditemukan.
        assert!(validate_caption_render_request(&render_request(
            "tidak-ada-xyz.mp4",
            "hasil.mp4"
        ))
        .is_err());
        // Probe file hilang error bahasa Indonesia tanpa perlu ffprobe.
        let error = probe_caption_video_inner("tidak-ada-xyz.mp4").unwrap_err();
        assert!(error.contains("tidak ditemukan"), "{error}");
    }

    /// Tes nyata burn-in: butuh ffmpeg/ffprobe di PATH (atau env
    /// LEMO_FFMPEG/LEMO_FFPROBE). Jalankan manual:
    /// `cargo test caption_burn_in_end_to_end -- --ignored --nocapture`
    #[test]
    #[ignore = "butuh ffmpeg/ffprobe nyata"]
    fn caption_burn_in_end_to_end() {
        use std::process::Command;

        let dir = std::env::temp_dir().join(format!(
            "lemo-caption-test-{}",
            std::process::id()
        ));
        std::fs::create_dir_all(&dir).expect("buat folder tes");
        let input = dir.join("dummy.mp4");
        let output = dir.join("hasil-caption.mp4");
        let ffmpeg = std::env::var("LEMO_FFMPEG").unwrap_or_else(|_| "ffmpeg".to_string());
        let status = Command::new(&ffmpeg)
            .args([
                "-y",
                "-f",
                "lavfi",
                "-i",
                "color=c=0x204060:s=540x960:r=30:d=3",
                "-f",
                "lavfi",
                "-i",
                "sine=frequency=440:duration=3",
                "-c:v",
                "libx264",
                "-pix_fmt",
                "yuv420p",
                "-c:a",
                "aac",
                "-shortest",
            ])
            .arg(&input)
            .status()
            .expect("jalankan ffmpeg dummy");
        assert!(status.success(), "ffmpeg dummy gagal");

        let probe = probe_caption_video_inner(input.to_str().unwrap()).expect("probe dummy");
        assert_eq!((probe.width, probe.height), (540, 960));
        assert!(probe.has_audio);
        assert!((probe.duration_seconds - 3.0).abs() < 0.5, "{probe:?}");
        assert!((probe.fps - 30.0).abs() < 0.1, "{probe:?}");

        let request = render_request(input.to_str().unwrap(), output.to_str().unwrap());
        let mut percents: Vec<f64> = Vec::new();
        let result = render_caption_video_inner(&request, &mut |percent| {
            percents.push(percent);
        })
        .expect("render burn-in");
        println!("hasil burn-in: {result:?}");
        println!("progress: {percents:?}");
        println!("file hasil: {}", output.display());
        assert!(result.ok);
        assert_eq!((result.width, result.height), (540, 960));
        assert!(result.has_audio, "audio asli harus dipertahankan");
        assert!((result.duration_seconds - 3.0).abs() < 0.5);
        assert_eq!(percents.first(), Some(&0.0));
        assert_eq!(percents.last(), Some(&100.0));
        assert!(
            std::fs::metadata(&output).expect("metadata hasil").len() > 0,
            "file hasil tidak boleh kosong"
        );

        // Audio yang tidak bisa di-copy ke MP4 (vorbis di mkv) harus
        // otomatis diulang dengan encode AAC, bukan gagal total.
        let input_vorbis = dir.join("dummy-vorbis.mkv");
        let output_vorbis = dir.join("hasil-vorbis.mp4");
        let status = Command::new(&ffmpeg)
            .args([
                "-y",
                "-f",
                "lavfi",
                "-i",
                "color=c=0x204060:s=540x960:r=30:d=3",
                "-f",
                "lavfi",
                "-i",
                "sine=frequency=440:duration=3",
                "-c:v",
                "libx264",
                "-pix_fmt",
                "yuv420p",
                "-c:a",
                "libvorbis",
                "-shortest",
            ])
            .arg(&input_vorbis)
            .status()
            .expect("jalankan ffmpeg dummy vorbis");
        assert!(status.success(), "ffmpeg dummy vorbis gagal");
        let request = render_request(
            input_vorbis.to_str().unwrap(),
            output_vorbis.to_str().unwrap(),
        );
        let result = render_caption_video_inner(&request, &mut |_| {})
            .expect("render vorbis harus berhasil lewat retry AAC");
        println!("hasil retry AAC: {result:?}");
        assert!(result.ok && result.has_audio);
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
