//! Potong Video: render garis waktu hasil potongan (trim, kecepatan,
//! volume, transisi antar bagian) jadi satu MP4 vertikal 1080x1920,
//! atau audio gabungannya saja (WAV) untuk transkrip Whisper.
//!
//! Tiap bagian adalah rentang [start, end) dari file sumbernya, diputar
//! dengan `speed` (durasi efektif = rentang / speed) dan `volume`.
//! Transisi `transition_after` adalah overlap ke bagian berikutnya
//! (xfade video + acrossfade audio; "none" = potong langsung concat),
//! pemetaan jenisnya sama dengan modul Sambung Klip (`transitions`).
//!
//! Normalisasi sama seperti Sambung Klip: crop-fill 1080x1920, fps 30,
//! yuv420p; audio 44100 Hz stereo, bagian tanpa audio diberi anullsrc.
//! FFmpeg/ffprobe dari env `LEMO_FFMPEG` / `LEMO_FFPROBE`, lalu PATH.
//! Semua pesan error bahasa Indonesia.

use serde::{Deserialize, Serialize};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

pub const OUTPUT_WIDTH: u32 = 1080;
pub const OUTPUT_HEIGHT: u32 = 1920;
pub const OUTPUT_FPS: u32 = 30;
pub const OUTPUT_SAMPLE_RATE: u32 = 44100;
const MAX_SEGMENTS: usize = 50;
const MIN_SEGMENT_SECONDS: f64 = 0.1;
const MIN_SPEED: f64 = 0.25;
const MAX_SPEED: f64 = 4.0;
const MAX_VOLUME: f64 = 2.0;
const MIN_TRANSITION_SECONDS: f64 = 0.1;
const MAX_TRANSITION_SECONDS: f64 = 5.0;

pub const TRANSITION_KINDS: [&str; 7] = [
    "none", "fade", "slide", "zoom", "whip", "glitch", "blur",
];

fn xfade_name(kind: &str) -> Option<&'static str> {
    match kind {
        "fade" => Some("fade"),
        "slide" => Some("slideleft"),
        "zoom" => Some("zoomin"),
        "whip" => Some("smoothleft"),
        "glitch" => Some("pixelize"),
        "blur" => Some("hblur"),
        _ => None,
    }
}

/// Satu bagian garis waktu: rentang file sumber + pengaturan putarnya.
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EditorSegment {
    #[serde(default)]
    pub id: String,
    pub source_path: String,
    #[serde(default)]
    pub source_name: String,
    pub start_seconds: f64,
    pub end_seconds: f64,
    #[serde(default = "default_speed")]
    pub speed: f64,
    #[serde(default = "default_volume")]
    pub volume: f64,
    /// Transisi ke bagian berikutnya; diabaikan di bagian terakhir.
    #[serde(default = "default_transition_kind")]
    pub transition_after: String,
    #[serde(default = "default_transition_seconds")]
    pub transition_seconds: f64,
    #[serde(default)]
    pub adjust: VideoAdjust,
}

/// Penyesuaian gambar per klip (tab Video Kerja Satu Lembar).
#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", default)]
pub struct VideoAdjust {
    pub scale_x_percent: f64,
    pub scale_y_percent: f64,
    pub uniform_scale: bool,
    pub position_x_percent: f64,
    pub position_y_percent: f64,
    pub rotation_degrees: f64,
    pub flip_horizontal: bool,
    pub flip_vertical: bool,
    pub crop_left_percent: f64,
    pub crop_right_percent: f64,
    pub crop_top_percent: f64,
    pub crop_bottom_percent: f64,
    pub brightness: f64,
    pub contrast: f64,
    pub saturation: f64,
    pub sharpness: f64,
}

impl Default for VideoAdjust {
    fn default() -> Self {
        Self {
            scale_x_percent: 100.0,
            scale_y_percent: 100.0,
            uniform_scale: true,
            position_x_percent: 0.0,
            position_y_percent: 0.0,
            rotation_degrees: 0.0,
            flip_horizontal: false,
            flip_vertical: false,
            crop_left_percent: 0.0,
            crop_right_percent: 0.0,
            crop_top_percent: 0.0,
            crop_bottom_percent: 0.0,
            brightness: 0.0,
            contrast: 0.0,
            saturation: 0.0,
            sharpness: 0.0,
        }
    }
}

impl VideoAdjust {
    pub fn normalized(mut self) -> Self {
        let clamp = |v: f64, lo: f64, hi: f64, fallback: f64| {
            if v.is_finite() { v.clamp(lo, hi) } else { fallback }
        };
        self.scale_x_percent = clamp(self.scale_x_percent, 10.0, 300.0, 100.0);
        self.scale_y_percent = if self.uniform_scale {
            self.scale_x_percent
        } else {
            clamp(self.scale_y_percent, 10.0, 300.0, 100.0)
        };
        self.position_x_percent = clamp(self.position_x_percent, -50.0, 50.0, 0.0);
        self.position_y_percent = clamp(self.position_y_percent, -50.0, 50.0, 0.0);
        self.rotation_degrees = clamp(self.rotation_degrees, -180.0, 180.0, 0.0);
        self.crop_left_percent = clamp(self.crop_left_percent, 0.0, 45.0, 0.0);
        self.crop_right_percent = clamp(self.crop_right_percent, 0.0, 45.0, 0.0);
        self.crop_top_percent = clamp(self.crop_top_percent, 0.0, 45.0, 0.0);
        self.crop_bottom_percent = clamp(self.crop_bottom_percent, 0.0, 45.0, 0.0);
        if self.crop_left_percent + self.crop_right_percent > 90.0 {
            self.crop_right_percent = 90.0 - self.crop_left_percent;
        }
        if self.crop_top_percent + self.crop_bottom_percent > 90.0 {
            self.crop_bottom_percent = 90.0 - self.crop_top_percent;
        }
        self.brightness = clamp(self.brightness, -100.0, 100.0, 0.0);
        self.contrast = clamp(self.contrast, -100.0, 100.0, 0.0);
        self.saturation = clamp(self.saturation, -100.0, 100.0, 0.0);
        self.sharpness = clamp(self.sharpness, -100.0, 100.0, 0.0);
        self
    }

    fn validate(&self, label: usize) -> Result<(), String> {
        let values = [
            self.scale_x_percent, self.scale_y_percent,
            self.position_x_percent, self.position_y_percent,
            self.rotation_degrees, self.crop_left_percent,
            self.crop_right_percent, self.crop_top_percent,
            self.crop_bottom_percent, self.brightness, self.contrast,
            self.saturation, self.sharpness,
        ];
        if values.iter().any(|v| !v.is_finite()) {
            return Err(format!("Penyesuaian video bagian {label} tidak valid."));
        }
        Ok(())
    }

    /// Filter gambar sebelum normalisasi 1080x1920: crop, cermin,
    /// putar, warna, tajam. Transform skala/posisi sesudah canvas.
    fn source_filters(&self) -> String {
        let a = self.normalized();
        let mut filters = Vec::new();
        if a.crop_left_percent + a.crop_right_percent > 0.0
            || a.crop_top_percent + a.crop_bottom_percent > 0.0
        {
            filters.push(format!(
                "crop=w=trunc(iw*{}):h=trunc(ih*{}):x=trunc(iw*{}):y=trunc(ih*{})",
                fmt_graph((100.0 - a.crop_left_percent - a.crop_right_percent) / 100.0),
                fmt_graph((100.0 - a.crop_top_percent - a.crop_bottom_percent) / 100.0),
                fmt_graph(a.crop_left_percent / 100.0),
                fmt_graph(a.crop_top_percent / 100.0),
            ));
        }
        if a.flip_horizontal { filters.push("hflip".to_string()); }
        if a.flip_vertical { filters.push("vflip".to_string()); }
        if a.rotation_degrees.abs() > 0.001 {
            let radians = a.rotation_degrees.to_radians();
            filters.push(format!(
                "rotate={}:ow=rotw({}):oh=roth({}):fillcolor=black",
                fmt_graph(radians), fmt_graph(radians), fmt_graph(radians)
            ));
        }
        if a.brightness.abs() > 0.001 || a.contrast.abs() > 0.001 || a.saturation.abs() > 0.001 {
            filters.push(format!(
                "eq=brightness={}:contrast={}:saturation={}",
                fmt_graph(a.brightness / 200.0),
                fmt_graph((1.0 + a.contrast / 100.0).max(0.0)),
                fmt_graph((1.0 + a.saturation / 100.0).max(0.0)),
            ));
        }
        if a.sharpness.abs() > 0.001 {
            filters.push(format!(
                "unsharp=5:5:{}:5:5:0",
                fmt_graph((a.sharpness / 50.0).clamp(-2.0, 2.0))
            ));
        }
        if filters.is_empty() { String::new() } else { format!("{},", filters.join(",")) }
    }

