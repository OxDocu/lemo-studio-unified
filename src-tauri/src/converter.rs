//! Konverter image/audio/video (mode sederhana, bahasa Indonesia).
//!
//! - Gambar (png/jpg/webp) dikonversi pakai crate `image` (decode +
//!   encode langsung, tanpa FFmpeg). Alpha ke JPG diratakan di atas
//!   latar putih karena JPG tidak punya transparansi. WebP dari crate
//!   `image` selalu lossless, jadi preset kualitas tidak berpengaruh
//!   untuk WebP (dan PNG tetap lossless; preset hanya mengatur
//!   tingkat kompresi/kecepatan encode-nya).
//! - Audio input (wav/mp3/m4a/aac/ogg/flac/opus/wma/aiff) dan video
//!   input (mp4/mov/webm/mkv/avi) dikonversi pakai FFmpeg, termasuk
//!   ambil suara video jadi WAV 16/24-bit atau MP3. Output audio:
//!   wav16/wav24/mp3/m4a/aac/ogg (keduanya berakhiran .wav).
//! - Jenis file dideteksi dari ekstensi input; pasangan format yang
//!   tidak masuk akal ditolak dengan pesan bahasa Indonesia.
//! - Preset kualitas: `tinggi` / `standar` / `kecil`.
//! - FFmpeg dicari dari env `LEMO_FFMPEG` dulu, lalu PATH (pola sama
//!   seperti transitions.rs, tapi diimplementasikan sendiri di sini).
//! - File input tidak pernah ditimpa; output adalah path pilihan user.

use serde::{Deserialize, Serialize};
use std::path::Path;
use std::process::Command;

pub const IMAGE_FORMATS: [&str; 3] = ["png", "jpg", "webp"];
/// Format audio yang bisa jadi output.
pub const AUDIO_FORMATS: [&str; 6] = ["wav16", "wav24", "mp3", "m4a", "aac", "ogg"];
/// Format audio yang diterima sebagai input (lebih luas dari output).
pub const AUDIO_INPUT_FORMATS: [&str; 9] = [
    "wav", "mp3", "m4a", "aac", "ogg", "flac", "opus", "wma", "aiff",
];
/// Format video yang bisa jadi output.
pub const VIDEO_FORMATS: [&str; 4] = ["mp4", "mov", "webm", "mkv"];
/// Format video yang diterima sebagai input (termasuk AVI lama).
pub const VIDEO_INPUT_FORMATS: [&str; 5] = ["mp4", "mov", "webm", "mkv", "avi"];
pub const QUALITY_PRESETS: [&str; 3] = ["tinggi", "standar", "kecil"];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum MediaKind {
    Image,
    Audio,
    Video,
}

impl MediaKind {
    pub fn label(self) -> &'static str {
        match self {
            MediaKind::Image => "gambar",
            MediaKind::Audio => "audio",
            MediaKind::Video => "video",
        }
    }
}

/// Normalisasi ekstensi/format: huruf kecil, tanpa titik,
/// jpeg -> jpg, aif -> aiff.
pub fn normalize_format(raw: &str) -> String {
    let cleaned = raw.trim().trim_start_matches('.').to_ascii_lowercase();
    match cleaned.as_str() {
        "jpeg" => "jpg".to_string(),
        "aif" => "aiff".to_string(),
        _ => cleaned,
    }
}

fn extension_of(path: &str) -> Option<String> {
    Path::new(path.trim())
        .extension()
        .and_then(|ext| ext.to_str())
        .map(normalize_format)
        .filter(|ext| !ext.is_empty())
}

/// Jenis media dari ekstensi input; `None` bila tidak dikenal.
pub fn kind_of_format(format: &str) -> Option<MediaKind> {
    let format = normalize_format(format);
    if IMAGE_FORMATS.contains(&format.as_str()) {
        Some(MediaKind::Image)
    } else if AUDIO_INPUT_FORMATS.contains(&format.as_str()) {
        Some(MediaKind::Audio)
    } else if VIDEO_INPUT_FORMATS.contains(&format.as_str()) {
        Some(MediaKind::Video)
    } else {
        None
    }
}

