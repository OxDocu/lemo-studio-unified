//! Animasi Produk: video vertikal 1080x1920 dari foto-foto produk
//! afiliasi. Tiap foto jadi satu scene beranimasi 2D (Ken Burns
//! zoom/pan, putar pelan, atau diam), antar scene ada transisi xfade,
//! dan teks animasi per scene DIBAKAR otomatis ke video (ASS dari
//! caption-core + filter `ass` FFmpeg/libass dengan font bundel).
//! Audio musik/VO opsional; tanpa audio diberi trek senyap supaya
//! hasil selalu punya aliran audio (aman untuk platform).
//!
//! Anti-jitter zoompan: foto di-scale dulu ke 2160x3840 (2x kanvas,
//! crop-fill) baru zoompan turun ke 1080x1920 pada fps tetap 30 —
//! zoompan di resolusi akhir membuat gerakan patah-patah karena
//! koordinat crop-nya bilangan bulat.
//!
//! FFmpeg/ffprobe dicari dari env `LEMO_FFMPEG` / `LEMO_FFPROBE` dulu,
//! lalu PATH. Semua pesan error bahasa Indonesia.

use caption_core::{
    render_text_animation_timeline_ass, TextAnimationEvent, TextAnimationOptions, BUNDLED_FONTS,
};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::process::Command;

pub const OUTPUT_WIDTH: u32 = 1080;
pub const OUTPUT_HEIGHT: u32 = 1920;
pub const OUTPUT_FPS: u32 = 30;
pub const OUTPUT_SAMPLE_RATE: u32 = 44100;
const MAX_SCENES: usize = 30;
const MIN_SCENE_SECONDS: f64 = 1.0;
const MAX_SCENE_SECONDS: f64 = 30.0;
const MIN_TRANSITION_SECONDS: f64 = 0.1;
const MAX_TRANSITION_SECONDS: f64 = 2.0;
const DEFAULT_TRANSITION_SECONDS: f64 = 0.5;
/// Font teks yang dibakar; harus sama dengan keluarga di file bundel
/// `Poppins-ExtraBold.ttf` supaya libass menemukannya di fontsdir.
const TEXT_FONT_FAMILY: &str = "Poppins ExtraBold";

/// Animasi foto per scene yang dikenal UI, urut seperti ditampilkan.
pub const PHOTO_ANIMATIONS: [&str; 8] = [
    "diam",
    "zoom-in",
    "zoom-out",
    "geser-kiri",
    "geser-kanan",
    "geser-atas",
    "geser-bawah",
    "putar",
];

/// Jenis transisi antar scene (subset xfade yang masuk akal untuk foto).
pub const SCENE_TRANSITIONS: [&str; 5] = ["none", "fade", "slide", "zoom", "blur"];

fn xfade_name(kind: &str) -> Option<&'static str> {
    match kind {
        "fade" => Some("fade"),
        "slide" => Some("slideleft"),
        "zoom" => Some("zoomin"),
        "blur" => Some("hblur"),
        _ => None,
    }
}