    /// Skala + posisi di canvas keluaran, latar hitam, hasil tetap
    /// tepat 1080x1920 untuk concat/xfade/caption.
    fn canvas_filters(&self) -> String {
        let a = self.normalized();
        if (a.scale_x_percent - 100.0).abs() < 0.001
            && (a.scale_y_percent - 100.0).abs() < 0.001
            && a.position_x_percent.abs() < 0.001
            && a.position_y_percent.abs() < 0.001
        {
            return String::new();
        }
        let width = ((OUTPUT_WIDTH as f64 * a.scale_x_percent / 100.0) / 2.0).round() * 2.0;
        let height = ((OUTPUT_HEIGHT as f64 * a.scale_y_percent / 100.0) / 2.0).round() * 2.0;
        // Pad cukup besar untuk offset positif/negatif, lalu crop
        // jendela keluaran dari tengah pad yang digeser berlawanan.
        format!(
            "scale={}:{},pad=w=max(iw\\,{})+{}:h=max(ih\\,{})+{}:x=(ow-iw)/2:y=(oh-ih)/2:color=black,crop={OUTPUT_WIDTH}:{OUTPUT_HEIGHT}:x=(iw-{OUTPUT_WIDTH})/2-{}:y=(ih-{OUTPUT_HEIGHT})/2-{},",
            width as u32,
            height as u32,
            OUTPUT_WIDTH,
            OUTPUT_WIDTH,
            OUTPUT_HEIGHT,
            OUTPUT_HEIGHT,
            fmt_graph(OUTPUT_WIDTH as f64 * a.position_x_percent / 100.0),
            fmt_graph(OUTPUT_HEIGHT as f64 * a.position_y_percent / 100.0),
        )
    }
}

fn default_speed() -> f64 {
    1.0
}
fn default_volume() -> f64 {
    1.0
}
fn default_transition_kind() -> String {
    "none".to_string()
}
fn default_transition_seconds() -> f64 {
    0.5
}

impl EditorSegment {
    /// Durasi bagian ini di garis waktu hasil (setelah kecepatan).
    pub fn effective_seconds(&self) -> f64 {
        (self.end_seconds - self.start_seconds).max(0.0) / self.speed
    }

    fn transition(&self) -> Option<(&'static str, f64)> {
        let kind = self.transition_after.trim().to_ascii_lowercase();
        xfade_name(&kind).map(|name| (name, self.transition_seconds))
    }
}

/// Total durasi hasil: jumlah bagian efektif dikurangi overlap transisi.
pub fn timeline_duration(segments: &[EditorSegment]) -> f64 {
    let mut total: f64 = segments.iter().map(|s| s.effective_seconds()).sum();
    for segment in segments.iter().take(segments.len().saturating_sub(1)) {
        if let Some((_, seconds)) = segment.transition() {
            total -= seconds;
        }
    }
    total.max(0.0)
}


/// Pengaturan jalur Suara bawaan: bisu / hapus / volume (0..1)
/// sebagai pengali volume suara bawaan semua bagian.
#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeAudioSettings {
    #[serde(default)]
    pub muted: bool,
    #[serde(default)]
    pub removed: bool,
    #[serde(default = "default_volume")]
    pub volume: f64,
}

impl Default for NativeAudioSettings {
    fn default() -> Self {
        Self { muted: false, removed: false, volume: 1.0 }
    }
}

impl NativeAudioSettings {
    pub fn gain(&self) -> f64 {
        if self.muted || self.removed { 0.0 } else { self.volume.clamp(0.0, 1.0) }
    }
    pub fn validate(&self) -> Result<(), String> {
        if !self.volume.is_finite() || !(0.0..=1.0).contains(&self.volume) {
            return Err("Volume suara bawaan harus antara 0% dan 100%.".to_string());
        }
        Ok(())
    }
    /// Salinan bagian dengan gain suara bawaan diterapkan ke volumenya.
    pub fn apply(&self, segments: &[EditorSegment]) -> Vec<EditorSegment> {
        let gain = self.gain();
        segments.iter().map(|segment| {
            let mut next = segment.clone();
            next.volume *= gain;
            next
        }).collect()
    }
}

/// Klip jalur tambahan (multi timeline): video overlay, teks, musik,
/// atau voice over yang diletakkan pada posisi garis waktu utama.
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtraClip {
    #[serde(default)]
    pub id: String,
    /// "video" | "teks" | "musik" | "voiceover"
    pub kind: String,
    #[serde(default)]
    pub source_path: String,
    #[serde(default)]
    pub source_name: String,
    /// Posisi mulai di garis waktu hasil (detik).
    #[serde(default)]
    pub start_at_seconds: f64,
    /// Rentang sumber untuk video/musik.
    #[serde(default)]
    pub start_seconds: f64,
    #[serde(default)]
    pub end_seconds: f64,
    #[serde(default = "default_speed")]
    pub speed: f64,
    #[serde(default = "default_volume")]
    pub volume: f64,
    /// Isi teks untuk kind "teks"; end_seconds = durasi tampil.
    #[serde(default)]
    pub text: String,
}

impl ExtraClip {
    pub fn effective_seconds(&self) -> f64 {
        if self.kind == "teks" {
            self.end_seconds.max(0.0)
        } else {
            (self.end_seconds - self.start_seconds).max(0.0) / self.speed.max(0.01)
        }
    }
    pub fn end_at_seconds(&self) -> f64 {
        self.start_at_seconds + self.effective_seconds()
    }
}

const MAX_EXTRA_CLIPS: usize = 30;

/// Cover klip pertama: frame video pilihan atau gambar unggahan,
/// ditempel hanya pada frame pertama hasil render + teks cover.
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CoverSettings {
    /// "frame" | "image"
    pub source: String,
    pub source_path: String,
    #[serde(default)]
    pub source_name: String,
    #[serde(default)]
    pub frame_seconds: f64,
    #[serde(default)]
    pub text: String,
}

impl CoverSettings {
    pub fn validate(&self) -> Result<(), String> {
        if !["frame", "image"].contains(&self.source.as_str()) {
            return Err("Jenis cover tidak dikenal. Pilih frame saat ini atau gambar.".to_string());
        }
        if !Path::new(&self.source_path).is_file() {
            return Err(format!("File cover tidak ditemukan: {}", self.source_path));
        }
        if !self.frame_seconds.is_finite() || self.frame_seconds < 0.0 {
            return Err("Waktu frame cover tidak valid.".to_string());
        }
        if self.text.chars().count() > 80 {
            return Err("Teks cover maksimal 80 karakter.".to_string());
        }
        Ok(())
    }
}

/// Tempel cover sesudah keluaran timeline/caption: input cover adalah
/// input FFmpeg terakhir (`input_index`), overlay + teks hanya frame 0.
pub fn append_cover_filter(graph: &str, cover: &CoverSettings, input_index: usize) -> String {
    let base = graph.replace("[vout]", "[vprecover]");
    let stream = if cover.source == "frame" {
        format!(
            "[{input_index}:v]trim=start={}:end={},setpts=PTS-STARTPTS,\
             scale={OUTPUT_WIDTH}:{OUTPUT_HEIGHT}:force_original_aspect_ratio=increase,\
             crop={OUTPUT_WIDTH}:{OUTPUT_HEIGHT},setsar=1,fps={OUTPUT_FPS},format=yuv420p[coverimg]",
            fmt_graph(cover.frame_seconds),
            fmt_graph(cover.frame_seconds + 0.1),
        )
    } else {
        format!(
            "[{input_index}:v]scale={OUTPUT_WIDTH}:{OUTPUT_HEIGHT}:\
             force_original_aspect_ratio=increase,crop={OUTPUT_WIDTH}:{OUTPUT_HEIGHT},\
             setsar=1,fps={OUTPUT_FPS},format=yuv420p[coverimg]"
        )
    };
    let overlay = "[vprecover][coverimg]overlay=0:0:enable='eq(n,0)':eof_action=pass[coverbase]"
        .to_string();
    let text = cover.text.trim();
    let finish = if text.is_empty() {
        "[coverbase]null[vout]".to_string()
    } else {
        let fontsize = if text.chars().count() > 42 {
            48
        } else if text.chars().count() > 24 {
            60
        } else {
            76
        };
        format!(
            "[coverbase]drawtext=text='{}':fontsize={fontsize}:fontcolor=white:\
             box=1:boxcolor=black@0.55:boxborderw=22:x=(w-text_w)/2:y=h*0.12:\
             enable='eq(n,0)'[vout]",
            escape_drawtext(text)
        )
    };
    format!("{base};{stream};{overlay};{finish}")
}