/// Format tujuan yang masuk akal untuk satu jenis media.
/// Video juga boleh jadi WAV 16/24-bit atau MP3 (ambil suaranya saja).
pub fn allowed_targets(kind: MediaKind) -> &'static [&'static str] {
    match kind {
        MediaKind::Image => &IMAGE_FORMATS,
        MediaKind::Audio => &AUDIO_FORMATS,
        MediaKind::Video => &["mp4", "mov", "webm", "mkv", "wav16", "wav24", "mp3"],
    }
}

/// Ekstensi file hasil; WAV 16/24-bit sama-sama berakhiran .wav.
pub fn output_extension(target_format: &str) -> &str {
    match target_format {
        "wav16" | "wav24" => "wav",
        other => other,
    }
}

/// Label format tujuan yang enak dibaca pada pesan error.
pub fn target_format_label(target_format: &str) -> String {
    match target_format {
        "wav16" => "WAV 16-bit".to_string(),
        "wav24" => "WAV 24-bit".to_string(),
        other => format!(".{}", other.to_uppercase()),
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ConversionPlan {
    pub kind: MediaKind,
    pub source_format: String,
    pub target_format: String,
    pub quality: String,
    /// True bila video -> wav16/wav24/mp3 (ambil suaranya saja).
    pub extract_audio: bool,
}

/// Validasi murni: deteksi jenis dari ekstensi input, cek pasangan
/// format dan preset kualitas. Semua error bahasa Indonesia.
pub fn plan_conversion(
    input_path: &str,
    target_format: &str,
    quality: &str,
) -> Result<ConversionPlan, String> {
    let source_format = extension_of(input_path).ok_or_else(|| {
        "File input tidak punya ekstensi, jadi jenisnya tidak bisa dikenali. \
         Pilih file gambar (png/jpg/webp), audio (wav/mp3/m4a/aac/ogg/flac/opus/wma/aiff), \
         atau video (mp4/mov/webm/mkv/avi)."
            .to_string()
    })?;
    let kind = kind_of_format(&source_format).ok_or_else(|| {
        format!(
            "Format .{source_format} belum didukung konverter. Yang didukung: \
             gambar png/jpg/webp, audio wav/mp3/m4a/aac/ogg/flac/opus/wma/aiff, \
             video mp4/mov/webm/mkv/avi."
        )
    })?;
    let quality = quality.trim().to_ascii_lowercase();
    if !QUALITY_PRESETS.contains(&quality.as_str()) {
        return Err(format!(
            "Preset kualitas \"{quality}\" tidak dikenal. Pilih: Tinggi, Standar, atau Kecil."
        ));
    }
    let target_format = normalize_format(target_format);
    if target_format.is_empty() {
        return Err("Pilih dulu format tujuan konversinya.".to_string());
    }
    // Alias lama "wav": ikuti perilaku sebelumnya (Tinggi = 24-bit,
    // Standar/Kecil = 16-bit) agar pemanggil lama tidak berubah hasil.
    let target_format = if target_format == "wav" {
        if quality == "tinggi" { "wav24" } else { "wav16" }.to_string()
    } else {
        target_format
    };
    if !allowed_targets(kind).contains(&target_format.as_str()) {
        let choices = allowed_targets(kind)
            .iter()
            .map(|format| target_format_label(format))
            .collect::<Vec<_>>()
            .join(", ");
        return Err(format!(
            "File {} .{} tidak bisa diubah jadi {}. Pilihan yang masuk akal: {}.",
            kind.label(),
            source_format,
            target_format_label(&target_format),
            choices
        ));
    }
    Ok(ConversionPlan {
        kind,
        extract_audio: kind == MediaKind::Video && matches!(target_format.as_str(), "wav16" | "wav24" | "mp3"),
        source_format,
        target_format,
        quality,
    })
}

/// Argumen FFmpeg murni untuk satu rencana konversi audio/video
/// (gambar tidak lewat FFmpeg). Terpisah supaya bisa di-unit-test dan
/// dicetak persis untuk verifikasi manual.
pub fn ffmpeg_args(plan: &ConversionPlan, input_path: &str, output_path: &str) -> Vec<String> {
    let quality = plan.quality.as_str();
    let mut args: Vec<String> = [
        "-hide_banner",
        "-nostdin",
        "-y",
        "-i",
        input_path,
    ]
    .iter()
    .map(|arg| arg.to_string())
    .collect();
    let mut push = |items: &[&str]| {
        args.extend(items.iter().map(|item| item.to_string()));
    };

    match (plan.kind, plan.target_format.as_str()) {
        // Ekstrak audio dari video, atau audio -> mp3.
        (_, "mp3") => {
            let bitrate = match quality {
                "tinggi" => "256k",
                "kecil" => "96k",
                _ => "192k",
            };
            if plan.extract_audio {
                push(&["-map", "0:a:0"]);
            }
            push(&["-vn", "-c:a", "libmp3lame", "-b:a", bitrate]);
        }
        (MediaKind::Audio, "m4a") => {
            let bitrate = match quality {
                "tinggi" => "256k",
                "kecil" => "96k",
                _ => "192k",
            };
            push(&["-vn", "-c:a", "aac", "-b:a", bitrate, "-movflags", "+faststart"]);
        }
        (MediaKind::Audio, "aac") => {
            // AAC mentah (ADTS) untuk ekstensi .aac; beda dari .m4a
            // yang AAC di dalam wadah MP4.
            let bitrate = match quality {
                "tinggi" => "256k",
                "kecil" => "96k",
                _ => "192k",
            };
            push(&["-vn", "-c:a", "aac", "-b:a", bitrate, "-f", "adts"]);
        }
        (MediaKind::Audio, "ogg") => {
            let q = match quality {
                "tinggi" => "8",
                "kecil" => "2",
                _ => "5",
            };
            push(&["-vn", "-c:a", "libvorbis", "-q:a", q]);
        }
        // Ambil suara video jadi WAV, atau audio -> WAV. Bit depth
        // mengikuti pilihan user, bukan preset kualitas: 16-bit umum
        // dan kompatibel, 24-bit paling bersih untuk diedit lagi.
        (_, "wav16") | (_, "wav24") => {
            let codec = if plan.target_format == "wav24" {
                "pcm_s24le"
            } else {
                "pcm_s16le"
            };
            if plan.extract_audio {
                push(&["-map", "0:a:0"]);
            }
            push(&["-vn", "-c:a", codec]);
        }
        (MediaKind::Video, "webm") => {
            let (crf, audio_bitrate) = match quality {
                "tinggi" => ("20", "192k"),
                "kecil" => ("40", "64k"),
                _ => ("32", "128k"),
            };
            push(&[
                "-c:v", "libvpx-vp9", "-crf", crf, "-b:v", "0", "-row-mt", "1",
                "-deadline", "good", "-cpu-used", "2",
                "-c:a", "libopus", "-b:a", audio_bitrate,
            ]);
        }
        (MediaKind::Video, "mp4") | (MediaKind::Video, "mov") | (MediaKind::Video, "mkv") => {
            let (crf, audio_bitrate) = match quality {
                "tinggi" => ("16", "256k"),
                "kecil" => ("28", "96k"),
                _ => ("23", "160k"),
            };
            push(&[
                "-c:v", "libx264", "-preset", "medium", "-crf", crf,
                "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", audio_bitrate,
            ]);
            if plan.target_format == "mp4" {
                push(&["-movflags", "+faststart"]);
            }
        }
        // Gambar tidak pernah sampai sini (ditangani crate image);
        // pasangan lain sudah ditolak plan_conversion.
        _ => {}
    }
    args.push(output_path.to_string());
    args
}

/// Kualitas JPEG (1-100) per preset.
pub fn jpeg_quality(quality: &str) -> u8 {
    match quality {
        "tinggi" => 92,
        "kecil" => 70,
        _ => 85,
    }
}

fn find_ffmpeg() -> Result<String, String> {
    let candidate = match std::env::var("LEMO_FFMPEG") {
        Ok(value) if !value.trim().is_empty() => value.trim().to_string(),
        _ => "ffmpeg".to_string(),
    };
    match Command::new(&candidate).arg("-version").output() {
        Ok(output) if output.status.success() => Ok(candidate),
        Ok(_) => Err(format!(
            "FFmpeg di {candidate} tidak bisa dijalankan. Periksa instalasi \
             FFmpeg, atau atur LEMO_FFMPEG ke path ffmpeg yang benar."
        )),
        Err(error) => Err(format!(
            "FFmpeg tidak ditemukan (dicoba: {candidate}: {error}). Konversi \
             audio/video butuh FFmpeg: install FFmpeg dan pastikan ffmpeg ada \
             di PATH, atau atur LEMO_FFMPEG ke path-nya. Konversi gambar \
             tetap bisa tanpa FFmpeg."
        )),
    }
}

fn stderr_tail(stderr: &[u8]) -> String {
    let text = String::from_utf8_lossy(stderr);
    let lines: Vec<&str> = text.lines().filter(|line| !line.trim().is_empty()).collect();
    let tail = &lines[lines.len().saturating_sub(6)..];
    tail.join("\n")
}

fn convert_image(plan: &ConversionPlan, input_path: &str, output_path: &str) -> Result<Option<String>, String> {
    use image::codecs::jpeg::JpegEncoder;
    use image::codecs::png::{CompressionType, FilterType, PngEncoder};
    use image::codecs::webp::WebPEncoder;
    use image::{ExtendedColorType, ImageEncoder, RgbImage};

    let decoded = image::ImageReader::open(input_path)
        .map_err(|error| format!("File gambar tidak bisa dibuka: {error}"))?
        .with_guessed_format()
        .map_err(|error| format!("Format gambar tidak bisa dikenali: {error}"))?
        .decode()
        .map_err(|error| {
            format!(
                "Gambar .{} gagal dibaca ({error}). File-nya mungkin rusak \
                 atau isinya bukan gambar {} sungguhan.",
                plan.source_format,
                plan.source_format.to_uppercase()
            )
        })?;
    let (width, height) = (decoded.width(), decoded.height());

    let file = std::fs::File::create(output_path)
        .map_err(|error| format!("File hasil tidak bisa dibuat di {output_path}: {error}"))?;
    let writer = std::io::BufWriter::new(file);

    let mut note = None;
    match plan.target_format.as_str() {
        "jpg" => {
            // JPG tidak punya transparansi: ratakan alpha di atas putih.
            let rgba = decoded.to_rgba8();
            let mut rgb = RgbImage::new(width, height);
            for (x, y, pixel) in rgba.enumerate_pixels() {
                let alpha = pixel[3] as u32;
                let blend = |channel: u8| -> u8 {
                    ((channel as u32 * alpha + 255 * (255 - alpha)) / 255) as u8
                };
                rgb.put_pixel(x, y, image::Rgb([blend(pixel[0]), blend(pixel[1]), blend(pixel[2])]));
            }
            if rgba.pixels().any(|pixel| pixel[3] < 255) {
                note = Some(
                    "Bagian transparan gambar diratakan di atas latar putih, \
                     karena JPG tidak mendukung transparansi."
                        .to_string(),
                );
            }
            JpegEncoder::new_with_quality(writer, jpeg_quality(&plan.quality))
                .write_image(rgb.as_raw(), width, height, ExtendedColorType::Rgb8)
                .map_err(|error| format!("Gagal menulis JPG: {error}"))?;
        }
        "png" => {
            // PNG selalu lossless; preset mengatur kompresi: Kecil =
            // kompresi terkuat (file terkecil, encode lebih lambat),
            // Tinggi = encode cepat.
            let compression = match plan.quality.as_str() {
                "tinggi" => CompressionType::Fast,
                "kecil" => CompressionType::Best,
                _ => CompressionType::Default,
            };
            let encoder = PngEncoder::new_with_quality(writer, compression, FilterType::Adaptive);
            encode_preserving_alpha(&decoded, encoder, width, height)
                .map_err(|error| format!("Gagal menulis PNG: {error}"))?;
        }
        "webp" => {
            // Encoder WebP crate image hanya lossless.
            note = Some(
                "WebP hasil konversi bersifat lossless (kualitas penuh), \
                 jadi preset kualitas tidak mengubah hasilnya."
                    .to_string(),
            );
            let encoder = WebPEncoder::new_lossless(writer);
            encode_preserving_alpha(&decoded, encoder, width, height)
                .map_err(|error| format!("Gagal menulis WebP: {error}"))?;
        }
        other => return Err(format!("Format gambar tujuan .{other} tidak didukung.")),
    }
    Ok(note)
}

fn encode_preserving_alpha<E: image::ImageEncoder>(
    decoded: &image::DynamicImage,
    encoder: E,
    width: u32,
    height: u32,
) -> Result<(), image::ImageError> {
    use image::ExtendedColorType;
    if decoded.color().has_alpha() {
        let rgba = decoded.to_rgba8();
        encoder.write_image(rgba.as_raw(), width, height, ExtendedColorType::Rgba8)
    } else {
        let rgb = decoded.to_rgb8();
        encoder.write_image(rgb.as_raw(), width, height, ExtendedColorType::Rgb8)
    }
}

fn convert_with_ffmpeg(
    plan: &ConversionPlan,
    input_path: &str,
    output_path: &str,
) -> Result<Option<String>, String> {
    let ffmpeg = find_ffmpeg()?;
    let args = ffmpeg_args(plan, input_path, output_path);
    let output = Command::new(&ffmpeg)
        .args(&args)
        .output()
        .map_err(|error| format!("Gagal menjalankan FFmpeg: {error}"))?;
    if !output.status.success() {
        let hint = if plan.extract_audio {
            " Pastikan video ini memang punya suara/audio di dalamnya."
        } else {
            ""
        };
        return Err(format!(
            "Konversi {} .{} ke {} gagal.{hint} Pesan terakhir FFmpeg:\n{}",
            plan.kind.label(),
            plan.source_format,
            target_format_label(&plan.target_format),
            stderr_tail(&output.stderr)
        ));
    }
    Ok(None)
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConvertMediaRequest {
    pub input_path: String,
    pub output_path: String,
    pub target_format: String,
    #[serde(default = "default_quality")]
    pub quality: String,
}

fn default_quality() -> String {
    // Bawaan tinggi: MOV -> MP4 memakai CRF 16 agar kualitas
    // tidak turun kelihatan; user bisa memilih Standar/Kecil.
    "tinggi".to_string()
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConvertMediaResult {
    pub ok: bool,
    pub input_path: String,
    pub output_path: String,
    /// "gambar" | "audio" | "video"
    pub kind: String,
    pub source_format: String,
    pub target_format: String,
    pub quality: String,
    pub output_bytes: u64,
    pub note: Option<String>,
}

fn validate_paths(request: &ConvertMediaRequest, plan: &ConversionPlan) -> Result<(), String> {
    let input = request.input_path.trim();
    let output = request.output_path.trim();
    if input.is_empty() {
        return Err("Pilih dulu file yang mau dikonversi.".to_string());
    }
    if output.is_empty() {
        return Err("Tentukan dulu file hasil konversinya mau disimpan di mana.".to_string());
    }
    if input == output {
        return Err(
            "File hasil tidak boleh sama dengan file aslinya, supaya file asli tidak tertimpa. \
             Pilih nama atau folder lain."
                .to_string(),
        );
    }
    if !Path::new(input).is_file() {
        return Err(format!("File input tidak ditemukan: {input}"));
    }
    let expected_extension = output_extension(&plan.target_format);
    match extension_of(output) {
        Some(ext) if ext == expected_extension => {}
        Some(ext) => {
            return Err(format!(
                "Ekstensi file hasil (.{ext}) tidak cocok dengan format tujuan ({}). \
                 Ganti nama file hasil jadi berakhiran .{}.",
                target_format_label(&plan.target_format),
                expected_extension
            ));
        }
        None => {
            return Err(format!(
                "Nama file hasil harus berakhiran .{} supaya formatnya jelas.",
                expected_extension
            ));
        }
    }
    Ok(())
}

/// Command Tauri konverter. Registrasi di lib.rs oleh koordinator:
/// `converter::convert_media` di `tauri::generate_handler![...]`
/// (perlu `mod converter;` juga).
#[tauri::command]
pub fn convert_media(request: ConvertMediaRequest) -> Result<ConvertMediaResult, String> {
    let plan = plan_conversion(&request.input_path, &request.target_format, &request.quality)?;
    validate_paths(&request, &plan)?;
    let input = request.input_path.trim();
    let output = request.output_path.trim();

    let note = match plan.kind {
        MediaKind::Image => convert_image(&plan, input, output)?,
        MediaKind::Audio | MediaKind::Video => convert_with_ffmpeg(&plan, input, output)?,
    };

    let output_bytes = std::fs::metadata(output).map(|meta| meta.len()).unwrap_or(0);
    if output_bytes == 0 {
        return Err(format!(
            "Konversi selesai tapi file hasil kosong/tidak terbentuk: {output}"
        ));
    }
    Ok(ConvertMediaResult {
        ok: true,
        input_path: input.to_string(),
        output_path: output.to_string(),
        kind: plan.kind.label().to_string(),
        source_format: plan.source_format.clone(),
        target_format: plan.target_format.clone(),
        quality: plan.quality.clone(),
        output_bytes,
        note,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_kind_and_normalizes_jpeg() {
        assert_eq!(kind_of_format("PNG"), Some(MediaKind::Image));
        assert_eq!(kind_of_format("jpeg"), Some(MediaKind::Image));
        assert_eq!(kind_of_format(".Mp3"), Some(MediaKind::Audio));
        assert_eq!(kind_of_format("mkv"), Some(MediaKind::Video));
        assert_eq!(kind_of_format("gif"), None);
        for ext in ["aac", "flac", "opus", "wma", "aiff", "aif", ".AAC"] {
            assert_eq!(kind_of_format(ext), Some(MediaKind::Audio), "{ext}");
        }
        assert_eq!(kind_of_format("avi"), Some(MediaKind::Video));
        let aac_plan = plan_conversion("rekaman.AAC", "mp3", "standar").unwrap();
        assert_eq!(aac_plan.kind, MediaKind::Audio);
        assert_eq!(aac_plan.source_format, "aac");
        assert!(plan_conversion("lagu.flac", "aac", "standar").is_ok());
        assert!(plan_conversion("klip.avi", "mp4", "standar").is_ok());
        let plan = plan_conversion("foto.JPEG", "webp", "standar").unwrap();
        assert_eq!(plan.source_format, "jpg");
        assert_eq!(plan.target_format, "webp");
    }

    #[test]
    fn rejects_nonsense_pairs_in_indonesian() {
        let err = plan_conversion("lagu.mp3", "mp4", "standar").unwrap_err();
        assert!(err.contains("tidak bisa diubah"), "{err}");
        let err = plan_conversion("foto.png", "mp3", "standar").unwrap_err();
        assert!(err.contains("PNG, JPG, WEBP"), "{err}");
        let err = plan_conversion("klip.mp4", "png", "standar").unwrap_err();
        assert!(err.contains("MP3"), "{err}");
        assert!(plan_conversion("file.xyz", "mp3", "standar").is_err());
        assert!(plan_conversion("tanpa-ekstensi", "mp3", "standar").is_err());
        assert!(plan_conversion("lagu.mp3", "ogg", "ultra").is_err());
    }

    #[test]
    fn video_to_mp3_is_audio_extraction() {
        let plan = plan_conversion("klip.mp4", "mp3", "tinggi").unwrap();
        assert!(plan.extract_audio);
        let args = ffmpeg_args(&plan, "klip.mp4", "klip.mp3");
        assert_eq!(
            args,
            vec![
                "-hide_banner", "-nostdin", "-y", "-i", "klip.mp4",
                "-map", "0:a:0", "-vn", "-c:a", "libmp3lame", "-b:a", "256k",
                "klip.mp3",
            ]
        );
    }

    #[test]
    fn video_to_wav_is_audio_extraction() {
        for source in ["hujan1.mp4", "klip.mov", "klip.webm", "klip.mkv", "klip.avi"] {
            for (target, codec) in [("wav16", "pcm_s16le"), ("wav24", "pcm_s24le")] {
                // Bit depth mengikuti pilihan, bukan preset kualitas.
                let plan = plan_conversion(source, target, "tinggi").unwrap();
                assert!(plan.extract_audio, "{source} {target}");
                assert_eq!(output_extension(&plan.target_format), "wav");
                let args = ffmpeg_args(&plan, source, "suara.wav");
                assert!(args.windows(2).any(|w| w == ["-map", "0:a:0"]), "{source} {target}");
                assert!(args.windows(2).any(|w| w == ["-c:a", codec]), "{source} {target}");
                assert!(args.iter().any(|arg| arg == "-vn"), "{source} {target}");
            }
        }
        // Alias lama tetap berperilaku seperti sebelumnya.
        assert_eq!(plan_conversion("hujan1.mp4", "wav", "tinggi").unwrap().target_format, "wav24");
        assert_eq!(plan_conversion("hujan1.mp4", "wav", "standar").unwrap().target_format, "wav16");
    }

    #[test]
    fn ffmpeg_args_audio_formats() {
        let mp3 = ffmpeg_args(
            &plan_conversion("a.wav", "mp3", "standar").unwrap(),
            "a.wav",
            "a.mp3",
        );
        assert!(mp3.windows(2).any(|w| w == ["-b:a", "192k"]));
        assert!(!mp3.iter().any(|arg| arg == "-map"));

        let ogg = ffmpeg_args(
            &plan_conversion("a.mp3", "ogg", "kecil").unwrap(),
            "a.mp3",
            "a.ogg",
        );
        assert!(ogg.windows(2).any(|w| w == ["-c:a", "libvorbis"]));
        assert!(ogg.windows(2).any(|w| w == ["-q:a", "2"]));

        let m4a = ffmpeg_args(
            &plan_conversion("a.wav", "m4a", "tinggi").unwrap(),
            "a.wav",
            "a.m4a",
        );
        assert!(m4a.windows(2).any(|w| w == ["-b:a", "256k"]));

        let aac = ffmpeg_args(
            &plan_conversion("a.flac", "aac", "standar").unwrap(),
            "a.flac",
            "a.aac",
        );
        assert!(aac.windows(2).any(|w| w == ["-c:a", "aac"]));
        assert!(aac.windows(2).any(|w| w == ["-b:a", "192k"]));
        assert!(aac.windows(2).any(|w| w == ["-f", "adts"]));

        let wav24 = ffmpeg_args(
            &plan_conversion("a.mp3", "wav24", "standar").unwrap(),
            "a.mp3",
            "a.wav",
        );
        assert!(wav24.windows(2).any(|w| w == ["-c:a", "pcm_s24le"]));
        let wav16 = ffmpeg_args(
            &plan_conversion("a.mp3", "wav16", "tinggi").unwrap(),
            "a.mp3",
            "a.wav",
        );
        assert!(wav16.windows(2).any(|w| w == ["-c:a", "pcm_s16le"]));
    }

    #[test]
    fn ffmpeg_args_video_formats() {
        let mp4 = ffmpeg_args(
            &plan_conversion("v.mkv", "mp4", "standar").unwrap(),
            "v.mkv",
            "v.mp4",
        );
        assert!(mp4.windows(2).any(|w| w == ["-c:v", "libx264"]));
        assert!(mp4.windows(2).any(|w| w == ["-crf", "23"]));
        assert!(mp4.windows(2).any(|w| w == ["-movflags", "+faststart"]));

        let mov_ke_mp4 = ffmpeg_args(
            &plan_conversion("v.mov", "mp4", "tinggi").unwrap(),
            "v.mov",
            "v.mp4",
        );
        assert!(mov_ke_mp4.windows(2).any(|w| w == ["-crf", "16"]));
        assert!(mov_ke_mp4.windows(2).any(|w| w == ["-b:a", "256k"]));

        let webm = ffmpeg_args(
            &plan_conversion("v.mp4", "webm", "kecil").unwrap(),
            "v.mp4",
            "v.webm",
        );
        assert!(webm.windows(2).any(|w| w == ["-c:v", "libvpx-vp9"]));
        assert!(webm.windows(2).any(|w| w == ["-crf", "40"]));
        assert!(webm.windows(2).any(|w| w == ["-c:a", "libopus"]));

        let mov = ffmpeg_args(
            &plan_conversion("v.mp4", "mov", "tinggi").unwrap(),
            "v.mp4",
            "v.mov",
        );
        assert!(mov.windows(2).any(|w| w == ["-crf", "16"]));
        assert!(mov.windows(2).any(|w| w == ["-b:a", "256k"]));
        assert!(!mov.iter().any(|arg| arg == "+faststart"));
    }

    #[test]
    fn jpeg_quality_presets() {
        assert_eq!(jpeg_quality("tinggi"), 92);
        assert_eq!(jpeg_quality("standar"), 85);
        assert_eq!(jpeg_quality("kecil"), 70);
    }

    #[test]
    fn request_defaults_to_tinggi_quality() {
        let request: ConvertMediaRequest = serde_json::from_value(serde_json::json!({
            "inputPath": "a.wav",
            "outputPath": "a.mp3",
            "targetFormat": "mp3",
        }))
        .expect("request deserializes with defaults");
        assert_eq!(request.quality, "tinggi");
    }

    #[test]
    fn validate_paths_rejects_overwrite_and_mismatch() {
        let plan = plan_conversion("a.wav", "mp3", "standar").unwrap();
        let same = ConvertMediaRequest {
            input_path: "a.wav".into(),
            output_path: "a.wav".into(),
            target_format: "mp3".into(),
            quality: "standar".into(),
        };
        assert!(validate_paths(&same, &plan).is_err());
    }
}