/// Posisi teks per scene -> persen vertikal titik tengah teks.
/// "bawah" = 58% (bukan 78% lama): zona aman afiliasi, 35% terbawah
/// kosong untuk kartu produk Shopee/TikTok, teks selesai di atas 65%.
fn text_y_percent(position: &str) -> Option<f64> {
    match position {
        "atas" => Some(18.0),
        "tengah" => Some(50.0),
        "bawah" => Some(58.0),
        _ => None,
    }
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProductScene {
    pub photo_path: String,
    pub duration_seconds: f64,
    /// Salah satu `PHOTO_ANIMATIONS`.
    pub photo_animation: String,
    /// Transisi ke scene berikutnya; diabaikan di scene terakhir.
    #[serde(default = "default_transition")]
    pub transition_kind: String,
    #[serde(default)]
    pub transition_duration_seconds: Option<f64>,
    /// Teks scene; kosong = tanpa teks.
    #[serde(default)]
    pub text: String,
    /// Id preset animasi teks caption-core (15 preset).
    #[serde(default = "default_text_animation")]
    pub text_animation: String,
    /// "atas" | "tengah" | "bawah" (preset; kalah oleh text_x/text_y bebas).
    #[serde(default = "default_text_position")]
    pub text_position: String,
    /// Posisi bebas titik jangkar teks, persen lebar/tinggi (0..=100).
    #[serde(default)]
    pub text_x: Option<f64>,
    #[serde(default)]
    pub text_y: Option<f64>,
    /// "kiri" | "tengah" | "kanan".
    #[serde(default = "default_text_align")]
    pub text_align: String,
    /// Skala ukuran teks persen (50..=250).
    #[serde(default = "default_text_scale")]
    pub text_scale: f64,
    /// Rotasi teks derajat (-45..=45).
    #[serde(default)]
    pub text_rotation: f64,
}

fn default_text_align() -> String {
    "tengah".to_string()
}
fn default_text_scale() -> f64 {
    100.0
}

fn default_transition() -> String {
    "fade".to_string()
}
fn default_text_animation() -> String {
    "pop".to_string()
}
fn default_text_position() -> String {
    "bawah".to_string()
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProductAnimationRequest {
    pub scenes: Vec<ProductScene>,
    /// File musik/VO; `None`/kosong = trek senyap.
    #[serde(default)]
    pub audio_path: Option<String>,
    pub output_path: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProductAnimationResult {
    pub ok: bool,
    pub output_path: String,
    pub scene_count: usize,
    pub duration_seconds: f64,
    pub width: u32,
    pub height: u32,
    pub has_audio: bool,
}

/// Scene yang sudah divalidasi dan siap masuk filtergraph.
#[derive(Clone, Debug)]
pub struct ResolvedScene {
    pub duration_seconds: f64,
    pub photo_animation: String,
    /// `None` = potong langsung ke scene berikutnya.
    pub transition_xfade: Option<&'static str>,
    pub transition_seconds: f64,
}

fn fmt_id(seconds: f64) -> String {
    format!("{seconds:.2}").replace('.', ",")
}

fn fmt_graph(seconds: f64) -> String {
    format!("{seconds:.3}")
}

/// Validasi + normalisasi scene (tanpa I/O selain cek file foto/audio
/// dilakukan terpisah di `validate_paths`).
pub fn resolve_scenes(request: &ProductAnimationRequest) -> Result<Vec<ResolvedScene>, String> {
    if request.scenes.is_empty() {
        return Err("Tambahkan minimal 1 foto produk.".to_string());
    }
    if request.scenes.len() > MAX_SCENES {
        return Err(format!(
            "Maksimal {MAX_SCENES} foto sekali render (sekarang {}).",
            request.scenes.len()
        ));
    }
    let shortest = request
        .scenes
        .iter()
        .map(|scene| scene.duration_seconds)
        .fold(f64::INFINITY, f64::min);
    let mut resolved = Vec::with_capacity(request.scenes.len());
    for (index, scene) in request.scenes.iter().enumerate() {
        let number = index + 1;
        if !(MIN_SCENE_SECONDS..=MAX_SCENE_SECONDS).contains(&scene.duration_seconds) {
            return Err(format!(
                "Durasi foto {number} harus antara {} dan {} detik.",
                fmt_id(MIN_SCENE_SECONDS),
                fmt_id(MAX_SCENE_SECONDS)
            ));
        }
        let animation = scene.photo_animation.trim().to_ascii_lowercase();
        if !PHOTO_ANIMATIONS.contains(&animation.as_str()) {
            return Err(format!(
                "Animasi foto {number} ({:?}) tidak dikenal. Pilihan: {}.",
                scene.photo_animation,
                PHOTO_ANIMATIONS.join(", ")
            ));
        }
        if !scene.text.trim().is_empty() {
            if caption_core::find_text_animation_preset(scene.text_animation.trim()).is_none() {
                let known: Vec<&str> = caption_core::text_animation_presets()
                    .iter()
                    .map(|preset| preset.id)
                    .collect();
                return Err(format!(
                    "Animasi teks foto {number} ({:?}) tidak dikenal. Pilihan: {}.",
                    scene.text_animation,
                    known.join(", ")
                ));
            }
            if text_y_percent(scene.text_position.trim()).is_none() {
                return Err(format!(
                    "Posisi teks foto {number} harus atas, tengah, atau bawah."
                ));
            }
            for (nama, nilai) in [("X", scene.text_x), ("Y", scene.text_y)] {
                if let Some(v) = nilai {
                    if !v.is_finite() || !(0.0..=100.0).contains(&v) {
                        return Err(format!(
                            "Posisi bebas teks foto {number} ({nama}) harus 0..=100 persen."
                        ));
                    }
                }
            }
            if !["kiri", "tengah", "kanan"].contains(&scene.text_align.trim()) {
                return Err(format!(
                    "Perataan teks foto {number} harus kiri, tengah, atau kanan."
                ));
            }
            if !scene.text_scale.is_finite() || !(50.0..=250.0).contains(&scene.text_scale) {
                return Err(format!("Skala teks foto {number} harus 50..=250 persen."));
            }
            if !scene.text_rotation.is_finite()
                || !(-45.0..=45.0).contains(&scene.text_rotation)
            {
                return Err(format!("Rotasi teks foto {number} harus -45..=45 derajat."));
            }
        }
        let is_last = index + 1 == request.scenes.len();
        let kind = scene.transition_kind.trim().to_ascii_lowercase();
        if !SCENE_TRANSITIONS.contains(&kind.as_str()) {
            return Err(format!(
                "Transisi foto {number} ({:?}) tidak dikenal. Pilihan: {}.",
                scene.transition_kind,
                SCENE_TRANSITIONS.join(", ")
            ));
        }
        let (transition_xfade, transition_seconds) = if is_last || kind == "none" {
            (None, 0.0)
        } else {
            let duration = scene
                .transition_duration_seconds
                .unwrap_or(DEFAULT_TRANSITION_SECONDS);
            if !(MIN_TRANSITION_SECONDS..=MAX_TRANSITION_SECONDS).contains(&duration) {
                return Err(format!(
                    "Durasi transisi foto {number} harus antara {} dan {} detik.",
                    fmt_id(MIN_TRANSITION_SECONDS),
                    fmt_id(MAX_TRANSITION_SECONDS)
                ));
            }
            if duration >= shortest {
                return Err(format!(
                    "Durasi transisi foto {number} ({} detik) harus lebih pendek \
                     dari foto terpendek ({} detik).",
                    fmt_id(duration),
                    fmt_id(shortest)
                ));
            }
            (xfade_name(&kind), duration)
        };
        resolved.push(ResolvedScene {
            duration_seconds: scene.duration_seconds,
            photo_animation: animation,
            transition_xfade,
            transition_seconds,
        });
    }
    Ok(resolved)
}

/// Total durasi hasil: jumlah scene dikurangi overlap transisi.
pub fn total_duration(scenes: &[ResolvedScene]) -> f64 {
    scenes.iter().map(|scene| scene.duration_seconds).sum::<f64>()
        - scenes
            .iter()
            .map(|scene| scene.transition_seconds)
            .sum::<f64>()
}

/// Jendela waktu teks tiap scene di linimasa hasil: mulai sedikit
/// setelah scene tampil, berakhir sebelum overlap transisi berikutnya
/// (supaya teks scene lama tidak menimpa scene baru saat fade).
/// Mengembalikan `(mulai_ms, durasi_ms)` per scene.
pub fn scene_text_windows(scenes: &[ResolvedScene]) -> Vec<(u32, u32)> {
    let mut windows = Vec::with_capacity(scenes.len());
    let mut cursor = 0.0f64; // awal tampil scene ini di hasil akhir
    for scene in scenes {
        let start = cursor + 0.15;
        let visible_end = cursor + scene.duration_seconds - scene.transition_seconds;
        let duration = (visible_end - start).max(0.2);
        windows.push((
            (start * 1000.0).round() as u32,
            (duration * 1000.0).round() as u32,
        ));
        cursor += scene.duration_seconds - scene.transition_seconds;
    }
    windows
}

/// Filter animasi foto satu scene: input `[i:v]` (foto yang di-loop
/// sepanjang durasi scene) -> `[vi]` 1080x1920 30fps.
fn scene_filter(index: usize, scene: &ResolvedScene) -> String {
    let duration = scene.duration_seconds;
    let frames = (duration * f64::from(OUTPUT_FPS)).round().max(1.0);
    // Basis crop-fill 2x kanvas untuk zoompan anti-jitter.
    let base2x = format!(
        "scale={}:{}:force_original_aspect_ratio=increase,crop={}:{}",
        OUTPUT_WIDTH * 2,
        OUTPUT_HEIGHT * 2,
        OUTPUT_WIDTH * 2,
        OUTPUT_HEIGHT * 2
    );
    let base1x = format!(
        "scale={OUTPUT_WIDTH}:{OUTPUT_HEIGHT}:force_original_aspect_ratio=increase,\
         crop={OUTPUT_WIDTH}:{OUTPUT_HEIGHT}"
    );
    let zoompan = |z: &str, x: &str, y: &str| {
        format!(
            "{base2x},zoompan=z='{z}':x='{x}':y='{y}':d=1:\
             s={OUTPUT_WIDTH}x{OUTPUT_HEIGHT}:fps={OUTPUT_FPS}"
        )
    };
    let center_x = "iw/2-(iw/zoom/2)";
    let center_y = "ih/2-(ih/zoom/2)";
    // Kemajuan 0..1 sepanjang scene; `on` = nomor frame keluaran zoompan.
    let progress = format!("min(on/{frames:.0},1)");
    let chain = match scene.photo_animation.as_str() {
        "zoom-in" => zoompan(
            &format!("min(1+0.35*{progress},1.35)"),
            center_x,
            center_y,
        ),
        "zoom-out" => zoompan(
            &format!("max(1.35-0.35*{progress},1)"),
            center_x,
            center_y,
        ),
        // Pan pada zoom tetap 1,18 supaya ada ruang geser tanpa tepi kosong.
        "geser-kiri" => zoompan("1.18", &format!("(iw-iw/zoom)*{progress}"), center_y),
        "geser-kanan" => zoompan(
            "1.18",
            &format!("(iw-iw/zoom)*(1-{progress})"),
            center_y,
        ),
        "geser-atas" => zoompan("1.18", center_x, &format!("(ih-ih/zoom)*{progress}")),
        "geser-bawah" => zoompan(
            "1.18",
            center_x,
            &format!("(ih-ih/zoom)*(1-{progress})"),
        ),
        // Putar pelan -1,4..1,4 derajat; scale 1,12 dulu supaya sudut
        // frame tidak kosong, lalu crop tengah.
        "putar" => format!(
            "scale={}:{}:force_original_aspect_ratio=increase,crop={}:{},\
             rotate=a='-0.024+0.048*min(t/{duration:.3},1)':ow={}:oh={}:c=black,\
             crop={OUTPUT_WIDTH}:{OUTPUT_HEIGHT},fps={OUTPUT_FPS}",
            (f64::from(OUTPUT_WIDTH) * 1.12).round() as u32,
            (f64::from(OUTPUT_HEIGHT) * 1.12).round() as u32,
            (f64::from(OUTPUT_WIDTH) * 1.12).round() as u32,
            (f64::from(OUTPUT_HEIGHT) * 1.12).round() as u32,
            (f64::from(OUTPUT_WIDTH) * 1.12).round() as u32,
            (f64::from(OUTPUT_HEIGHT) * 1.12).round() as u32,
        ),
        // "diam" dan cadangan aman.
        _ => format!("{base1x},fps={OUTPUT_FPS}"),
    };
    format!(
        "[{index}:v]{chain},setsar=1,format=yuv420p,settb=AVTB,\
         trim=0:{},setpts=PTS-STARTPTS[v{index}]",
        fmt_graph(duration)
    )
}

/// Bangun filtergraph lengkap. Fungsi murni.
///
/// Input: 0..n-1 foto (di-loop), input n = audio bila `has_audio`.
/// Teks dibakar di akhir lewat `ass=sub.ass:fontsdir=fonts` — path
/// relatif terhadap folder kerja sementara tempat ffmpeg dijalankan,
/// supaya tidak ada masalah escaping path Windows.
pub fn build_filtergraph(
    scenes: &[ResolvedScene],
    has_audio: bool,
    burn_text: bool,
) -> String {
    let mut parts: Vec<String> = Vec::new();
    for (index, scene) in scenes.iter().enumerate() {
        parts.push(scene_filter(index, scene));
    }

    let total = total_duration(scenes);
    let mut current = "v0".to_string();
    let mut current_duration = scenes.first().map_or(0.0, |scene| scene.duration_seconds);
    if scenes.len() == 1 {
        parts.push(format!("[v0]null[vmid]"));
        current = "vmid".to_string();
    }
    for (index, scene) in scenes.iter().enumerate().take(scenes.len().saturating_sub(1)) {
        let next = index + 1;
        let out = if next == scenes.len() - 1 {
            "vmid".to_string()
        } else {
            format!("vx{next}")
        };
        match scene.transition_xfade {
            None => {
                parts.push(format!("[{current}][v{next}]concat=n=2:v=1:a=0[{out}]"));
                current_duration += scenes[next].duration_seconds;
            }
            Some(name) => {
                let offset = current_duration - scene.transition_seconds;
                parts.push(format!(
                    "[{current}][v{next}]xfade=transition={name}:duration={}:offset={}[{out}]",
                    fmt_graph(scene.transition_seconds),
                    fmt_graph(offset)
                ));
                current_duration +=
                    scenes[next].duration_seconds - scene.transition_seconds;
            }
        }
        current = out;
    }

    if burn_text {
        parts.push("[vmid]ass=sub.ass:fontsdir=fonts[vout]".to_string());
    } else {
        parts.push("[vmid]null[vout]".to_string());
    }

    if has_audio {
        let audio_index = scenes.len();
        // Potong/panjangkan audio mengikuti total durasi, fade-out 0,5 dtk.
        let fade_start = (total - 0.5).max(0.0);
        parts.push(format!(
            "[{audio_index}:a]aresample={OUTPUT_SAMPLE_RATE},\
             aformat=sample_fmts=fltp:sample_rates={OUTPUT_SAMPLE_RATE}:channel_layouts=stereo,\
             apad,atrim=0:{},asetpts=PTS-STARTPTS,\
             afade=t=out:st={}:d=0.5[aout]",
            fmt_graph(total),
            fmt_graph(fade_start)
        ));
    } else {
        parts.push(format!(
            "anullsrc=channel_layout=stereo:sample_rate={OUTPUT_SAMPLE_RATE},\
             atrim=0:{},asetpts=PTS-STARTPTS,\
             aformat=sample_fmts=fltp:sample_rates={OUTPUT_SAMPLE_RATE}:channel_layouts=stereo[aout]",
            fmt_graph(total)
        ));
    }
    parts.join(";")
}

/// Argumen ffmpeg lengkap (tanpa nama program). Fungsi murni.
/// `photo_paths` sejajar dengan `scenes`.
pub fn build_ffmpeg_args(
    request: &ProductAnimationRequest,
    scenes: &[ResolvedScene],
    filtergraph: &str,
) -> Vec<String> {
    let mut args: Vec<String> = vec!["-hide_banner".into(), "-y".into()];
    for (scene, resolved) in request.scenes.iter().zip(scenes.iter()) {
        args.extend([
            "-loop".into(),
            "1".into(),
            "-framerate".into(),
            OUTPUT_FPS.to_string(),
            "-t".into(),
            fmt_graph(resolved.duration_seconds),
            "-i".into(),
            scene.photo_path.clone(),
        ]);
    }
    if let Some(audio) = request
        .audio_path
        .as_deref()
        .map(str::trim)
        .filter(|path| !path.is_empty())
    {
        args.push("-i".into());
        args.push(audio.to_string());
    }
    args.extend([
        "-filter_complex".into(),
        filtergraph.to_string(),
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
        request.output_path.clone(),
    ]);
    args
}

fn validate_paths(request: &ProductAnimationRequest) -> Result<(), String> {
    for (index, scene) in request.scenes.iter().enumerate() {
        let path = scene.photo_path.trim();
        if path.is_empty() {
            return Err(format!("Foto {} belum dipilih.", index + 1));
        }
        if !Path::new(path).is_file() {
            return Err(format!("Foto {} tidak ditemukan: {path}", index + 1));
        }
        let extension = Path::new(path)
            .extension()
            .and_then(|ext| ext.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        if !["jpg", "jpeg", "png", "webp", "bmp"].contains(&extension.as_str()) {
            return Err(format!(
                "Foto {} harus gambar jpg/png/webp/bmp: {path}",
                index + 1
            ));
        }
    }
    if let Some(audio) = request
        .audio_path
        .as_deref()
        .map(str::trim)
        .filter(|path| !path.is_empty())
    {
        if !Path::new(audio).is_file() {
            return Err(format!("File audio tidak ditemukan: {audio}"));
        }
    }
    let output = request.output_path.trim();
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
    if let Some(parent) = Path::new(output).parent() {
        if !parent.as_os_str().is_empty() && !parent.is_dir() {
            return Err(format!(
                "Folder hasil tidak ditemukan: {}",
                parent.display()
            ));
        }
    }
    let output_canonical = std::fs::canonicalize(output).ok();
    for (index, scene) in request.scenes.iter().enumerate() {
        let same = scene.photo_path.trim() == output
            || (output_canonical.is_some()
                && std::fs::canonicalize(scene.photo_path.trim()).ok() == output_canonical);
        if same {
            return Err(format!(
                "File hasil tidak boleh sama dengan foto {}.",
                index + 1
            ));
        }
    }
    Ok(())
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

/// Folder kerja sementara unik untuk sub.ass + fonts; dibersihkan saat
/// drop, termasuk bila render gagal.
struct WorkDir(PathBuf);

impl WorkDir {
    fn create() -> Result<Self, String> {
        let unique = format!(
            "lemo-animasi-produk-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|duration| duration.as_nanos())
                .unwrap_or(0)
        );
        let path = std::env::temp_dir().join(unique);
        std::fs::create_dir_all(path.join("fonts"))
            .map_err(|error| format!("Gagal membuat folder kerja sementara: {error}"))?;
        Ok(Self(path))
    }
}

impl Drop for WorkDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

/// Tulis ASS teks semua scene + font bundel ke folder kerja.
/// Mengembalikan `true` bila ada teks yang dibakar.
fn prepare_text_burn_in(
    request: &ProductAnimationRequest,
    scenes: &[ResolvedScene],
    work_dir: &Path,
) -> Result<bool, String> {
    let windows = scene_text_windows(scenes);
    let mut events = Vec::new();
    for (scene, (start_ms, duration_ms)) in request.scenes.iter().zip(windows.iter()) {
        if scene.text.trim().is_empty() {
            continue;
        }
        events.push(TextAnimationEvent {
            preset_id: scene.text_animation.trim(),
            text: scene.text.trim(),
            options: TextAnimationOptions {
                start_ms: *start_ms,
                duration_ms: (*duration_ms).clamp(200, 60_000),
                canvas_width: OUTPUT_WIDTH,
                canvas_height: OUTPUT_HEIGHT,
                font_size: Some(76),
                y_percent: scene
                    .text_y
                    .unwrap_or_else(|| text_y_percent(scene.text_position.trim()).unwrap_or(58.0)),
                x_percent: scene.text_x.unwrap_or(50.0),
                align: match scene.text_align.trim() {
                    "kiri" => 4,
                    "kanan" => 6,
                    _ => 5,
                },
                rotation_deg: scene.text_rotation,
                scale_percent: scene.text_scale,
                font_family: Some(TEXT_FONT_FAMILY),
            },
        });
    }
    if events.is_empty() {
        return Ok(false);
    }
    let ass = render_text_animation_timeline_ass(&events, OUTPUT_WIDTH, OUTPUT_HEIGHT)?;
    std::fs::write(work_dir.join("sub.ass"), ass)
        .map_err(|error| format!("Gagal menulis teks animasi sementara: {error}"))?;
    for font in BUNDLED_FONTS {
        std::fs::write(work_dir.join("fonts").join(font.file), font.bytes)
            .map_err(|error| format!("Gagal menyiapkan font teks: {error}"))?;
    }
    Ok(true)
}

fn probe_output(
    ffprobe: &str,
    path: &str,
) -> Result<(f64, u32, u32, bool), String> {
    let output = Command::new(ffprobe)
        .args([
            "-v",
            "error",
            "-show_entries",
            "stream=codec_type,width,height",
            "-show_entries",
            "format=duration",
            "-of",
            "json",
            path,
        ])
        .output()
        .map_err(|error| format!("Gagal menjalankan ffprobe: {error}"))?;
    if !output.status.success() {
        return Err(format!(
            "File hasil tidak bisa dibaca ({path}). Detail ffprobe: {}",
            stderr_tail(&output.stderr)
        ));
    }
    let value: serde_json::Value = serde_json::from_slice(&output.stdout)
        .map_err(|_| format!("File hasil tidak bisa dibaca ({path})."))?;
    let streams = value
        .get("streams")
        .and_then(|streams| streams.as_array())
        .cloned()
        .unwrap_or_default();
    let video = streams
        .iter()
        .find(|stream| stream.get("codec_type").and_then(|kind| kind.as_str()) == Some("video"))
        .ok_or_else(|| format!("File hasil tidak punya aliran video: {path}"))?;
    let has_audio = streams
        .iter()
        .any(|stream| stream.get("codec_type").and_then(|kind| kind.as_str()) == Some("audio"));
    let duration = value
        .get("format")
        .and_then(|format| format.get("duration"))
        .and_then(|duration| duration.as_str())
        .and_then(|duration| duration.parse::<f64>().ok())
        .unwrap_or(0.0);
    Ok((
        duration,
        video.get("width").and_then(|width| width.as_u64()).unwrap_or(0) as u32,
        video
            .get("height")
            .and_then(|height| height.as_u64())
            .unwrap_or(0) as u32,
        has_audio,
    ))
}

/// Render Animasi Produk. Blocking; command Tauri menjalankannya di
/// thread terpisah.
pub fn render_product_animation_inner(
    request: &ProductAnimationRequest,
) -> Result<ProductAnimationResult, String> {
    validate_paths(request)?;
    let scenes = resolve_scenes(request)?;
    let ffmpeg = find_tool("LEMO_FFMPEG", "ffmpeg", "FFmpeg")?;
    let ffprobe = find_tool("LEMO_FFPROBE", "ffprobe", "ffprobe")?;

    let work_dir = WorkDir::create()?;
    let burn_text = prepare_text_burn_in(request, &scenes, &work_dir.0)?;
    let has_audio = request
        .audio_path
        .as_deref()
        .map(str::trim)
        .is_some_and(|path| !path.is_empty());
    let filtergraph = build_filtergraph(&scenes, has_audio, burn_text);
    let args = build_ffmpeg_args(request, &scenes, &filtergraph);
    let output = Command::new(&ffmpeg)
        .args(&args)
        .current_dir(&work_dir.0)
        .output()
        .map_err(|error| format!("Gagal menjalankan FFmpeg: {error}"))?;
    if !output.status.success() {
        let _ = std::fs::remove_file(&request.output_path);
        return Err(format!(
            "Render gagal. Detail FFmpeg: {}",
            stderr_tail(&output.stderr)
        ));
    }
    let (duration, width, height, result_has_audio) =
        probe_output(&ffprobe, &request.output_path)?;
    Ok(ProductAnimationResult {
        ok: true,
        output_path: request.output_path.clone(),
        scene_count: request.scenes.len(),
        duration_seconds: duration,
        width,
        height,
        has_audio: result_has_audio,
    })
}

/// Render Animasi Produk dari foto produk + teks animasi terbakar.
/// Frontend memanggil `invoke('render_product_animation', { request })`.
#[tauri::command]
pub async fn render_product_animation(
    request: ProductAnimationRequest,
) -> Result<ProductAnimationResult, String> {
    tauri::async_runtime::spawn_blocking(move || render_product_animation_inner(&request))
        .await
        .map_err(|error| format!("Proses render berhenti tidak wajar: {error}"))?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scene(photo: &str, duration: f64, animation: &str, transition: &str) -> ProductScene {
        ProductScene {
            photo_path: photo.to_string(),
            duration_seconds: duration,
            photo_animation: animation.to_string(),
            transition_kind: transition.to_string(),
            transition_duration_seconds: Some(0.5),
            text: "teks contoh".to_string(),
            text_animation: "pop".to_string(),
            text_position: "bawah".to_string(),
            text_x: None,
            text_y: None,
            text_align: "tengah".to_string(),
            text_scale: 100.0,
            text_rotation: 0.0,
        }
    }

    fn request() -> ProductAnimationRequest {
        ProductAnimationRequest {
            scenes: vec![
                scene("a.jpg", 3.0, "zoom-in", "fade"),
                scene("b.png", 3.0, "geser-kiri", "slide"),
                scene("c.webp", 2.5, "putar", "fade"),
            ],
            audio_path: Some("musik.mp3".to_string()),
            output_path: "hasil.mp4".to_string(),
        }
    }

    #[test]
    fn resolve_validates_everything() {
        let scenes = resolve_scenes(&request()).expect("request valid");
        assert_eq!(scenes.len(), 3);
        // Scene terakhir tidak punya transisi keluar.
        assert_eq!(scenes[2].transition_seconds, 0.0);
        assert!((total_duration(&scenes) - 7.5).abs() < 1e-9);

        let mut bad = request();
        bad.scenes[0].photo_animation = "terbang".to_string();
        assert!(resolve_scenes(&bad).is_err());
        let mut bad = request();
        bad.scenes[0].text_animation = "tidak-ada".to_string();
        assert!(resolve_scenes(&bad).is_err());
        let mut bad = request();
        bad.scenes[0].duration_seconds = 0.5;
        assert!(resolve_scenes(&bad).is_err());
        let mut bad = request();
        bad.scenes[0].transition_duration_seconds = Some(2.5);
        assert!(resolve_scenes(&bad).is_err());
        // Transisi sama panjang dengan foto terpendek ditolak.
        let mut bad = request();
        bad.scenes[0].transition_duration_seconds = Some(2.5);
        bad.scenes[2].duration_seconds = 2.5;
        assert!(resolve_scenes(&bad).is_err());
        let mut empty = request();
        empty.scenes.clear();
        assert!(resolve_scenes(&empty).is_err());
    }

    #[test]
    fn text_windows_respect_transition_overlap() {
        let scenes = resolve_scenes(&request()).unwrap();
        let windows = scene_text_windows(&scenes);
        // Scene 1: tampil 0..3, overlap fade 0,5 -> teks 0,15..2,5.
        assert_eq!(windows[0], (150, 2350));
        // Scene 2 mulai tampil 2,5; teks 2,65..5,0 (overlap slide 0,5).
        assert_eq!(windows[1], (2650, 2350));
        // Scene 3 mulai 5,0; tanpa transisi keluar, teks sampai 7,5.
        assert_eq!(windows[2], (5150, 2350));
    }

    #[test]
    fn filtergraph_has_zoompan_xfade_ass_and_audio() {
        let scenes = resolve_scenes(&request()).unwrap();
        let graph = build_filtergraph(&scenes, true, true);
        // Anti-jitter: scale 2x sebelum zoompan ke 1080x1920.
        assert!(graph.contains("scale=2160:3840"), "{graph}");
        assert!(graph.contains("zoompan=z='min(1+0.35*min(on/90,1),1.35)'"), "{graph}");
        assert!(graph.contains("s=1080x1920:fps=30"), "{graph}");
        // Pan geser-kiri pada zoom tetap.
        assert!(graph.contains("zoompan=z='1.18':x='(iw-iw/zoom)*min(on/90,1)'"), "{graph}");
        // Putar pelan.
        assert!(graph.contains("rotate=a='-0.024+0.048*min(t/2.500,1)'"), "{graph}");
        // Transisi fade offset 3-0,5=2,5; slide offset 5,5-0,5=5,0.
        assert!(graph.contains("xfade=transition=fade:duration=0.500:offset=2.500"), "{graph}");
        assert!(graph.contains("xfade=transition=slideleft:duration=0.500:offset=5.000"), "{graph}");
        // Teks terbakar + audio dipotong ke total 7,5 dtk dengan fade-out.
        assert!(graph.contains("[vmid]ass=sub.ass:fontsdir=fonts[vout]"), "{graph}");
        assert!(graph.contains("[3:a]aresample=44100"), "{graph}");
        assert!(graph.contains("atrim=0:7.500"), "{graph}");
        assert!(graph.contains("afade=t=out:st=7.000:d=0.5"), "{graph}");
    }

    #[test]
    fn filtergraph_silent_and_no_text_and_single_scene() {
        let mut req = request();
        req.scenes.truncate(1);
        req.audio_path = None;
        let scenes = resolve_scenes(&req).unwrap();
        let graph = build_filtergraph(&scenes, false, false);
        assert!(graph.contains("[v0]null[vmid]"), "{graph}");
        assert!(graph.contains("[vmid]null[vout]"), "{graph}");
        assert!(graph.contains("anullsrc=channel_layout=stereo"), "{graph}");
        assert!(!graph.contains("xfade"), "{graph}");
    }

    #[test]
    fn every_photo_animation_builds_a_chain() {
        for animation in PHOTO_ANIMATIONS {
            let mut req = request();
            req.scenes[0].photo_animation = animation.to_string();
            let scenes = resolve_scenes(&req).unwrap();
            let graph = build_filtergraph(&scenes, false, false);
            assert!(graph.contains("[v0]"), "{animation}: {graph}");
            assert!(graph.contains("format=yuv420p"), "{animation}");
        }
    }

    #[test]
    fn ffmpeg_args_loop_photos_and_map_output() {
        let req = request();
        let scenes = resolve_scenes(&req).unwrap();
        let args = build_ffmpeg_args(&req, &scenes, "GRAPH");
        let joined = args.join(" ");
        assert!(joined.contains("-loop 1 -framerate 30 -t 3.000 -i a.jpg"), "{joined}");
        assert!(joined.contains("-i musik.mp3"), "{joined}");
        assert!(joined.contains("-filter_complex GRAPH"), "{joined}");
        assert!(joined.contains("-map [vout] -map [aout]"), "{joined}");
        assert!(joined.ends_with("hasil.mp4"), "{joined}");
    }

    /// Tes render sungguhan; jalankan manual:
    /// `LEMO_PRODUCT_TEST_PHOTOS="a.jpg;b.jpg;c.jpg" \
    ///  LEMO_PRODUCT_TEST_AUDIO=musik.mp3 \
    ///  LEMO_PRODUCT_TEST_OUTPUT=/tmp/animasi-produk.mp4 \
    ///  cargo test product_render -- --ignored`
    #[test]
    #[ignore = "butuh foto contoh via LEMO_PRODUCT_TEST_PHOTOS"]
    fn product_render_real_ffmpeg() {
        let photos_env = std::env::var("LEMO_PRODUCT_TEST_PHOTOS")
            .expect("atur LEMO_PRODUCT_TEST_PHOTOS=a.jpg;b.jpg;c.jpg");
        let photos: Vec<&str> = photos_env.split(';').map(str::trim).collect();
        let animations = ["zoom-in", "geser-kiri", "putar"];
        let transitions = ["fade", "slide", "fade"];
        let texts = [
            ("Sepatu kotor? Tenang!", "pop", "atas"),
            ("Bersih tanpa air, 80 lembar", "underline-grow", "bawah"),
            ("Cek keranjang kuning!", "pulse", "tengah"),
        ];
        let scenes = photos
            .iter()
            .enumerate()
            .map(|(index, photo)| ProductScene {
                photo_path: photo.to_string(),
                duration_seconds: 3.0,
                photo_animation: animations[index % animations.len()].to_string(),
                transition_kind: transitions[index % transitions.len()].to_string(),
                transition_duration_seconds: Some(0.5),
                text: texts[index % texts.len()].0.to_string(),
                text_animation: texts[index % texts.len()].1.to_string(),
                text_position: texts[index % texts.len()].2.to_string(),
                text_x: Some(25.0),
                text_y: Some(70.0),
                text_align: "kiri".to_string(),
                text_scale: 120.0,
                text_rotation: 0.0,
            })
            .collect();
        let result = render_product_animation_inner(&ProductAnimationRequest {
            scenes,
            audio_path: std::env::var("LEMO_PRODUCT_TEST_AUDIO").ok(),
            output_path: std::env::var("LEMO_PRODUCT_TEST_OUTPUT")
                .unwrap_or_else(|_| "/tmp/lemo-animasi-produk.mp4".to_string()),
        })
        .expect("render sungguhan berhasil");
        assert_eq!((result.width, result.height), (1080, 1920));
        println!(
            "hasil: {} durasi {:.3} detik {}x{} audio={}",
            result.output_path,
            result.duration_seconds,
            result.width,
            result.height,
            result.has_audio
        );
    }
}