pub fn validate_extra_clips(extras: &[ExtraClip]) -> Result<(), String> {
    if extras.len() > MAX_EXTRA_CLIPS {
        return Err(format!("Maksimal {MAX_EXTRA_CLIPS} klip jalur tambahan sekali render."));
    }
    for (index, clip) in extras.iter().enumerate() {
        let label = index + 1;
        if !["video", "teks", "musik", "voiceover"].contains(&clip.kind.as_str()) {
            return Err(format!("Jenis jalur tambahan {label} tidak dikenal: {}.", clip.kind));
        }
        if !clip.start_at_seconds.is_finite() || clip.start_at_seconds < 0.0 {
            return Err(format!("Posisi klip tambahan {label} tidak valid."));
        }
        if clip.effective_seconds() < MIN_SEGMENT_SECONDS {
            return Err(format!("Klip tambahan {label} terlalu pendek."));
        }
        if clip.kind == "teks" {
            if clip.text.trim().is_empty() {
                return Err(format!("Teks jalur tambahan {label} masih kosong."));
            }
            if clip.text.chars().count() > 120 {
                return Err(format!("Teks jalur tambahan {label} maksimal 120 karakter."));
            }
        } else {
            if !Path::new(&clip.source_path).is_file() {
                return Err(format!("File klip tambahan {label} tidak ditemukan: {}", clip.source_path));
            }
            if !(MIN_SPEED..=MAX_SPEED).contains(&clip.speed) {
                return Err(format!("Kecepatan klip tambahan {label} tidak valid."));
            }
            if !clip.volume.is_finite() || !(0.0..=MAX_VOLUME).contains(&clip.volume) {
                return Err(format!("Volume klip tambahan {label} tidak valid."));
            }
        }
    }
    Ok(())
}

fn escape_drawtext(text: &str) -> String {
    text.chars().take(120).collect::<String>()
        .replace('\\', "\\\\").replace(':', "\\:").replace('\'', "\\'")
        .replace('%', "\\%").replace('\n', " ")
}

/// Filtergraph multi jalur: graph utama + overlay video, drawtext,
/// musik dicampur. Input: segmen utama lalu klip media tambahan
/// (video/musik) berurutan; teks tanpa input.
pub fn build_multitrack_filtergraph(
    segments: &[EditorSegment],
    sources: &[SourceInfo],
    extras: &[ExtraClip],
    extra_sources: &[SourceInfo],
) -> String {
    let base = build_filtergraph(segments, sources)
        .replace("[vout]", "[vbase]").replace("[aout]", "[abase]");
    let mut parts = vec![base];
    let total = extras.iter().map(|c| c.end_at_seconds())
        .fold(timeline_duration(segments), f64::max);
    let mut current_video = "vbase".to_string();
    let mut current_audio = "abase".to_string();
    let mut media_index = 0usize;
    for (index, clip) in extras.iter().enumerate() {
        let start = clip.start_at_seconds;
        let end = clip.end_at_seconds();
        match clip.kind.as_str() {
            "video" => {
                let input = segments.len() + media_index;
                let source = extra_sources.get(media_index).copied()
                    .unwrap_or(SourceInfo { duration_seconds: 0.0, has_audio: false });
                media_index += 1;
                parts.push(format!(
                    "[{input}:v]trim=start={}:end={},setpts=(PTS-STARTPTS)/{}+{}/TB,\
                     scale={OUTPUT_WIDTH}:{OUTPUT_HEIGHT}:force_original_aspect_ratio=increase,\
                     crop={OUTPUT_WIDTH}:{OUTPUT_HEIGHT},setsar=1,fps={OUTPUT_FPS},format=yuv420p[ov{index}]",
                    fmt_graph(clip.start_seconds), fmt_graph(clip.end_seconds),
                    fmt_graph(clip.speed), fmt_graph(start)));
                parts.push(format!(
                    "[{current_video}][ov{index}]overlay=0:0:enable='between(t,{},{})':eof_action=pass[vm{index}]",
                    fmt_graph(start), fmt_graph(end)));
                current_video = format!("vm{index}");
                if source.has_audio && clip.volume > 0.0 {
                    parts.push(format!(
                        "[{input}:a]atrim=start={}:end={},asetpts=PTS-STARTPTS,{},volume={},\
                         aresample={OUTPUT_SAMPLE_RATE},aformat=sample_fmts=fltp:sample_rates={OUTPUT_SAMPLE_RATE}:channel_layouts=stereo,\
                         adelay={}|{}[oa{index}]",
                        fmt_graph(clip.start_seconds), fmt_graph(clip.end_seconds),
                        atempo_chain(clip.speed), fmt_graph(clip.volume),
                        (start * 1000.0).round() as i64, (start * 1000.0).round() as i64));
                    parts.push(format!(
                        "[{current_audio}][oa{index}]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[am{index}]"));
                    current_audio = format!("am{index}");
                }
            }
            "musik" | "voiceover" => {
                let input = segments.len() + media_index;
                media_index += 1;
                let label = if clip.kind == "voiceover" { "vo" } else { "mus" };
                parts.push(format!(
                    "[{input}:a]atrim=start={}:end={},asetpts=PTS-STARTPTS,{},volume={},\
                     aresample={OUTPUT_SAMPLE_RATE},aformat=sample_fmts=fltp:sample_rates={OUTPUT_SAMPLE_RATE}:channel_layouts=stereo,\
                     adelay={}|{}[{label}{index}]",
                    fmt_graph(clip.start_seconds), fmt_graph(clip.end_seconds),
                    atempo_chain(clip.speed), fmt_graph(clip.volume),
                    (start * 1000.0).round() as i64, (start * 1000.0).round() as i64));
                parts.push(format!(
                    "[{current_audio}][{label}{index}]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[am{index}]"));
                current_audio = format!("am{index}");
            }
            _ => {
                parts.push(format!(
                    "[{current_video}]drawtext=text='{}':fontsize=64:fontcolor=white:\
                     box=1:boxcolor=black@0.55:boxborderw=18:x=(w-text_w)/2:y=h*0.16:\
                     enable='between(t,{},{})'[vm{index}]",
                    escape_drawtext(clip.text.trim()), fmt_graph(start), fmt_graph(end)));
                current_video = format!("vm{index}");
            }
        }
    }
    // Perpanjang kanvas bila jalur tambahan melewati akhir utama:
    // tpad video + apad audio sampai total, lalu potong persis total.
    parts.push(format!(
        "[{current_video}]tpad=stop_mode=clone:stop_duration={},trim=0:{},setpts=PTS-STARTPTS[vout]",
        fmt_graph((total - timeline_duration(segments)).max(0.0) + 0.1), fmt_graph(total)));
    parts.push(format!(
        "[{current_audio}]apad,atrim=0:{},asetpts=PTS-STARTPTS[aout]", fmt_graph(total)));
    parts.join(";")
}

fn probe_media(ffprobe: &str, path: &str, kind: &str, index: usize) -> Result<SourceInfo, String> {
    let output = Command::new(ffprobe).args([
        "-v", "error", "-show_entries", "stream=codec_type,duration",
        "-show_entries", "format=duration", "-of", "json", path,
    ]).output().map_err(|e| format!("Gagal ffprobe klip tambahan {}: {e}", index + 1))?;
    if !output.status.success() {
        return Err(format!("Klip tambahan {} tidak bisa dibaca ({path}).", index + 1));
    }
    let value: serde_json::Value = serde_json::from_slice(&output.stdout)
        .map_err(|_| format!("Hasil ffprobe klip tambahan {} tidak valid.", index + 1))?;
    let streams = value.get("streams").and_then(|v| v.as_array()).cloned().unwrap_or_default();
    let has_video = streams.iter().any(|st| st.get("codec_type").and_then(|k| k.as_str()) == Some("video"));
    let has_audio = streams.iter().any(|st| st.get("codec_type").and_then(|k| k.as_str()) == Some("audio"));
    if kind == "video" && !has_video {
        return Err(format!("Klip tambahan {} tidak punya aliran video.", index + 1));
    }
    if (kind == "musik" || kind == "voiceover") && !has_audio {
        return Err(format!("Klip audio {} tidak punya aliran audio.", index + 1));
    }
    let duration = value.get("format").and_then(|f| f.get("duration"))
        .and_then(|d| d.as_str()).and_then(|d| d.parse::<f64>().ok())
        .filter(|d| *d > 0.0).unwrap_or(0.0);
    Ok(SourceInfo { duration_seconds: duration, has_audio })
}

/// Aset garis waktu satu file: thumbnail filmstrip + puncak waveform
/// amplitudo asli, di-cache per file (path+ukuran+mtime).
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipAssets {
    pub duration_seconds: f64,
    pub has_audio: bool,
    pub frame_paths: Vec<String>,
    pub peaks: Vec<f64>,
}

fn cache_key(path: &Path) -> String {
    let meta = std::fs::metadata(path).ok();
    let size = meta.as_ref().map(|m| m.len()).unwrap_or(0);
    let mtime = meta.and_then(|m| m.modified().ok())
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_secs()).unwrap_or(0);
    let mut hash: u64 = 0xcbf29ce484222325;
    for byte in format!("{}|{size}|{mtime}", path.display()).bytes() {
        hash ^= byte as u64;
        hash = hash.wrapping_mul(0x100000001b3);
    }
    format!("{hash:016x}")
}

pub fn clip_assets(path: &str, cache_root: &Path) -> Result<ClipAssets, String> {
    let source = Path::new(path.trim());
    if !source.is_file() {
        return Err(format!("File tidak ditemukan: {path}"));
    }
    let ffmpeg = find_tool("LEMO_FFMPEG", "ffmpeg", "FFmpeg")?;
    let ffprobe = find_tool("LEMO_FFPROBE", "ffprobe", "ffprobe")?;
    let info = probe_media(&ffprobe, path, "video", 0)
        .or_else(|_| probe_media(&ffprobe, path, "musik", 0))?;
    if info.duration_seconds <= 0.0 {
        return Err("Durasi file tidak terbaca untuk filmstrip/waveform.".to_string());
    }
    let dir: PathBuf = cache_root.join(cache_key(source));
    std::fs::create_dir_all(&dir).map_err(|e| format!("Folder cache garis waktu gagal dibuat: {e}"))?;
    let peaks_path = dir.join("peaks-v2.json");
    let frame_count = ((info.duration_seconds / 2.0).ceil() as usize).clamp(4, 24);
    let mut frame_paths: Vec<String> = (0..frame_count)
        .map(|i| dir.join(format!("frame-{i:02}.jpg")).to_string_lossy().into_owned()).collect();
    let cached = peaks_path.is_file() && frame_paths.iter().all(|f| Path::new(f).is_file());
    let peaks: Vec<f64> = if cached {
        serde_json::from_str(&std::fs::read_to_string(&peaks_path).unwrap_or_default())
            .unwrap_or_default()
    } else {
        // Filmstrip: frame tersebar merata sepanjang file.
        let fps = frame_count as f64 / info.duration_seconds;
        let pattern = dir.join("frame-%02d.jpg");
        let status = Command::new(&ffmpeg).args([
            "-hide_banner", "-y", "-i", path,
            "-vf", &format!("fps={fps:.4},scale=180:-2"),
            "-frames:v", &frame_count.to_string(), "-q:v", "5", "-start_number", "0",
            &pattern.to_string_lossy(),
        ]).stdout(Stdio::null()).stderr(Stdio::null()).status()
            .map_err(|e| format!("Gagal membuat filmstrip: {e}"))?;
        if !status.success() {
            // File audio murni: tanpa filmstrip, waveform saja.
            frame_paths.clear();
        } else {
            frame_paths.retain(|f| Path::new(f).is_file());
        }
        // Waveform: decode mono 8 kHz, 10 puncak per detik (maks
        // 3600) supaya selaras klip/trim/zoom, bukan 240 untuk
        // seluruh file. Cache peaks-v2 membuang peaks lama yang kasar.
        let peaks = if info.has_audio {
            let output = Command::new(&ffmpeg).args([
                "-hide_banner", "-v", "error", "-i", path,
                "-vn", "-ac", "1", "-ar", "8000", "-f", "s16le", "-",
            ]).output().map_err(|e| format!("Gagal membaca waveform: {e}"))?;
            if output.status.success() {
                let buckets = ((info.duration_seconds * 10.0).ceil() as usize)
                    .clamp(10, 3600);
                compute_peaks(&output.stdout, buckets)
            } else { Vec::new() }
        } else { Vec::new() };
        let _ = std::fs::write(&peaks_path, serde_json::to_string(&peaks).unwrap_or_default());
        peaks
    };
    Ok(ClipAssets {
        duration_seconds: info.duration_seconds,
        has_audio: info.has_audio,
        frame_paths,
        peaks,
    })
}

pub fn compute_peaks(pcm_s16le: &[u8], buckets: usize) -> Vec<f64> {
    let samples = pcm_s16le.len() / 2;
    if samples == 0 || buckets == 0 { return Vec::new(); }
    // Ember persis rata: ember i = sampel [i*samples/buckets,
    // (i+1)*samples/buckets), jadi posisi puncak tidak bergeser.
    let mut peaks = Vec::with_capacity(buckets);
    for bucket in 0..buckets {
        let begin = bucket * samples / buckets;
        let end = ((bucket + 1) * samples / buckets).max(begin + 1).min(samples);
        let mut peak = 0.0_f64;
        for sample in begin..end {
            let value = i16::from_le_bytes([pcm_s16le[sample * 2], pcm_s16le[sample * 2 + 1]]);
            peak = peak.max((value as f64 / 32768.0).abs());
        }
        peaks.push((peak * 1000.0).round() / 1000.0);
    }
    peaks
}

fn fmt_id(seconds: f64) -> String {
    format!("{seconds:.2}").replace('.', ",")
}

fn fmt_graph(seconds: f64) -> String {
    format!("{seconds:.3}")
}

/// Rantai atempo untuk kecepatan di luar 0,5–2,0 (batas satu atempo
/// di FFmpeg lama; dirantai supaya aman di semua versi).
fn atempo_chain(speed: f64) -> String {
    let mut remaining = speed;
    let mut parts = Vec::new();
    while remaining > 2.0 {
        parts.push("atempo=2.000".to_string());
        remaining /= 2.0;
    }
    while remaining < 0.5 {
        parts.push("atempo=0.500".to_string());
        remaining /= 0.5;
    }
    parts.push(format!("atempo={}", fmt_graph(remaining)));
    parts.join(",")
}

/// Info sumber hasil ffprobe yang dibutuhkan filtergraph.
#[derive(Clone, Copy, Debug)]
pub struct SourceInfo {
    pub duration_seconds: f64,
    pub has_audio: bool,
}

/// Validasi garis waktu sebelum render (tanpa I/O selain cek file).
pub fn validate_segments(segments: &[EditorSegment]) -> Result<(), String> {
    if segments.is_empty() {
        return Err("Garis waktu masih kosong. Masukkan video dulu.".to_string());
    }
    if segments.len() > MAX_SEGMENTS {
        return Err(format!(
            "Maksimal {MAX_SEGMENTS} bagian sekali render (sekarang {}).",
            segments.len()
        ));
    }
    for (index, segment) in segments.iter().enumerate() {
        let label = index + 1;
        if segment.source_path.trim().is_empty() {
            return Err(format!("Bagian {label} belum punya file video."));
        }
        if !Path::new(&segment.source_path).is_file() {
            return Err(format!(
                "File bagian {label} tidak ditemukan: {}",
                segment.source_path
            ));
        }
        if !segment.start_seconds.is_finite() || segment.start_seconds < 0.0 {
            return Err(format!("Awal potongan bagian {label} tidak valid."));
        }
        if !segment.end_seconds.is_finite()
            || segment.end_seconds - segment.start_seconds < MIN_SEGMENT_SECONDS
        {
            return Err(format!(
                "Bagian {label} terlalu pendek (minimal {} detik). Geser trim-nya.",
                fmt_id(MIN_SEGMENT_SECONDS)
            ));
        }
        if !(MIN_SPEED..=MAX_SPEED).contains(&segment.speed) {
            return Err(format!(
                "Kecepatan bagian {label} harus antara {}× dan {}×.",
                fmt_id(MIN_SPEED),
                fmt_id(MAX_SPEED)
            ));
        }
        if !segment.volume.is_finite() || !(0.0..=MAX_VOLUME).contains(&segment.volume) {
            return Err(format!(
                "Volume bagian {label} harus antara 0% dan {}%.",
                (MAX_VOLUME * 100.0) as u32
            ));
        }
        let kind = segment.transition_after.trim().to_ascii_lowercase();
        if !TRANSITION_KINDS.contains(&kind.as_str()) {
            return Err(format!(
                "Jenis transisi {:?} di bagian {label} tidak dikenal. Pilihan: {}.",
                segment.transition_after,
                TRANSITION_KINDS.join(", ")
            ));
        }
        segment.adjust.validate(label)?;
        if kind != "none"
            && !(MIN_TRANSITION_SECONDS..=MAX_TRANSITION_SECONDS)
                .contains(&segment.transition_seconds)
        {
            return Err(format!(
                "Durasi transisi bagian {label} harus antara {} dan {} detik.",
                fmt_id(MIN_TRANSITION_SECONDS),
                fmt_id(MAX_TRANSITION_SECONDS)
            ));
        }
    }
    // Overlap transisi harus lebih pendek dari kedua bagian yang
    // disambungnya, kalau tidak offset xfade jadi mustahil.
    for index in 0..segments.len().saturating_sub(1) {
        if let Some((_, seconds)) = segments[index].transition() {
            let shortest = segments[index]
                .effective_seconds()
                .min(segments[index + 1].effective_seconds());
            if seconds >= shortest {
                return Err(format!(
                    "Transisi setelah bagian {} ({} detik) harus lebih pendek \
                     dari bagian terpendek yang disambungnya ({} detik). \
                     Kecilkan durasi transisinya.",
                    index + 1,
                    fmt_id(seconds),
                    fmt_id(shortest)
                ));
            }
        }
    }
    Ok(())
}

/// Bangun filtergraph FFmpeg lengkap. Fungsi murni (tanpa I/O).
/// `sources.len()` harus sama dengan `segments.len()`; label akhir
/// selalu `[vout]` dan `[aout]`.
pub fn build_filtergraph(segments: &[EditorSegment], sources: &[SourceInfo]) -> String {
    build_filtergraph_mode(segments, sources, false)
}

/// `audio_only` untuk WAV transkrip: filter video tidak dibuat sama
/// sekali (output video tak terhubung membuat FFmpeg menolak graph).
fn build_filtergraph_mode(
    segments: &[EditorSegment],
    sources: &[SourceInfo],
    audio_only: bool,
) -> String {
    let mut parts: Vec<String> = Vec::new();
    for (index, (segment, source)) in segments.iter().zip(sources.iter()).enumerate() {
        let effective = segment.effective_seconds();
        if !audio_only {
            parts.push(format!(
            "[{index}:v]trim=start={}:end={},setpts=(PTS-STARTPTS)/{},\
             {}scale={OUTPUT_WIDTH}:{OUTPUT_HEIGHT}:\
             force_original_aspect_ratio=increase,\
             crop={OUTPUT_WIDTH}:{OUTPUT_HEIGHT},{}setsar=1,fps={OUTPUT_FPS},\
             format=yuv420p,settb=AVTB,setpts=PTS-STARTPTS[v{index}]",
            fmt_graph(segment.start_seconds),
            fmt_graph(segment.end_seconds),
                fmt_graph(segment.speed),
                segment.adjust.source_filters(),
                segment.adjust.canvas_filters(),
            ));
        }
        if source.has_audio {
            parts.push(format!(
                "[{index}:a]atrim=start={}:end={},asetpts=PTS-STARTPTS,{},\
                 volume={},aresample={OUTPUT_SAMPLE_RATE},\
                 aformat=sample_fmts=fltp:sample_rates={OUTPUT_SAMPLE_RATE}:\
                 channel_layouts=stereo,atrim=0:{},asetpts=PTS-STARTPTS[a{index}]",
                fmt_graph(segment.start_seconds),
                fmt_graph(segment.end_seconds),
                atempo_chain(segment.speed),
                fmt_graph(segment.volume),
                fmt_graph(effective),
            ));
        } else {
            parts.push(format!(
                "anullsrc=channel_layout=stereo:sample_rate={OUTPUT_SAMPLE_RATE},\
                 atrim=0:{},asetpts=PTS-STARTPTS,\
                 aformat=sample_fmts=fltp:sample_rates={OUTPUT_SAMPLE_RATE}:\
                 channel_layouts=stereo[a{index}]",
                fmt_graph(effective),
            ));
        }
    }

    if segments.len() == 1 {
        if !audio_only {
            parts.push("[v0]null[vout]".to_string());
        }
        parts.push("[a0]anull[aout]".to_string());
        return parts.join(";");
    }

    let mut current_video = "v0".to_string();
    let mut current_audio = "a0".to_string();
    let mut current_duration = segments[0].effective_seconds();
    for index in 0..segments.len() - 1 {
        let next = index + 1;
        let last = next == segments.len() - 1;
        let out_video = if last {
            "vout".to_string()
        } else {
            format!("vx{next}")
        };
        let out_audio = if last {
            "aout".to_string()
        } else {
            format!("ax{next}")
        };
        match segments[index].transition() {
            None => {
                if !audio_only {
                    parts.push(format!(
                        "[{current_video}][v{next}]concat=n=2:v=1:a=0[{out_video}]"
                    ));
                }
                parts.push(format!(
                    "[{current_audio}][a{next}]concat=n=2:v=0:a=1[{out_audio}]"
                ));
                current_duration += segments[next].effective_seconds();
            }
            Some((name, seconds)) => {
                let offset = current_duration - seconds;
                if !audio_only {
                    parts.push(format!(
                        "[{current_video}][v{next}]xfade=transition={name}:\
                         duration={}:offset={}[{out_video}]",
                        fmt_graph(seconds),
                        fmt_graph(offset)
                    ));
                }
                parts.push(format!(
                    "[{current_audio}][a{next}]acrossfade=d={}:c1=tri:c2=tri[{out_audio}]",
                    fmt_graph(seconds)
                ));
                current_duration += segments[next].effective_seconds() - seconds;
            }
        }
        current_video = out_video;
        current_audio = out_audio;
    }
    parts.join(";")
}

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

fn probe_source(ffprobe: &str, path: &str, index: usize) -> Result<SourceInfo, String> {
    let output = Command::new(ffprobe)
        .args([
            "-v",
            "error",
            "-show_entries",
            "stream=codec_type,duration",
            "-show_entries",
            "format=duration",
            "-of",
            "json",
            path,
        ])
        .output()
        .map_err(|error| {
            format!(
                "Gagal menjalankan ffprobe untuk bagian {}: {error}",
                index + 1
            )
        })?;
    if !output.status.success() {
        return Err(format!(
            "Bagian {} tidak bisa dibaca ({path}). Detail ffprobe: {}",
            index + 1,
            stderr_tail(&output.stderr)
        ));
    }
    let value: serde_json::Value = serde_json::from_slice(&output.stdout).map_err(|_| {
        format!(
            "Bagian {} tidak bisa dibaca ({path}): hasil ffprobe tidak valid.",
            index + 1
        )
    })?;
    let streams = value
        .get("streams")
        .and_then(|streams| streams.as_array())
        .cloned()
        .unwrap_or_default();
    let video = streams
        .iter()
        .find(|stream| stream.get("codec_type").and_then(|kind| kind.as_str()) == Some("video"));
    let Some(video) = video else {
        return Err(format!("Bagian {} tidak punya aliran video: {path}", index + 1));
    };
    let has_audio = streams
        .iter()
        .any(|stream| stream.get("codec_type").and_then(|kind| kind.as_str()) == Some("audio"));
    let parse_duration = |holder: &serde_json::Value| -> Option<f64> {
        holder
            .get("duration")
            .and_then(|duration| duration.as_str())
            .and_then(|duration| duration.parse::<f64>().ok())
            .filter(|duration| *duration > 0.0)
    };
    let duration = parse_duration(video)
        .or_else(|| value.get("format").and_then(parse_duration))
        .ok_or_else(|| {
            format!(
                "Durasi bagian {} tidak terbaca ({path}). File-nya mungkin rusak.",
                index + 1
            )
        })?;
    Ok(SourceInfo {
        duration_seconds: duration,
        has_audio,
    })
}

/// Parse `time=HH:MM:SS.xx` dari statistik stderr FFmpeg.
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

/// Jalankan FFmpeg sambil melaporkan progress persen dari `time=`.
fn run_ffmpeg(
    ffmpeg: &str,
    args: &[String],
    total_seconds: f64,
    on_progress: &mut dyn FnMut(f64),
) -> Result<(), String> {
    run_ffmpeg_in_dir(ffmpeg, args, None, total_seconds, on_progress)
}

/// Seperti run_ffmpeg, tetapi FFmpeg jalan di folder kerja tertentu
/// (filter ass memakai path relatif sub.ass + fontsdir=fonts).
fn run_ffmpeg_in_dir(
    ffmpeg: &str,
    args: &[String],
    work_dir: Option<&Path>,
    total_seconds: f64,
    on_progress: &mut dyn FnMut(f64),
) -> Result<(), String> {
    let mut command = Command::new(ffmpeg);
    command.args(args);
    if let Some(dir) = work_dir {
        command.current_dir(dir);
    }
    let mut child = command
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
    let mut last_percent = 0.0_f64;
    on_progress(0.0);
    loop {
        match stderr.read(&mut buffer) {
            Ok(0) => break,
            Ok(read) => {
                pending.extend_from_slice(&buffer[..read]);
                while let Some(pos) = pending.iter().position(|byte| *byte == b'\r' || *byte == b'\n')
                {
                    let line: Vec<u8> = pending.drain(..=pos).collect();
                    let line = String::from_utf8_lossy(&line);
                    if total_seconds > 0.0 {
                        if let Some(done) = parse_ffmpeg_time_seconds(&line) {
                            let percent = (done / total_seconds * 100.0).clamp(0.0, 100.0);
                            if percent > last_percent {
                                last_percent = percent;
                                on_progress(percent);
                            }
                        }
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
    let status = child
        .wait()
        .map_err(|error| format!("Gagal menunggu FFmpeg selesai: {error}"))?;
    if status.success() {
        on_progress(100.0);
        Ok(())
    } else {
        Err(format!(
            "Render gagal. Detail FFmpeg: {}",
            stderr_tail(tail.as_bytes())
        ))
    }
}

fn probe_and_clamp(
    ffprobe: &str,
    segments: &[EditorSegment],
) -> Result<Vec<SourceInfo>, String> {
    let mut sources = Vec::with_capacity(segments.len());
    for (index, segment) in segments.iter().enumerate() {
        let source = probe_source(ffprobe, &segment.source_path, index)?;
        // Toleransi kecil untuk pembulatan durasi container.
        if segment.end_seconds > source.duration_seconds + 0.25 {
            return Err(format!(
                "Akhir potongan bagian {} ({} detik) melewati durasi file \
                 sumbernya ({} detik). Geser trim-nya.",
                index + 1,
                fmt_id(segment.end_seconds),
                fmt_id(source.duration_seconds)
            ));
        }
        sources.push(source);
    }
    Ok(sources)
}

fn input_args(segments: &[EditorSegment]) -> Vec<String> {
    let mut args: Vec<String> = vec!["-hide_banner".into(), "-y".into()];
    for segment in segments {
        args.push("-i".into());
        args.push(segment.source_path.clone());
    }
    args
}

/// Render garis waktu jadi MP4 vertikal. Blocking.
/// Mengembalikan durasi hasil menurut garis waktu (detik).
pub fn render_timeline_mp4(
    segments: &[EditorSegment],
    output_path: &Path,
    on_progress: &mut dyn FnMut(f64),
) -> Result<f64, String> {
    render_timeline_mp4_extras(segments, &[], &NativeAudioSettings::default(), output_path, on_progress)
}

/// Render multi jalur: utama (suara bawaan x gain jalur Suara
/// bawaan) + overlay video/teks + musik/voice over dicampur.
pub fn render_timeline_mp4_extras(
    segments: &[EditorSegment],
    extras: &[ExtraClip],
    native_audio: &NativeAudioSettings,
    output_path: &Path,
    on_progress: &mut dyn FnMut(f64),
) -> Result<f64, String> {
    render_timeline_mp4_captioned(segments, extras, native_audio, output_path, None, None, on_progress)
}

/// Tempel filter caption ASS sesudah keluaran video timeline:
/// [vout] timeline menjadi [vpre], lalu ass membakar sub.ass
/// (path relatif terhadap folder kerja) menjadi [vout] final.
/// [vout] hanya muncul sekali sebagai label keluaran timeline.
pub fn append_caption_filter(graph: &str) -> String {
    format!(
        "{};[vpre]ass=sub.ass:fontsdir=fonts[vout]",
        graph.replace("[vout]", "[vpre]")
    )
}

/// Render satu lembar: timeline + mix audio + caption terbakar dalam
/// SATU proses FFmpeg (video di-encode sekali, tanpa MP4 sementara).
/// `caption_dir` folder berisi sub.ass + fonts/ (lihat
/// captions::prepare_caption_ass_dir); filter ass ditempel sesudah
/// [vout] timeline. None = tanpa caption.
pub fn render_timeline_mp4_captioned(
    segments: &[EditorSegment],
    extras: &[ExtraClip],
    native_audio: &NativeAudioSettings,
    output_path: &Path,
    caption_dir: Option<&Path>,
    cover: Option<&CoverSettings>,
    on_progress: &mut dyn FnMut(f64),
) -> Result<f64, String> {
    validate_segments(segments)?;
    validate_extra_clips(extras)?;
    native_audio.validate()?;
    if let Some(cover) = cover {
        cover.validate()?;
    }
    let segments = &native_audio.apply(segments);
    if let Some(parent) = output_path.parent() {
        if !parent.as_os_str().is_empty() && !parent.is_dir() {
            return Err(format!("Folder hasil tidak ditemukan: {}", parent.display()));
        }
    }
    for segment in segments {
        if Path::new(&segment.source_path) == output_path {
            return Err("File hasil tidak boleh sama dengan file sumber.".to_string());
        }
    }
    let ffmpeg = find_tool("LEMO_FFMPEG", "ffmpeg", "FFmpeg")?;
    let ffprobe = find_tool("LEMO_FFPROBE", "ffprobe", "ffprobe")?;
    let sources = probe_and_clamp(&ffprobe, segments)?;
    let mut extra_sources = Vec::new();
    for (index, clip) in extras.iter().enumerate() {
        if clip.kind != "teks" {
            extra_sources.push(probe_media(&ffprobe, &clip.source_path, &clip.kind, index)?);
        }
    }
    let graph = if extras.is_empty() {
        build_filtergraph(segments, &sources)
    } else {
        build_multitrack_filtergraph(segments, &sources, extras, &extra_sources)
    };
    let graph = if caption_dir.is_some() {
        append_caption_filter(&graph)
    } else {
        graph
    };
    let graph = if let Some(cover) = cover {
        let cover_input = segments.len()
            + extras.iter().filter(|c| c.kind != "teks").count();
        append_cover_filter(&graph, cover, cover_input)
    } else {
        graph
    };
    let total = extras.iter().map(|c| c.end_at_seconds())
        .fold(timeline_duration(segments), f64::max);
    let mut args = input_args(segments);
    for clip in extras.iter().filter(|c| c.kind != "teks") {
        args.push("-i".into());
        args.push(clip.source_path.clone());
    }
    if let Some(cover) = cover {
        if cover.source == "image" {
            args.push("-loop".into());
            args.push("1".into());
            args.push("-t".into());
            args.push("0.1".into());
        }
        args.push("-i".into());
        args.push(cover.source_path.clone());
    }
    args.extend([
        "-filter_complex".into(),
        graph,
        "-map".into(),
        "[vout]".into(),
        "-map".into(),
        "[aout]".into(),
        "-c:v".into(),
        "libx264".into(),
        "-preset".into(),
        "veryfast".into(),
        "-crf".into(),
        "18".into(),
        "-pix_fmt".into(),
        "yuv420p".into(),
        "-r".into(),
        OUTPUT_FPS.to_string(),
        "-c:a".into(),
        "aac".into(),
        "-b:a".into(),
        "192k".into(),
        "-ar".into(),
        OUTPUT_SAMPLE_RATE.to_string(),
        "-ac".into(),
        "2".into(),
        "-movflags".into(),
        "+faststart".into(),
        output_path.to_string_lossy().into_owned(),
    ]);
    if let Err(error) =
        run_ffmpeg_in_dir(&ffmpeg, &args, caption_dir, total, on_progress)
    {
        let _ = std::fs::remove_file(output_path);
        return Err(error);
    }
    Ok(total)
}

/// Render audio untuk transkrip Whisper (WAV 16 kHz mono).
/// Bila ada klip voice over, yang didengar transkrip adalah VO saja
/// pada posisinya di garis waktu (musik & suara bawaan tidak ikut,
/// supaya kata tidak tercampur). Tanpa VO: suara bawaan hasil
/// potongan dengan gain jalur Suara bawaan. Blocking.
pub fn render_timeline_audio(
    segments: &[EditorSegment],
    extras: &[ExtraClip],
    native_audio: &NativeAudioSettings,
    output_path: &Path,
    on_progress: &mut dyn FnMut(f64),
) -> Result<f64, String> {
    validate_segments(segments)?;
    validate_extra_clips(extras)?;
    native_audio.validate()?;
    if let Some(parent) = output_path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|error| format!("Folder audio sementara gagal dibuat: {error}"))?;
    }
    let ffmpeg = find_tool("LEMO_FFMPEG", "ffmpeg", "FFmpeg")?;
    let ffprobe = find_tool("LEMO_FFPROBE", "ffprobe", "ffprobe")?;
    let voiceovers: Vec<&ExtraClip> = extras.iter()
        .filter(|clip| clip.kind == "voiceover").collect();
    let (graph, total, mut args) = if voiceovers.is_empty() {
        let applied = native_audio.apply(segments);
        let sources = probe_and_clamp(&ffprobe, &applied)?;
        let graph = build_filtergraph_mode(&applied, &sources, true);
        (graph, timeline_duration(segments), input_args(segments))
    } else {
        for (index, clip) in voiceovers.iter().enumerate() {
            probe_media(&ffprobe, &clip.source_path, "voiceover", index)?;
        }
        let total = voiceovers.iter().map(|c| c.end_at_seconds())
            .fold(timeline_duration(segments), f64::max);
        let mut parts = vec![format!(
            "anullsrc=channel_layout=stereo:sample_rate={OUTPUT_SAMPLE_RATE},\
             atrim=0:{},asetpts=PTS-STARTPTS,\
             aformat=sample_fmts=fltp:sample_rates={OUTPUT_SAMPLE_RATE}:\
             channel_layouts=stereo[abase]", fmt_graph(total))];
        let mut current = "abase".to_string();
        for (index, clip) in voiceovers.iter().enumerate() {
            let delay = (clip.start_at_seconds * 1000.0).round() as i64;
            parts.push(format!(
                "[{index}:a]atrim=start={}:end={},asetpts=PTS-STARTPTS,{},volume={},\
                 aresample={OUTPUT_SAMPLE_RATE},\
                 aformat=sample_fmts=fltp:sample_rates={OUTPUT_SAMPLE_RATE}:\
                 channel_layouts=stereo,adelay={delay}|{delay}[vo{index}]",
                fmt_graph(clip.start_seconds), fmt_graph(clip.end_seconds),
                atempo_chain(clip.speed), fmt_graph(clip.volume)));
            parts.push(format!(
                "[{current}][vo{index}]amix=inputs=2:duration=first:\
                 dropout_transition=0:normalize=0[vm{index}]"));
            current = format!("vm{index}");
        }
        parts.push(format!(
            "[{current}]apad,atrim=0:{},asetpts=PTS-STARTPTS[aout]", fmt_graph(total)));
        let mut args: Vec<String> = vec!["-hide_banner".into(), "-y".into()];
        for clip in &voiceovers {
            args.push("-i".into());
            args.push(clip.source_path.clone());
        }
        (parts.join(";"), total, args)
    };
    args.extend([
        "-filter_complex".into(),
        graph,
        "-map".into(),
        "[aout]".into(),
        "-vn".into(),
        "-ac".into(),
        "1".into(),
        "-ar".into(),
        "16000".into(),
        "-c:a".into(),
        "pcm_s16le".into(),
        output_path.to_string_lossy().into_owned(),
    ]);
    if let Err(error) = run_ffmpeg(&ffmpeg, &args, total, on_progress) {
        let _ = std::fs::remove_file(output_path);
        return Err(error);
    }
    Ok(total)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn segment(start: f64, end: f64, speed: f64, transition: &str, seconds: f64) -> EditorSegment {
        EditorSegment {
            id: String::new(),
            source_path: "sumber.mp4".to_string(),
            source_name: String::new(),
            start_seconds: start,
            end_seconds: end,
            speed,
            volume: 1.0,
            transition_after: transition.to_string(),
            transition_seconds: seconds,
            adjust: VideoAdjust::default(),
        }
    }

    fn source(has_audio: bool) -> SourceInfo {
        SourceInfo {
            duration_seconds: 60.0,
            has_audio,
        }
    }

    #[test]
    fn effective_duration_follows_speed_and_transition_overlap() {
        // 8 dtk @2x = 4, 6 dtk @1x = 6, fade overlap 0,5 -> total 9,5.
        let segments = [
            segment(0.0, 8.0, 2.0, "fade", 0.5),
            segment(2.0, 8.0, 1.0, "none", 0.5),
        ];
        assert!((segments[0].effective_seconds() - 4.0).abs() < 1e-9);
        assert!((timeline_duration(&segments) - 9.5).abs() < 1e-9);
    }

    #[test]
    fn filtergraph_trim_speed_volume_and_offset() {
        let mut first = segment(1.0, 9.0, 2.0, "fade", 0.5);
        first.volume = 0.5;
        let segments = [first, segment(0.0, 6.0, 0.5, "none", 0.5)];
        let graph = build_filtergraph(&segments, &[source(true), source(false)]);
        assert!(graph.contains("trim=start=1.000:end=9.000,setpts=(PTS-STARTPTS)/2.000"));
        assert!(graph.contains("atrim=start=1.000:end=9.000"));
        assert!(graph.contains("atempo=2.000,volume=0.500"));
        // Bagian tanpa audio: anullsrc sepanjang efektifnya (6/0,5=12).
        assert!(graph.contains("anullsrc=channel_layout=stereo:sample_rate=44100,atrim=0:12.000"));
        // Offset xfade = efektif pertama (4) - overlap (0,5) = 3,5.
        assert!(graph.contains("xfade=transition=fade:duration=0.500:offset=3.500"));
        assert!(graph.contains("[vout]") && graph.contains("[aout]"));
    }

    #[test]
    fn filtergraph_single_segment_and_concat() {
        let single = [segment(0.0, 5.0, 1.0, "fade", 0.5)];
        let graph = build_filtergraph(&single, &[source(true)]);
        assert!(graph.contains("[v0]null[vout]"));
        assert!(graph.contains("[a0]anull[aout]"));
        assert!(!graph.contains("xfade"));

        let pair = [
            segment(0.0, 5.0, 1.0, "none", 0.5),
            segment(0.0, 5.0, 1.0, "none", 0.5),
        ];
        let graph = build_filtergraph(&pair, &[source(true), source(true)]);
        assert!(graph.contains("concat=n=2:v=1:a=0[vout]"));
        assert!(!graph.contains("xfade"));
    }

    #[test]
    fn filtergraph_video_adjust_transform_crop_color() {
        let mut seg = segment(0.0, 5.0, 1.5, "none", 0.5);
        seg.adjust = VideoAdjust {
            scale_x_percent: 80.0,
            scale_y_percent: 120.0,
            uniform_scale: false,
            position_x_percent: 10.0,
            position_y_percent: -5.0,
            rotation_degrees: 90.0,
            flip_horizontal: true,
            crop_left_percent: 10.0,
            crop_top_percent: 5.0,
            brightness: 20.0,
            contrast: 10.0,
            saturation: -20.0,
            sharpness: 50.0,
            ..VideoAdjust::default()
        };
        let graph = build_filtergraph(&[seg], &[source(true)]);
        assert!(graph.contains("crop=w=trunc(iw*0.900)"), "{graph}");
        assert!(graph.contains("hflip,rotate=1.571"), "{graph}");
        assert!(graph.contains("eq=brightness=0.100:contrast=1.100:saturation=0.800"), "{graph}");
        assert!(graph.contains("unsharp=5:5:1.000"), "{graph}");
        assert!(graph.contains("scale=864:2304,pad="), "{graph}");
        assert!(graph.contains("crop=1080:1920:x=(iw-1080)/2-108.000"), "{graph}");
    }

    #[test]
    fn audio_only_graph_has_no_video_filters() {
        let segments = [
            segment(0.0, 4.0, 1.0, "fade", 0.5),
            segment(0.0, 4.0, 1.0, "none", 0.5),
        ];
        let graph = build_filtergraph_mode(&segments, &[source(true), source(true)], true);
        assert!(!graph.contains("xfade"), "tanpa video: {graph}");
        assert!(!graph.contains("[vout]"));
        assert!(graph.contains("acrossfade"));
        assert!(graph.contains("[aout]"));
    }

    #[test]
    fn atempo_chains_outside_half_to_double() {
        assert_eq!(atempo_chain(1.0), "atempo=1.000");
        assert_eq!(atempo_chain(4.0), "atempo=2.000,atempo=2.000");
        assert_eq!(atempo_chain(0.25), "atempo=0.500,atempo=0.500");
    }

    #[test]
    fn validation_rejects_bad_ranges() {
        assert!(validate_segments(&[]).is_err());
        let mut bad = segment(5.0, 5.05, 1.0, "none", 0.5);
        bad.source_path = std::env::current_exe()
            .unwrap()
            .to_string_lossy()
            .into_owned();
        assert!(validate_segments(&[bad.clone()]).is_err(), "terlalu pendek");
        bad.end_seconds = 9.0;
        bad.speed = 9.0;
        assert!(validate_segments(&[bad.clone()]).is_err(), "kecepatan");
        bad.speed = 1.0;
        bad.volume = 3.0;
        assert!(validate_segments(&[bad.clone()]).is_err(), "volume");
        bad.volume = 1.0;
        bad.transition_after = "ledakan".to_string();
        assert!(validate_segments(&[bad.clone()]).is_err(), "transisi asing");
        // Transisi lebih panjang dari bagian terpendek ditolak.
        let mut a = segment(0.0, 2.0, 1.0, "fade", 2.0);
        a.source_path = bad.source_path.clone();
        let mut b = segment(0.0, 8.0, 1.0, "none", 0.5);
        b.source_path = bad.source_path.clone();
        assert!(validate_segments(&[a, b]).is_err(), "overlap kepanjangan");
    }
    #[test]
    fn multitrack_graph_overlay_text_music() {
        let segments = [segment(0.0, 6.0, 1.0, "none", 0.5)];
        let extras = vec![
            ExtraClip { id: "a".into(), kind: "video".into(), source_path: "o.mp4".into(),
                source_name: String::new(), start_at_seconds: 2.0, start_seconds: 0.0,
                end_seconds: 3.0, speed: 1.0, volume: 0.5, text: String::new() },
            ExtraClip { id: "b".into(), kind: "teks".into(), source_path: String::new(),
                source_name: String::new(), start_at_seconds: 1.0, start_seconds: 0.0,
                end_seconds: 2.0, speed: 1.0, volume: 1.0, text: "Promo: 50%".into() },
            ExtraClip { id: "c".into(), kind: "musik".into(), source_path: "m.mp3".into(),
                source_name: String::new(), start_at_seconds: 0.0, start_seconds: 0.0,
                end_seconds: 6.0, speed: 1.0, volume: 0.18, text: String::new() },
        ];
        let graph = build_multitrack_filtergraph(&segments, &[source(true)], &extras,
            &[source(true), source(true)]);
        assert!(graph.contains("overlay=0:0:enable='between(t,2.000,5.000)'"), "{graph}");
        assert!(graph.contains("drawtext=text='Promo\\: 50\\%'"), "{graph}");
        assert!(graph.contains("volume=0.180"), "{graph}");
        assert!(graph.contains("amix=inputs=2"), "{graph}");
        assert!(graph.ends_with("[aout]"), "{graph}");
        assert!(validate_extra_clips(&extras[1..2]).is_ok());
    }

    #[test]
    fn native_audio_gain_and_voiceover_mix() {
        let segments = vec![segment(0.0, 6.0, 1.0, "none", 0.5)];
        let quiet = NativeAudioSettings { muted: false, removed: false, volume: 0.35 };
        assert_eq!(quiet.gain(), 0.35);
        assert_eq!(quiet.apply(&segments)[0].volume, 0.35);
        assert_eq!(NativeAudioSettings { muted: true, ..quiet }.gain(), 0.0);
        assert_eq!(NativeAudioSettings { removed: true, ..quiet }.gain(), 0.0);
        assert!(NativeAudioSettings { volume: 2.0, ..quiet }.validate().is_err());
        let extras = vec![ExtraClip {
            id: "vo".into(), kind: "voiceover".into(), source_path: "vo.webm".into(),
            source_name: "voice-over.webm".into(), start_at_seconds: 1.0,
            start_seconds: 0.0, end_seconds: 4.0, speed: 1.0, volume: 1.0,
            text: String::new(),
        }];
        let applied = quiet.apply(&segments);
        let graph = build_multitrack_filtergraph(
            &applied, &[source(true)], &extras, &[source(true)]);
        assert!(graph.contains("volume=0.350"), "{graph}");
        assert!(graph.contains("[vo0]"), "{graph}");
        assert!(graph.contains("adelay=1000|1000"), "{graph}");
        assert!(graph.contains("amix=inputs=2"), "{graph}");
    }

    #[test]
    fn caption_filter_appended_once_for_one_encode() {
        let segments = [segment(0.0, 6.0, 1.0, "none", 0.5)];
        let graph = build_filtergraph(&segments, &[source(true)]);
        let captioned = append_caption_filter(&graph);
        assert_eq!(captioned.matches("[vout]").count(), 1, "{captioned}");
        assert!(captioned.contains("[vpre]ass=sub.ass:fontsdir=fonts[vout]"));
        assert!(captioned.contains("[aout]"));
    }

    #[test]
    fn cover_filter_first_frame_only() {
        let segments = [segment(0.0, 6.0, 1.0, "none", 0.5)];
        let graph = build_filtergraph(&segments, &[source(true)]);
        let cover = CoverSettings {
            source: "frame".into(),
            source_path: "kemei.mp4".into(),
            source_name: "kemei.mp4".into(),
            frame_seconds: 12.5,
            text: "Cukur gampang: 3 kepala".into(),
        };
        let covered = append_cover_filter(&graph, &cover, 1);
        assert_eq!(covered.matches("[vout]").count(), 1, "{covered}");
        assert!(covered.contains("[1:v]trim=start=12.500:end=12.600"), "{covered}");
        assert!(covered.contains("overlay=0:0:enable='eq(n,0)'"), "{covered}");
        assert!(covered.contains("drawtext=text='Cukur gampang\\: 3 kepala'"), "{covered}");
        let image = CoverSettings { source: "image".into(), text: String::new(), ..cover };
        let covered = append_cover_filter(&graph, &image, 2);
        assert!(covered.contains("[2:v]scale=1080:1920"), "{covered}");
        assert!(covered.contains("[coverbase]null[vout]"), "{covered}");
    }

    #[test]
    fn peaks_from_pcm() {
        let mut pcm = Vec::new();
        for value in [0i16, 16384, -32768, 100] { pcm.extend(value.to_le_bytes()); }
        let peaks = compute_peaks(&pcm, 2);
        assert_eq!(peaks.len(), 2);
        assert!((peaks[0] - 0.5).abs() < 0.01);
        assert!((peaks[1] - 1.0).abs() < 0.01);
    }
}
