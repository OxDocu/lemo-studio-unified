//! Modul Unduh: unduh video/audio dari platform medsos (YouTube, TikTok,
//! Instagram, X, Facebook, dan situs lain yang didukung yt-dlp) serta file
//! langsung http/https.
//!
//! Mesin utama adalah **yt-dlp eksternal** yang dicari di PATH
//! (`yt-dlp` / `yt-dlp.exe` / `python -m yt_dlp`, bisa dioverride lewat env
//! `LEMO_YTDLP`). Binary yt-dlp TIDAK diunduh otomatis oleh aplikasi; bila
//! tidak ditemukan, pengguna diarahkan memasangnya sendiri (winget/pip).
//! URL yang jelas menunjuk file langsung (ekstensi .mp4/.mp3/.pdf/.zip/dll)
//! diunduh sendiri lewat reqwest, jadi tetap jalan tanpa yt-dlp.
//!
//! Batasan yang disengaja:
//! - Tidak memakai cookie browser / login (tidak ada `--cookies*`), jadi
//!   konten privat, berbayar, atau terproteksi DRM/login-wall tidak bisa
//!   dan tidak dicoba untuk dibypass.
//! - Playlist mati secara default (`--no-playlist`); hanya aktif bila
//!   pengguna mencentang opsinya sendiri.
//! - `--ignore-config` supaya file config yt-dlp di komputer pengguna
//!   (yang bisa berisi opsi berbahaya seperti `--exec`) tidak ikut terbaca.
//! - File hasil unduhan tidak pernah dieksekusi oleh aplikasi.
//!
//! Registrasi command dilakukan koordinator di `lib.rs`:
//! `pub mod downloader;` + `downloader::downloader_probe`,
//! `downloader::download_file`, `downloader::check_ytdlp_update`,
//! `downloader::update_ytdlp` di `generate_handler!`.

use serde::{Deserialize, Serialize};
use std::cmp::Ordering;
use std::collections::HashSet;
use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::mpsc;
use std::time::{Duration, Instant};

/// Event Tauri untuk progress unduhan (payload `DownloadProgress`).
pub const DOWNLOAD_PROGRESS_EVENT: &str = "download-file-progress";
/// Event Tauri untuk baris output saat update yt-dlp
/// (payload `YtDlpUpdateProgress`).
pub const YTDLP_UPDATE_PROGRESS_EVENT: &str = "ytdlp-update-progress";

/// Batas ukuran unduhan file langsung (jalur reqwest). Jalur yt-dlp tidak
/// dibatasi di sini karena yt-dlp yang mengelola file-nya sendiri.
const MAX_DIRECT_BYTES: u64 = 4 * 1024 * 1024 * 1024; // 4 GiB

const QUALITIES: [&str; 4] = ["best", "1080", "720", "480"];
const MODES: [&str; 2] = ["video", "audio"];

/// Ekstensi yang dianggap file langsung (diunduh via reqwest).
const DIRECT_EXTENSIONS: [&str; 24] = [
    "mp4", "mkv", "webm", "mov", "avi", "mp3", "m4a", "wav", "ogg", "flac", "pdf", "zip", "rar",
    "7z", "tar", "gz", "jpg", "jpeg", "png", "gif", "webp", "srt", "vtt", "ass",
];
/// Ekstensi video: bila mode audio dipilih, file ini tetap lewat yt-dlp
/// supaya audionya diekstrak jadi MP3.
const VIDEO_EXTENSIONS: [&str; 5] = ["mp4", "mkv", "webm", "mov", "avi"];

fn default_quality() -> String {
    "best".to_string()
}

fn default_mode() -> String {
    "video".to_string()
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadFileRequest {
    pub url: String,
    pub output_dir: String,
    /// "best" | "1080" | "720" | "480" (hanya untuk jalur yt-dlp).
    #[serde(default = "default_quality")]
    pub quality: String,
    /// "video" | "audio" (audio = MP3 saja).
    #[serde(default = "default_mode")]
    pub mode: String,
    /// Unduh seluruh playlist. Default false (`--no-playlist`).
    #[serde(default)]
    pub playlist: bool,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadedFile {
    pub path: String,
    pub file_name: String,
    pub size_bytes: u64,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadFileResult {
    pub ok: bool,
    /// "yt-dlp" atau "langsung" (reqwest).
    pub engine: String,
    pub files: Vec<DownloadedFile>,
    pub output_dir: String,
    pub message: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadProgress {
    /// "menyiapkan" | "mengunduh" | "menggabungkan" | "mengubah-audio" |
    /// "selesai" | "gagal"
    pub phase: String,
    pub percent: Option<f64>,
    pub downloaded_bytes: Option<u64>,
    pub total_bytes: Option<u64>,
    pub speed_bps: Option<f64>,
    pub eta_seconds: Option<u64>,
    pub file_name: Option<String>,
    pub message: String,
}

impl DownloadProgress {
    fn simple(phase: &str, message: impl Into<String>) -> Self {
        Self {
            phase: phase.to_string(),
            percent: None,
            downloaded_bytes: None,
            total_bytes: None,
            speed_bps: None,
            eta_seconds: None,
            file_name: None,
            message: message.into(),
        }
    }
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloaderProbe {
    pub ytdlp_available: bool,
    pub ytdlp_version: Option<String>,
    pub ytdlp_path: Option<String>,
    /// "standalone" | "pip" | "winget"
    pub install_kind: Option<String>,
    pub ffmpeg_available: bool,
    pub message: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct YtDlpUpdateCheck {
    pub installed_version: Option<String>,
    pub latest_version: String,
    pub update_available: bool,
    pub release_url: String,
    pub install_kind: Option<String>,
    pub message: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct YtDlpUpdateResult {
    pub ok: bool,
    pub previous_version: Option<String>,
    pub new_version: Option<String>,
    pub install_kind: String,
    /// Label perintah yang dijalankan, mis. "yt-dlp -U".
    pub command_label: String,
    pub message: String,
    pub output_tail: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct YtDlpUpdateProgress {
    pub message: String,
}

// --- Fungsi murni: validasi & klasifikasi URL ---

/// Validasi URL unduhan: wajib http/https dan punya host.
pub fn validate_download_url(raw: &str) -> Result<reqwest::Url, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("URL masih kosong. Tempel link video atau file dulu.".to_string());
    }
    let url = reqwest::Url::parse(trimmed).map_err(|_| {
        "URL tidak valid. Pastikan link diawali http:// atau https:// dan lengkap.".to_string()
    })?;
    match url.scheme() {
        "http" | "https" => {}
        other => {
            return Err(format!(
                "Skema \"{other}://\" tidak didukung. Hanya link http:// dan https:// yang bisa diunduh."
            ));
        }
    }
    if url.host_str().is_none_or(|host| host.is_empty()) {
        return Err("URL tidak punya alamat situs (host). Periksa lagi link-nya.".to_string());
    }
    Ok(url)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum DownloadEngine {
    /// File langsung, diunduh sendiri via reqwest.
    Direct,
    /// Platform medsos / halaman web, lewat yt-dlp.
    YtDlp,
}

/// Tentukan mesin unduh dari ekstensi path URL dan mode terpilih.
pub fn classify_url(url: &reqwest::Url, mode: &str) -> DownloadEngine {
    let extension = url
        .path_segments()
        .and_then(|mut segments| segments.next_back())
        .and_then(|segment| segment.rsplit_once('.').map(|(_, ext)| ext.to_lowercase()));
    match extension {
        Some(ext) if DIRECT_EXTENSIONS.contains(&ext.as_str()) => {
            if mode == "audio" && VIDEO_EXTENSIONS.contains(&ext.as_str()) {
                DownloadEngine::YtDlp
            } else {
                DownloadEngine::Direct
            }
        }
        _ => DownloadEngine::YtDlp,
    }
}

fn validate_request(request: &DownloadFileRequest) -> Result<reqwest::Url, String> {
    let url = validate_download_url(&request.url)?;
    if request.output_dir.trim().is_empty() {
        return Err("Folder tujuan belum dipilih.".to_string());
    }
    if !QUALITIES.contains(&request.quality.as_str()) {
        return Err(format!(
            "Kualitas \"{}\" tidak dikenal. Pilihan: terbaik, 1080p, 720p, 480p.",
            request.quality
        ));
    }
    if !MODES.contains(&request.mode.as_str()) {
        return Err(format!(
            "Mode \"{}\" tidak dikenal. Pilihan: video atau audio saja (MP3).",
            request.mode
        ));
    }
    Ok(url)
}

/// URL untuk ditampilkan ke pengguna: tanpa kredensial dan query string
/// (link bertanda tangan/token tidak ikut tersebar di pesan hasil).
pub fn redact_url(url: &reqwest::Url) -> String {
    let mut redacted = url.clone();
    let _ = redacted.set_username("");
    let _ = redacted.set_password(None);
    redacted.set_query(None);
    redacted.set_fragment(None);
    redacted.to_string()
}

// --- Fungsi murni: argumen yt-dlp ---

/// Format selector yt-dlp sesuai kualitas/mode. Video mengutamakan
/// MP4+M4A supaya hasil gabungannya kompatibel untuk editing.
pub fn ytdlp_format_selector(quality: &str, mode: &str) -> String {
    if mode == "audio" {
        return "ba/b".to_string();
    }
    match quality {
        "1080" | "720" | "480" => format!(
            "bv*[ext=mp4][height<={quality}]+ba[ext=m4a]/bv*[height<={quality}]+ba/b[height<={quality}]/bv*+ba/b"
        ),
        _ => "bv*[ext=mp4]+ba[ext=m4a]/bv*+ba/b".to_string(),
    }
}

/// Template nama file hasil yt-dlp di dalam folder tujuan.
pub fn ytdlp_output_template(output_dir: &str, playlist: bool) -> String {
    let dir = output_dir.trim_end_matches(['/', '\\']);
    if playlist {
        format!(
            "{dir}/%(playlist_title).100B/%(playlist_index)03d - %(title).120B [%(id)s].%(ext)s"
        )
    } else {
        format!("{dir}/%(title).150B [%(id)s].%(ext)s")
    }
}

/// Susun argumen yt-dlp. Murni (tanpa menjalankan proses) supaya bisa
/// di-unit-test. URL selalu argumen terakhir setelah `--` agar tidak bisa
/// ditafsirkan sebagai flag.
pub fn build_ytdlp_args(request: &DownloadFileRequest, url: &str) -> Vec<String> {
    let mut args: Vec<String> = vec![
        "--ignore-config".into(),
        "--no-warnings".into(),
        "--newline".into(),
        "--windows-filenames".into(),
        "--trim-filenames".into(),
        "180".into(),
        "--no-overwrites".into(),
        "--socket-timeout".into(),
        "30".into(),
        "--retries".into(),
        "3".into(),
        "--fragment-retries".into(),
        "3".into(),
        // Progress terstruktur untuk di-parse jadi persen di UI.
        "--progress-template".into(),
        "download:LEMO_PROGRESS %(progress._percent_str)s|%(progress.downloaded_bytes)s|%(progress.total_bytes)s|%(progress.total_bytes_estimate)s|%(progress.speed)s|%(progress.eta)s".into(),
        // Path file final setelah pindah/gabung/ekstrak.
        "--print".into(),
        "after_move:LEMO_FILE %(filepath)s".into(),
        "--no-quiet".into(),
    ];
    if request.playlist {
        args.push("--yes-playlist".into());
    } else {
        args.push("--no-playlist".into());
    }
    args.push("-f".into());
    args.push(ytdlp_format_selector(&request.quality, &request.mode));
    if request.mode == "audio" {
        args.push("-x".into());
        args.push("--audio-format".into());
        args.push("mp3".into());
        args.push("--audio-quality".into());
        args.push("0".into());
    } else {
        args.push("--merge-output-format".into());
        args.push("mp4".into());
    }
    args.push("-o".into());
    args.push(ytdlp_output_template(&request.output_dir, request.playlist));
    args.push("--".into());
    args.push(url.to_string());
    args
}

// --- Fungsi murni: parse output yt-dlp ---

#[derive(Clone, Debug, PartialEq)]
pub enum YtDlpLine {
    Progress {
        percent: Option<f64>,
        downloaded_bytes: Option<u64>,
        total_bytes: Option<u64>,
        speed_bps: Option<f64>,
        eta_seconds: Option<u64>,
    },
    /// Path file final dari `--print after_move`.
    FinalFile(String),
    /// File sudah ada sebelumnya, yt-dlp melewatinya (tidak ditimpa).
    AlreadyDownloaded(String),
    /// Nama file yang sedang diunduh/digabung/diekstrak.
    WorkingOn {
        phase: &'static str,
        file_name: String,
    },
}

fn parse_optional_u64(value: &str) -> Option<u64> {
    value.trim().parse::<u64>().ok()
}

fn parse_optional_f64(value: &str) -> Option<f64> {
    value.trim().parse::<f64>().ok()
}

fn file_name_of(path: &str) -> String {
    path.rsplit(['/', '\\'])
        .next()
        .unwrap_or(path)
        .trim_matches('"')
        .to_string()
}

/// Parse satu baris stdout yt-dlp. Baris yang tidak dikenal -> None.
pub fn parse_ytdlp_line(line: &str) -> Option<YtDlpLine> {
    let line = line.trim();
    if let Some(rest) = line.strip_prefix("LEMO_PROGRESS ") {
        let fields: Vec<&str> = rest.split('|').collect();
        if fields.len() != 6 {
            return None;
        }
        let percent = fields[0]
            .trim()
            .trim_end_matches('%')
            .trim()
            .parse::<f64>()
            .ok();
        return Some(YtDlpLine::Progress {
            percent,
            downloaded_bytes: parse_optional_u64(fields[1]),
            total_bytes: parse_optional_u64(fields[2])
                .or_else(|| parse_optional_u64(fields[3])),
            speed_bps: parse_optional_f64(fields[4]),
            eta_seconds: parse_optional_u64(fields[5]),
        });
    }
    if let Some(rest) = line.strip_prefix("LEMO_FILE ") {
        let path = rest.trim();
        if !path.is_empty() {
            return Some(YtDlpLine::FinalFile(path.to_string()));
        }
        return None;
    }
    if let Some(rest) = line.strip_prefix("[download] Destination: ") {
        return Some(YtDlpLine::WorkingOn {
            phase: "mengunduh",
            file_name: file_name_of(rest.trim()),
        });
    }
    if let Some(rest) = line.strip_prefix("[Merger] Merging formats into ") {
        return Some(YtDlpLine::WorkingOn {
            phase: "menggabungkan",
            file_name: file_name_of(rest.trim()),
        });
    }
    if let Some(rest) = line.strip_prefix("[ExtractAudio] Destination: ") {
        return Some(YtDlpLine::WorkingOn {
            phase: "mengubah-audio",
            file_name: file_name_of(rest.trim()),
        });
    }
    if line.starts_with("[download] ")
        && line.ends_with(" has already been downloaded")
    {
        let path = line
            .trim_start_matches("[download] ")
            .trim_end_matches(" has already been downloaded")
            .trim();
        if !path.is_empty() {
            return Some(YtDlpLine::AlreadyDownloaded(path.to_string()));
        }
    }
    None
}

/// Terjemahkan kegagalan yt-dlp jadi pesan Indonesia yang jujur.
/// Tidak ada saran bypass: konten privat/login/DRM dinyatakan tidak bisa.
pub fn map_ytdlp_error(output: &str) -> String {
    let lower = output.to_lowercase();
    if lower.contains("unsupported url") {
        return "Link ini tidak didukung yt-dlp. Pastikan link-nya link video/file publik, bukan halaman profil atau pencarian.".to_string();
    }
    if lower.contains("private video")
        || lower.contains("video is private")
        || lower.contains("this content isn't available")
        || lower.contains("login required")
        || lower.contains("sign in to confirm")
        || lower.contains("please log in")
        || lower.contains("cookies")
    {
        return "Konten ini privat atau butuh login. Downloader ini tidak memakai cookie/login, jadi konten seperti itu tidak bisa diunduh.".to_string();
    }
    if lower.contains("drm") {
        return "Konten ini terproteksi DRM dan tidak bisa diunduh.".to_string();
    }
    if lower.contains("http error 404") || lower.contains("video unavailable") {
        return "Video tidak ditemukan (404/tidak tersedia). Mungkin sudah dihapus atau link-nya salah.".to_string();
    }
    if lower.contains("http error 403") {
        return "Server menolak unduhan (HTTP 403). Coba lagi nanti, atau periksa apakah kontennya memang publik.".to_string();
    }
    if lower.contains("http error 429") || lower.contains("too many requests") {
        return "Terlalu banyak permintaan (HTTP 429). Tunggu beberapa menit lalu coba lagi.".to_string();
    }
    if lower.contains("requested format is not available") {
        return "Kualitas yang dipilih tidak tersedia untuk video ini. Coba kualitas \"Terbaik\".".to_string();
    }
    if lower.contains("unable to obtain file audio codec")
        || lower.contains("does not contain any audio")
        || lower.contains("no audio")
    {
        return "Video ini tidak punya suara, jadi tidak bisa dibuat MP3. Coba mode Video.".to_string();
    }
    if lower.contains("ffmpeg") && (lower.contains("not found") || lower.contains("not installed")) {
        return "FFmpeg tidak ditemukan, padahal dibutuhkan untuk menggabungkan video+audio / membuat MP3. Install FFmpeg lalu coba lagi.".to_string();
    }
    if lower.contains("unable to download")
        || lower.contains("timed out")
        || lower.contains("connection")
        || lower.contains("network")
    {
        return "Gagal terhubung ke server. Periksa koneksi internet lalu coba lagi.".to_string();
    }
    let tail: String = output
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .last()
        .unwrap_or("yt-dlp gagal tanpa pesan.")
        .chars()
        .take(300)
        .collect();
    format!("Unduhan gagal. Detail yt-dlp: {tail}")
}

// --- Fungsi murni: nama file (jalur file langsung) ---

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out: Vec<u8> = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%'
            && index + 2 < bytes.len()
            && let (Some(high), Some(low)) = (
                (bytes[index + 1] as char).to_digit(16),
                (bytes[index + 2] as char).to_digit(16),
            )
        {
            out.push((high * 16 + low) as u8);
            index += 3;
        } else {
            out.push(bytes[index]);
            index += 1;
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Bersihkan nama file dari server/URL: buang komponen path (anti
/// traversal), karakter ilegal Windows, nama reserved, dan batasi panjang.
/// None bila tidak ada sisa yang aman dipakai.
pub fn sanitize_file_name(raw: &str) -> Option<String> {
    let last_segment = raw.rsplit(['/', '\\']).next().unwrap_or(raw);
    let cleaned: String = last_segment
        .chars()
        .map(|ch| {
            if ch.is_control() || matches!(ch, '<' | '>' | ':' | '"' | '|' | '?' | '*') {
                '_'
            } else {
                ch
            }
        })
        .collect();
    let cleaned = cleaned.trim().trim_matches('.').trim().to_string();
    if cleaned.is_empty() || cleaned == "." || cleaned == ".." {
        return None;
    }
    let (stem, extension) = split_extension(&cleaned);
    let stem = if is_windows_reserved_name(stem) {
        format!("_{stem}")
    } else {
        stem.to_string()
    };
    let name = match extension {
        Some(ext) => format!("{stem}.{ext}"),
        None => stem,
    };
    Some(truncate_file_name(&name, 180))
}

fn split_extension(name: &str) -> (&str, Option<&str>) {
    match name.rsplit_once('.') {
        Some((stem, ext)) if !stem.is_empty() && !ext.is_empty() && ext.len() <= 10 => {
            (stem, Some(ext))
        }
        _ => (name, None),
    }
}

fn is_windows_reserved_name(stem: &str) -> bool {
    let upper = stem.trim().to_uppercase();
    matches!(upper.as_str(), "CON" | "PRN" | "AUX" | "NUL")
        || (upper.len() == 4
            && (upper.starts_with("COM") || upper.starts_with("LPT"))
            && upper[3..].chars().all(|ch| ch.is_ascii_digit() && ch != '0'))
}

fn truncate_file_name(name: &str, max_chars: usize) -> String {
    if name.chars().count() <= max_chars {
        return name.to_string();
    }
    let (stem, extension) = split_extension(name);
    match extension {
        Some(ext) => {
            let keep = max_chars.saturating_sub(ext.chars().count() + 1);
            let stem: String = stem.chars().take(keep).collect();
            format!("{}.{}", stem.trim_end(), ext)
        }
        None => name.chars().take(max_chars).collect::<String>().trim_end().to_string(),
    }
}

/// Ambil nama file dari header Content-Disposition (filename* RFC 5987
/// didahulukan, lalu filename biasa), sudah disanitasi.
pub fn file_name_from_content_disposition(header: &str) -> Option<String> {
    let mut plain: Option<String> = None;
    for part in header.split(';') {
        let part = part.trim();
        if let Some(value) = part.strip_prefix("filename*=") {
            // Bentuk: UTF-8''nama%20file.mp4
            let encoded = value.rsplit('\'').next().unwrap_or(value);
            if let Some(name) = sanitize_file_name(&percent_decode(encoded.trim_matches('"'))) {
                return Some(name);
            }
        } else if let Some(value) = part.strip_prefix("filename=") {
            plain = sanitize_file_name(value.trim().trim_matches('"'));
        }
    }
    plain
}

/// Nama file dari segmen terakhir path URL, sudah disanitasi.
pub fn file_name_from_url(url: &reqwest::Url) -> Option<String> {
    let segment = url
        .path_segments()?
        .filter(|segment| !segment.is_empty())
        .next_back()?;
    sanitize_file_name(&percent_decode(segment))
}

fn extension_for_content_type(content_type: &str) -> Option<&'static str> {
    let mime = content_type
        .split(';')
        .next()
        .unwrap_or("")
        .trim()
        .to_lowercase();
    match mime.as_str() {
        "video/mp4" => Some("mp4"),
        "video/webm" => Some("webm"),
        "audio/mpeg" => Some("mp3"),
        "audio/mp4" => Some("m4a"),
        "image/jpeg" => Some("jpg"),
        "image/png" => Some("png"),
        "image/webp" => Some("webp"),
        "application/pdf" => Some("pdf"),
        "application/zip" => Some("zip"),
        "text/plain" => Some("txt"),
        _ => None,
    }
}

/// Path tujuan yang belum ada: bila `nama.ext` sudah ada, pakai
/// `nama (1).ext`, `nama (2).ext`, dst. File lama tidak pernah ditimpa.
/// `exists` diinjeksikan supaya murni dan bisa di-unit-test.
pub fn unique_destination(
    dir: &Path,
    file_name: &str,
    exists: &dyn Fn(&Path) -> bool,
) -> PathBuf {
    let candidate = dir.join(file_name);
    if !exists(&candidate) {
        return candidate;
    }
    let (stem, extension) = split_extension(file_name);
    let mut counter = 1u32;
    loop {
        let name = match extension {
            Some(ext) => format!("{stem} ({counter}).{ext}"),
            None => format!("{stem} ({counter})"),
        };
        let candidate = dir.join(name);
        if !exists(&candidate) {
            return candidate;
        }
        counter += 1;
    }
}

// --- Deteksi yt-dlp & cara install ---

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum InstallKind {
    Standalone,
    Pip,
    Winget,
}

impl InstallKind {
    pub fn as_str(&self) -> &'static str {
        match self {
            InstallKind::Standalone => "standalone",
            InstallKind::Pip => "pip",
            InstallKind::Winget => "winget",
        }
    }
}

#[derive(Clone, Debug)]
pub struct YtDlpInstall {
    /// Program yang dijalankan (path binary atau nama python).
    pub program: String,
    /// Argumen awalan, mis. ["-m", "yt_dlp"] untuk jalur python.
    pub prefix_args: Vec<String>,
    /// Python untuk update pip, bila relevan.
    pub python: Option<String>,
    pub kind: InstallKind,
    pub version: String,
    /// Label untuk ditampilkan, mis. path yt-dlp.exe.
    pub display_path: String,
}

#[derive(Clone, Debug, PartialEq)]
pub struct YtDlpCandidate {
    pub program: String,
    pub prefix_args: Vec<String>,
    pub python: Option<String>,
    /// true bila program adalah path file yang harus ada di disk.
    pub must_exist: bool,
}

/// Daftar kandidat yt-dlp berurutan: override env `LEMO_YTDLP` (bila diisi,
/// hanya itu yang dipakai supaya kesalahan konfigurasi jelas), lalu binary
/// di PATH, lalu `python -m yt_dlp`. Murni untuk unit test.
pub fn ytdlp_candidates(
    env_override: Option<&str>,
    path_var: Option<&str>,
    windows: bool,
) -> Vec<YtDlpCandidate> {
    if let Some(override_path) = env_override.map(str::trim).filter(|value| !value.is_empty()) {
        return vec![YtDlpCandidate {
            program: override_path.to_string(),
            prefix_args: Vec::new(),
            python: None,
            must_exist: override_path.contains(['/', '\\']),
        }];
    }
    let mut candidates = Vec::new();
    let binary_names: &[&str] = if windows {
        &["yt-dlp.exe", "yt-dlp"]
    } else {
        &["yt-dlp"]
    };
    if let Some(path_var) = path_var {
        let separator = if windows { ';' } else { ':' };
        for dir in path_var.split(separator).filter(|dir| !dir.trim().is_empty()) {
            for name in binary_names {
                let joined = if dir.ends_with(['/', '\\']) {
                    format!("{dir}{name}")
                } else if windows {
                    format!("{dir}\\{name}")
                } else {
                    format!("{dir}/{name}")
                };
                candidates.push(YtDlpCandidate {
                    program: joined,
                    prefix_args: Vec::new(),
                    python: None,
                    must_exist: true,
                });
            }
        }
    }
    let pythons: &[&str] = if windows {
        &["python", "py", "python3"]
    } else {
        &["python3", "python"]
    };
    for python in pythons {
        candidates.push(YtDlpCandidate {
            program: python.to_string(),
            prefix_args: vec!["-m".to_string(), "yt_dlp".to_string()],
            python: Some(python.to_string()),
            must_exist: false,
        });
    }
    candidates
}

/// Klasifikasi cara install dari path program. Heuristik:
/// jalur `python -m yt_dlp` dan binary di folder `Scripts` milik Python
/// dianggap pip; path mengandung WinGet dianggap winget; sisanya
/// standalone. Mengembalikan (kind, python untuk update pip bila ada).
pub fn classify_install(program: &str, via_python_module: bool) -> (InstallKind, Option<String>) {
    if via_python_module {
        return (InstallKind::Pip, Some(program.to_string()));
    }
    let lower = program.to_lowercase().replace('\\', "/");
    if lower.contains("winget") {
        return (InstallKind::Winget, None);
    }
    let parts: Vec<&str> = lower.split('/').collect();
    if parts.len() >= 3 && parts[parts.len() - 2] == "scripts" {
        // .../Python312/Scripts/yt-dlp.exe -> .../Python312/python.exe
        let original_parts: Vec<&str> = program.split(['/', '\\']).collect();
        let root = original_parts[..original_parts.len() - 2].join("\\");
        return (InstallKind::Pip, Some(format!("{root}\\python.exe")));
    }
    (InstallKind::Standalone, None)
}

fn run_capture(program: &str, args: &[String]) -> Result<(bool, String), String> {
    let mut command = Command::new(program);
    command.args(args);
    hide_console_window(&mut command);
    let output = command
        .output()
        .map_err(|error| format!("Tidak bisa menjalankan {program}: {error}"))?;
    let mut text = String::from_utf8_lossy(&output.stdout).into_owned();
    let stderr = String::from_utf8_lossy(&output.stderr);
    if !stderr.trim().is_empty() {
        if !text.is_empty() && !text.ends_with('\n') {
            text.push('\n');
        }
        text.push_str(&stderr);
    }
    Ok((output.status.success(), text))
}

#[cfg(windows)]
fn hide_console_window(command: &mut Command) {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    command.creation_flags(CREATE_NO_WINDOW);
}

#[cfg(not(windows))]
fn hide_console_window(_command: &mut Command) {}

/// Cari yt-dlp yang benar-benar jalan (dicek `--version`-nya).
pub fn find_ytdlp() -> Option<YtDlpInstall> {
    let env_override = std::env::var("LEMO_YTDLP").ok();
    let path_var = std::env::var("PATH").ok();
    let candidates = ytdlp_candidates(
        env_override.as_deref(),
        path_var.as_deref(),
        cfg!(windows),
    );
    for candidate in candidates {
        if candidate.must_exist && !Path::new(&candidate.program).is_file() {
            continue;
        }
        let mut args = candidate.prefix_args.clone();
        args.push("--version".to_string());
        let Ok((success, output)) = run_capture(&candidate.program, &args) else {
            continue;
        };
        if !success {
            continue;
        }
        let version = output.lines().next().unwrap_or("").trim().to_string();
        if version.is_empty() {
            continue;
        }
        let (kind, python_from_path) =
            classify_install(&candidate.program, candidate.python.is_some());
        let python = candidate.python.clone().or(python_from_path);
        let display_path = if candidate.prefix_args.is_empty() {
            candidate.program.clone()
        } else {
            format!("{} -m yt_dlp", candidate.program)
        };
        return Some(YtDlpInstall {
            program: candidate.program,
            prefix_args: candidate.prefix_args,
            python,
            kind,
            version,
            display_path,
        });
    }
    None
}

fn ffmpeg_available() -> bool {
    let names: &[&str] = if cfg!(windows) {
        &["ffmpeg.exe", "ffmpeg"]
    } else {
        &["ffmpeg"]
    };
    let Some(path_var) = std::env::var_os("PATH") else {
        return false;
    };
    std::env::split_paths(&path_var).any(|dir| names.iter().any(|name| dir.join(name).is_file()))
}

const YTDLP_INSTALL_HINT: &str = "yt-dlp belum terpasang. Install dulu salah satu: \
    `winget install yt-dlp.yt-dlp` (Windows) atau `pip install yt-dlp`, \
    lalu buka lagi halaman ini. Link file langsung (.mp4/.mp3/.pdf/dll) \
    tetap bisa diunduh tanpa yt-dlp.";

pub fn downloader_probe_inner() -> DownloaderProbe {
    let ffmpeg = ffmpeg_available();
    match find_ytdlp() {
        Some(install) => DownloaderProbe {
            ytdlp_available: true,
            message: if ffmpeg {
                format!("yt-dlp {} siap dipakai.", install.version)
            } else {
                format!(
                    "yt-dlp {} siap, tapi FFmpeg tidak ditemukan. FFmpeg dibutuhkan untuk menggabungkan video+audio dan membuat MP3.",
                    install.version
                )
            },
            ytdlp_version: Some(install.version),
            ytdlp_path: Some(install.display_path),
            install_kind: Some(install.kind.as_str().to_string()),
            ffmpeg_available: ffmpeg,
        },
        None => DownloaderProbe {
            ytdlp_available: false,
            ytdlp_version: None,
            ytdlp_path: None,
            install_kind: None,
            ffmpeg_available: ffmpeg,
            message: YTDLP_INSTALL_HINT.to_string(),
        },
    }
}

// --- Fungsi murni: versi & perintah update ---

/// Bandingkan versi yt-dlp format tanggal (mis. "2025.09.26",
/// "2025.09.26.123456", boleh berawalan "v"). Komponen numerik
/// dibandingkan sebagai angka; komponen hilang dianggap 0.
pub fn compare_versions(installed: &str, latest: &str) -> Ordering {
    fn components(version: &str) -> Vec<String> {
        version
            .trim()
            .trim_start_matches(['v', 'V'])
            .split(['.', '-', '_'])
            .map(|part| part.trim().to_string())
            .collect()
    }
    let installed_parts = components(installed);
    let latest_parts = components(latest);
    let len = installed_parts.len().max(latest_parts.len());
    for index in 0..len {
        let a = installed_parts.get(index).map(String::as_str).unwrap_or("0");
        let b = latest_parts.get(index).map(String::as_str).unwrap_or("0");
        let ordering = match (a.parse::<u64>(), b.parse::<u64>()) {
            (Ok(a_num), Ok(b_num)) => a_num.cmp(&b_num),
            _ => a.cmp(b),
        };
        if ordering != Ordering::Equal {
            return ordering;
        }
    }
    Ordering::Equal
}

/// Perintah update sesuai cara install. Murni untuk unit test.
/// Mengembalikan (program, argumen, label tampilan).
pub fn build_update_command(install: &YtDlpInstall) -> (String, Vec<String>, String) {
    match install.kind {
        InstallKind::Pip => {
            let python = install
                .python
                .clone()
                .unwrap_or_else(|| "python".to_string());
            (
                python.clone(),
                vec![
                    "-m".into(),
                    "pip".into(),
                    "install".into(),
                    "-U".into(),
                    "yt-dlp".into(),
                ],
                format!("{python} -m pip install -U yt-dlp"),
            )
        }
        InstallKind::Winget => (
            "winget".to_string(),
            vec![
                "upgrade".into(),
                "--id".into(),
                "yt-dlp.yt-dlp".into(),
                "--accept-source-agreements".into(),
                "--accept-package-agreements".into(),
            ],
            "winget upgrade --id yt-dlp.yt-dlp".to_string(),
        ),
        InstallKind::Standalone => {
            let mut args = install.prefix_args.clone();
            args.push("-U".to_string());
            (
                install.program.clone(),
                args,
                format!("{} -U", install.display_path),
            )
        }
    }
}

/// Pesan Indonesia bila perintah update gagal, termasuk penolakan
/// self-update karena dikelola package manager.
pub fn map_update_error(kind: InstallKind, output: &str) -> String {
    let lower = output.to_lowercase();
    if lower.contains("installed yt-dlp with pip")
        || lower.contains("using the wheel from pypi")
        || lower.contains("package manager")
    {
        return "yt-dlp ini dipasang lewat pip/package manager, jadi tidak bisa update sendiri. Jalankan `pip install -U yt-dlp` (atau `winget upgrade yt-dlp.yt-dlp` bila dari winget).".to_string();
    }
    if lower.contains("no applicable update")
        || lower.contains("no installed package found")
    {
        return "winget tidak menemukan paket yt-dlp untuk di-upgrade. Coba manual: `winget upgrade yt-dlp.yt-dlp`.".to_string();
    }
    if lower.contains("permission denied") || lower.contains("access is denied") {
        return "Tidak ada izin menulis ke lokasi yt-dlp. Coba jalankan update manual dari terminal, atau install ulang yt-dlp untuk user ini saja.".to_string();
    }
    if lower.contains("externally-managed-environment") {
        return "Python di sistem ini menolak pip install global (externally-managed). Pakai `pipx upgrade yt-dlp` atau install yt-dlp lewat winget.".to_string();
    }
    let tail: String = output
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .last()
        .unwrap_or("Perintah update gagal tanpa pesan.")
        .chars()
        .take(300)
        .collect();
    let _ = kind;
    format!("Update yt-dlp gagal. Detail: {tail}")
}

// --- Eksekusi: unduh via yt-dlp ---

fn snapshot_dir(dir: &Path) -> HashSet<PathBuf> {
    let mut entries = HashSet::new();
    if let Ok(read_dir) = std::fs::read_dir(dir) {
        for entry in read_dir.flatten() {
            entries.insert(entry.path());
        }
    }
    entries
}

fn downloaded_file_info(path: &Path) -> Option<DownloadedFile> {
    let metadata = std::fs::metadata(path).ok()?;
    if !metadata.is_file() {
        return None;
    }
    Some(DownloadedFile {
        path: path.to_string_lossy().into_owned(),
        file_name: path
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_default(),
        size_bytes: metadata.len(),
    })
}

pub(crate) fn download_with_ytdlp(
    install: &YtDlpInstall,
    request: &DownloadFileRequest,
    url: &str,
    progress: &mut dyn FnMut(DownloadProgress),
) -> Result<DownloadFileResult, String> {
    let output_dir = PathBuf::from(request.output_dir.trim());
    let before = snapshot_dir(&output_dir);

    let mut args = install.prefix_args.clone();
    args.extend(build_ytdlp_args(request, url));

    progress(DownloadProgress::simple(
        "menyiapkan",
        format!("Menyiapkan unduhan dengan yt-dlp {}…", install.version),
    ));

    let mut command = Command::new(&install.program);
    command
        .args(&args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    hide_console_window(&mut command);
    let mut child = command.spawn().map_err(|error| {
        format!(
            "Tidak bisa menjalankan yt-dlp ({}): {error}",
            install.display_path
        )
    })?;

    let (sender, receiver) = mpsc::channel::<(bool, String)>();
    let mut readers = Vec::new();
    if let Some(stdout) = child.stdout.take() {
        let sender = sender.clone();
        readers.push(std::thread::spawn(move || {
            for line in BufReader::new(stdout).lines().map_while(Result::ok) {
                if sender.send((false, line)).is_err() {
                    break;
                }
            }
        }));
    }
    if let Some(stderr) = child.stderr.take() {
        let sender = sender.clone();
        readers.push(std::thread::spawn(move || {
            for line in BufReader::new(stderr).lines().map_while(Result::ok) {
                if sender.send((true, line)).is_err() {
                    break;
                }
            }
        }));
    }
    drop(sender);

    let mut final_files: Vec<String> = Vec::new();
    let mut already_downloaded: Vec<String> = Vec::new();
    let mut stderr_lines: Vec<String> = Vec::new();
    let mut current_file: Option<String> = None;

    for (is_stderr, line) in receiver {
        if is_stderr {
            stderr_lines.push(line);
            if stderr_lines.len() > 60 {
                stderr_lines.remove(0);
            }
            continue;
        }
        match parse_ytdlp_line(&line) {
            Some(YtDlpLine::Progress {
                percent,
                downloaded_bytes,
                total_bytes,
                speed_bps,
                eta_seconds,
            }) => {
                progress(DownloadProgress {
                    phase: "mengunduh".to_string(),
                    percent,
                    downloaded_bytes,
                    total_bytes,
                    speed_bps,
                    eta_seconds,
                    file_name: current_file.clone(),
                    message: match percent {
                        Some(value) => format!("Mengunduh… {value:.1}%"),
                        None => "Mengunduh…".to_string(),
                    },
                });
            }
            Some(YtDlpLine::FinalFile(path)) => {
                if !final_files.contains(&path) {
                    final_files.push(path);
                }
            }
            Some(YtDlpLine::AlreadyDownloaded(path)) => {
                if !already_downloaded.contains(&path) {
                    already_downloaded.push(path);
                }
            }
            Some(YtDlpLine::WorkingOn { phase, file_name }) => {
                current_file = Some(file_name.clone());
                let message = match phase {
                    "menggabungkan" => format!("Menggabungkan video+audio: {file_name}"),
                    "mengubah-audio" => format!("Mengubah jadi MP3: {file_name}"),
                    _ => format!("Mengunduh {file_name}"),
                };
                let mut update = DownloadProgress::simple(phase, message);
                update.file_name = Some(file_name);
                progress(update);
            }
            None => {}
        }
    }
    for reader in readers {
        let _ = reader.join();
    }
    let status = child
        .wait()
        .map_err(|error| format!("Proses yt-dlp berhenti tidak wajar: {error}"))?;

    if !status.success() {
        let message = map_ytdlp_error(&stderr_lines.join("\n"));
        progress(DownloadProgress::simple("gagal", message.clone()));
        return Err(message);
    }

    let mut files: Vec<DownloadedFile> = final_files
        .iter()
        .filter_map(|path| downloaded_file_info(Path::new(path)))
        .collect();
    let mut already_existing = false;
    if files.is_empty() {
        files = already_downloaded
            .iter()
            .filter_map(|path| downloaded_file_info(Path::new(path)))
            .collect();
        already_existing = !files.is_empty();
    }
    if files.is_empty() {
        // Cadangan: file baru di folder tujuan (mis. output template
        // berubah di versi yt-dlp lain). File sementara diabaikan.
        let after = snapshot_dir(&output_dir);
        let mut new_files: Vec<PathBuf> = after
            .difference(&before)
            .filter(|path| {
                let name = path
                    .file_name()
                    .map(|name| name.to_string_lossy().to_lowercase())
                    .unwrap_or_default();
                !name.ends_with(".part") && !name.ends_with(".ytdl") && !name.ends_with(".temp")
            })
            .cloned()
            .collect();
        new_files.sort();
        files = new_files
            .iter()
            .filter_map(|path| downloaded_file_info(path))
            .collect();
    }
    if files.is_empty() {
        let message =
            "yt-dlp selesai, tapi file hasil tidak ditemukan di folder tujuan.".to_string();
        progress(DownloadProgress::simple("gagal", message.clone()));
        return Err(message);
    }

    let message = if already_existing {
        format!(
            "File sudah ada di folder tujuan, tidak ditimpa: {}",
            files[0].file_name
        )
    } else if files.len() == 1 {
        format!("Selesai: {}", files[0].file_name)
    } else {
        format!("Selesai: {} file terunduh.", files.len())
    };
    let mut done = DownloadProgress::simple("selesai", message.clone());
    done.percent = Some(100.0);
    progress(done);

    Ok(DownloadFileResult {
        ok: true,
        engine: "yt-dlp".to_string(),
        files,
        output_dir: request.output_dir.clone(),
        message,
    })
}

// --- Eksekusi: unduh file langsung via reqwest ---

pub(crate) fn download_direct(
    url: &reqwest::Url,
    request: &DownloadFileRequest,
    progress: &mut dyn FnMut(DownloadProgress),
) -> Result<DownloadFileResult, String> {
    let output_dir = PathBuf::from(request.output_dir.trim());
    let client = reqwest::blocking::Client::builder()
        .user_agent("LemoStudio/0.1")
        .connect_timeout(Duration::from_secs(30))
        .build()
        .map_err(|error| format!("Tidak bisa menyiapkan pengunduh: {error}"))?;

    progress(DownloadProgress::simple(
        "menyiapkan",
        "Menghubungi server file…",
    ));

    let mut response = client.get(url.clone()).send().map_err(|error| {
        if error.is_timeout() {
            "Koneksi ke server kehabisan waktu. Coba lagi.".to_string()
        } else if error.is_connect() {
            "Tidak bisa terhubung ke server. Periksa koneksi internet dan alamat link-nya."
                .to_string()
        } else if error.is_redirect() {
            "Server mengalihkan link terlalu banyak kali. Link mungkin sudah tidak berlaku."
                .to_string()
        } else {
            format!("Gagal meminta file dari server: {error}")
        }
    })?;

    let status = response.status();
    if !status.is_success() {
        return Err(format!(
            "Server menjawab HTTP {} ({}). File tidak diunduh.",
            status.as_u16(),
            status.canonical_reason().unwrap_or("error")
        ));
    }
    let final_url = response.url().clone();
    if !matches!(final_url.scheme(), "http" | "https") {
        return Err("Link dialihkan ke skema yang tidak didukung. Unduhan dibatalkan.".to_string());
    }
    let total_bytes = response.content_length();
    if let Some(total) = total_bytes
        && total > MAX_DIRECT_BYTES
    {
        return Err(format!(
            "File terlalu besar untuk unduhan langsung ({}). Batasnya {}.",
            format_bytes_id(total),
            format_bytes_id(MAX_DIRECT_BYTES)
        ));
    }

    let content_disposition = response
        .headers()
        .get(reqwest::header::CONTENT_DISPOSITION)
        .map(|value| String::from_utf8_lossy(value.as_bytes()).into_owned());
    let content_type = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .unwrap_or("")
        .to_string();
    let file_name = content_disposition
        .as_deref()
        .and_then(file_name_from_content_disposition)
        .or_else(|| file_name_from_url(&final_url))
        .unwrap_or_else(|| match extension_for_content_type(&content_type) {
            Some(ext) => format!("file-unduhan.{ext}"),
            None => "file-unduhan".to_string(),
        });

    // Hindari menimpa file lama maupun sisa .part dari unduhan lain.
    let part_path_for = |destination: &Path| -> PathBuf {
        let mut part = destination.as_os_str().to_owned();
        part.push(".part");
        PathBuf::from(part)
    };
    let destination = unique_destination(&output_dir, &file_name, &|candidate| {
        candidate.exists() || part_path_for(candidate).exists()
    });
    let part_path = part_path_for(&destination);
    let final_name = destination
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_else(|| file_name.clone());

    let mut file = std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&part_path)
        .map_err(|error| {
            format!(
                "Folder tujuan tidak bisa ditulis ({}): {error}",
                output_dir.display()
            )
        })?;

    let mut downloaded: u64 = 0;
    let mut buffer = [0u8; 64 * 1024];
    let mut last_emit = Instant::now();
    let mut last_percent = -1.0f64;
    let stream_result = (|| -> Result<(), String> {
        loop {
            let read = response
                .read(&mut buffer)
                .map_err(|error| format!("Koneksi terputus saat mengunduh: {error}"))?;
            if read == 0 {
                break;
            }
            downloaded += read as u64;
            if downloaded > MAX_DIRECT_BYTES {
                return Err(format!(
                    "File melebihi batas unduhan langsung ({}). Unduhan dibatalkan.",
                    format_bytes_id(MAX_DIRECT_BYTES)
                ));
            }
            file.write_all(&buffer[..read]).map_err(|error| {
                format!("Gagal menulis file di folder tujuan: {error}")
            })?;
            let percent = total_bytes
                .filter(|total| *total > 0)
                .map(|total| downloaded as f64 * 100.0 / total as f64);
            let should_emit = last_emit.elapsed() >= Duration::from_millis(250)
                || percent.is_some_and(|value| (value - last_percent).abs() >= 1.0);
            if should_emit {
                last_emit = Instant::now();
                if let Some(value) = percent {
                    last_percent = value;
                }
                progress(DownloadProgress {
                    phase: "mengunduh".to_string(),
                    percent,
                    downloaded_bytes: Some(downloaded),
                    total_bytes,
                    speed_bps: None,
                    eta_seconds: None,
                    file_name: Some(final_name.clone()),
                    message: match percent {
                        Some(value) => format!("Mengunduh {final_name}… {value:.1}%"),
                        None => format!(
                            "Mengunduh {final_name}… {}",
                            format_bytes_id(downloaded)
                        ),
                    },
                });
            }
        }
        file.flush()
            .map_err(|error| format!("Gagal menyelesaikan penulisan file: {error}"))?;
        file.sync_all()
            .map_err(|error| format!("Gagal menyelesaikan penulisan file: {error}"))?;
        Ok(())
    })();

    if let Err(message) = stream_result {
        drop(file);
        let _ = std::fs::remove_file(&part_path);
        progress(DownloadProgress::simple("gagal", message.clone()));
        return Err(message);
    }
    drop(file);

    if let Some(total) = total_bytes
        && downloaded != total
    {
        let _ = std::fs::remove_file(&part_path);
        let message = format!(
            "Unduhan tidak lengkap: diterima {} dari {}. File parsial dihapus, coba lagi.",
            format_bytes_id(downloaded),
            format_bytes_id(total)
        );
        progress(DownloadProgress::simple("gagal", message.clone()));
        return Err(message);
    }

    // Bila file tujuan kebetulan muncul selama unduhan, ambil nama unik lain.
    let destination = if destination.exists() {
        unique_destination(&output_dir, &file_name, &|candidate| candidate.exists())
    } else {
        destination
    };
    std::fs::rename(&part_path, &destination).map_err(|error| {
        let _ = std::fs::remove_file(&part_path);
        format!("Gagal memindahkan file hasil unduhan: {error}")
    })?;

    let info = downloaded_file_info(&destination).ok_or_else(|| {
        "File selesai diunduh tapi tidak terbaca di folder tujuan.".to_string()
    })?;
    let message = format!(
        "Selesai: {} ({}) dari {}",
        info.file_name,
        format_bytes_id(info.size_bytes),
        redact_url(&final_url)
    );
    let mut done = DownloadProgress::simple("selesai", message.clone());
    done.percent = Some(100.0);
    done.downloaded_bytes = Some(info.size_bytes);
    done.total_bytes = Some(info.size_bytes);
    done.file_name = Some(info.file_name.clone());
    progress(done);

    Ok(DownloadFileResult {
        ok: true,
        engine: "langsung".to_string(),
        files: vec![info],
        output_dir: request.output_dir.clone(),
        message,
    })
}

pub fn format_bytes_id(bytes: u64) -> String {
    const UNITS: [&str; 5] = ["B", "KB", "MB", "GB", "TB"];
    let mut value = bytes as f64;
    let mut unit = 0;
    while value >= 1024.0 && unit < UNITS.len() - 1 {
        value /= 1024.0;
        unit += 1;
    }
    if unit == 0 {
        format!("{bytes} B")
    } else {
        format!("{value:.1} {}", UNITS[unit]).replace('.', ",")
    }
}

/// Titik masuk unduhan (tanpa Tauri, supaya bisa dites di harness).
pub fn download_file_inner(
    request: &DownloadFileRequest,
    progress: &mut dyn FnMut(DownloadProgress),
) -> Result<DownloadFileResult, String> {
    let url = validate_request(request)?;
    let output_dir = Path::new(request.output_dir.trim());
    if !output_dir.is_dir() {
        return Err(format!(
            "Folder tujuan tidak ditemukan: {}. Pilih folder yang sudah ada.",
            request.output_dir.trim()
        ));
    }
    match classify_url(&url, &request.mode) {
        DownloadEngine::Direct => download_direct(&url, request, progress),
        DownloadEngine::YtDlp => {
            let install = find_ytdlp().ok_or_else(|| YTDLP_INSTALL_HINT.to_string())?;
            download_with_ytdlp(&install, request, url.as_str(), progress)
        }
    }
}

// --- Cek & jalankan update yt-dlp ---

/// Ambil (versi, URL rilis) dari JSON `releases/latest` GitHub. Murni.
pub fn parse_github_latest_release(body: &serde_json::Value) -> Option<(String, String)> {
    let version = body
        .get("tag_name")?
        .as_str()?
        .trim()
        .trim_start_matches('v')
        .to_string();
    if version.is_empty() {
        return None;
    }
    let url = body
        .get("html_url")
        .and_then(|value| value.as_str())
        .filter(|value| !value.is_empty())
        .unwrap_or("https://github.com/yt-dlp/yt-dlp/releases/latest")
        .to_string();
    Some((version, url))
}

/// Cek versi yt-dlp terpasang vs rilis terbaru GitHub (API publik).
pub fn check_ytdlp_update_inner() -> Result<YtDlpUpdateCheck, String> {
    let install = find_ytdlp();
    let client = reqwest::blocking::Client::builder()
        .user_agent("LemoStudio/0.1")
        .connect_timeout(Duration::from_secs(15))
        .timeout(Duration::from_secs(30))
        .build()
        .map_err(|error| format!("Tidak bisa menyiapkan pengecekan update: {error}"))?;
    let response = client
        .get("https://api.github.com/repos/yt-dlp/yt-dlp/releases/latest")
        .header(reqwest::header::ACCEPT, "application/vnd.github+json")
        .send()
        .map_err(|error| {
            if error.is_timeout() || error.is_connect() {
                "Tidak bisa terhubung ke GitHub untuk cek update. Periksa koneksi internet."
                    .to_string()
            } else {
                format!("Gagal cek update yt-dlp: {error}")
            }
        })?;
    let status = response.status();
    if status.as_u16() == 403 || status.as_u16() == 429 {
        return Err(
            "GitHub membatasi permintaan cek update (rate limit). Coba lagi beberapa menit lagi."
                .to_string(),
        );
    }
    if !status.is_success() {
        return Err(format!(
            "GitHub menjawab HTTP {} saat cek update yt-dlp.",
            status.as_u16()
        ));
    }
    // reqwest di Cargo.toml tanpa fitur "json", jadi parse manual.
    let body_text = response
        .text()
        .map_err(|error| format!("Jawaban GitHub tidak terbaca: {error}"))?;
    let body: serde_json::Value = serde_json::from_str(&body_text)
        .map_err(|error| format!("Jawaban GitHub tidak terbaca: {error}"))?;
    let (latest_version, release_url) = parse_github_latest_release(&body)
        .ok_or_else(|| "GitHub tidak memberikan nomor versi yt-dlp terbaru.".to_string())?;

    let (installed_version, install_kind, update_available, message) = match &install {
        Some(install) => {
            let update_available =
                compare_versions(&install.version, &latest_version) == Ordering::Less;
            let message = if update_available {
                format!(
                    "Ada yt-dlp versi {latest_version} (terpasang {}). Klik \"Update yt-dlp\" untuk memperbarui.",
                    install.version
                )
            } else {
                format!("yt-dlp {} sudah versi terbaru.", install.version)
            };
            (
                Some(install.version.clone()),
                Some(install.kind.as_str().to_string()),
                update_available,
                message,
            )
        }
        None => (
            None,
            None,
            false,
            format!(
                "yt-dlp belum terpasang (versi terbaru {latest_version}). {YTDLP_INSTALL_HINT}"
            ),
        ),
    };

    Ok(YtDlpUpdateCheck {
        installed_version,
        latest_version,
        update_available,
        release_url,
        install_kind,
        message,
    })
}

/// Jalankan update yt-dlp sesuai cara install terdeteksi. Hanya dipanggil
/// setelah konfirmasi pengguna di UI.
pub fn update_ytdlp_inner(
    progress: &mut dyn FnMut(String),
) -> Result<YtDlpUpdateResult, String> {
    let install = find_ytdlp().ok_or_else(|| YTDLP_INSTALL_HINT.to_string())?;
    let (program, args, command_label) = build_update_command(&install);
    progress(format!("Menjalankan: {command_label}"));

    let mut command = Command::new(&program);
    command
        .args(&args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    hide_console_window(&mut command);
    let mut child = command.spawn().map_err(|error| {
        format!("Tidak bisa menjalankan perintah update ({command_label}): {error}")
    })?;

    let (sender, receiver) = mpsc::channel::<String>();
    let mut readers = Vec::new();
    if let Some(stdout) = child.stdout.take() {
        let sender = sender.clone();
        readers.push(std::thread::spawn(move || {
            for line in BufReader::new(stdout).lines().map_while(Result::ok) {
                if sender.send(line).is_err() {
                    break;
                }
            }
        }));
    }
    if let Some(stderr) = child.stderr.take() {
        let sender = sender.clone();
        readers.push(std::thread::spawn(move || {
            for line in BufReader::new(stderr).lines().map_while(Result::ok) {
                if sender.send(line).is_err() {
                    break;
                }
            }
        }));
    }
    drop(sender);

    let mut output_lines: Vec<String> = Vec::new();
    for line in receiver {
        let trimmed = line.trim().to_string();
        if !trimmed.is_empty() {
            progress(trimmed.clone());
            output_lines.push(trimmed);
            if output_lines.len() > 40 {
                output_lines.remove(0);
            }
        }
    }
    for reader in readers {
        let _ = reader.join();
    }
    let status = child
        .wait()
        .map_err(|error| format!("Proses update yt-dlp berhenti tidak wajar: {error}"))?;
    let output_tail = output_lines.join("\n");

    if !status.success() {
        return Err(map_update_error(install.kind, &output_tail));
    }

    let new_version = find_ytdlp().map(|updated| updated.version);
    let message = match (&new_version, &install.version) {
        (Some(new), old) if new != old => {
            format!("yt-dlp berhasil di-update dari {old} ke {new}.")
        }
        (Some(new), _) => format!("yt-dlp sudah versi terbaru ({new})."),
        (None, old) => format!(
            "Perintah update selesai, tapi yt-dlp tidak terdeteksi lagi sesudahnya (sebelumnya {old}). Periksa instalasinya."
        ),
    };
    Ok(YtDlpUpdateResult {
        ok: true,
        previous_version: Some(install.version.clone()),
        new_version,
        install_kind: install.kind.as_str().to_string(),
        command_label,
        message,
        output_tail,
    })
}

// === BAGIAN PERINTAH TAURI (harness tes memotong bagian ini) ===

use tauri::Emitter;

/// Status yt-dlp/FFmpeg untuk ditampilkan di halaman Unduh.
/// Frontend: `invoke('downloader_probe')`.
#[tauri::command]
pub async fn downloader_probe() -> Result<DownloaderProbe, String> {
    tauri::async_runtime::spawn_blocking(downloader_probe_inner)
        .await
        .map_err(|error| format!("Pengecekan yt-dlp berhenti tidak wajar: {error}"))
}

/// Unduh video/audio/file dari URL. Progress dikirim lewat event
/// `download-file-progress` (payload `DownloadProgress`).
/// Frontend: `invoke('download_file', { request })`.
#[tauri::command]
pub async fn download_file(
    app: tauri::AppHandle,
    request: DownloadFileRequest,
) -> Result<DownloadFileResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut emit = |update: DownloadProgress| {
            if let Err(error) = app.emit(DOWNLOAD_PROGRESS_EVENT, update) {
                eprintln!("Tidak bisa mengirim progress unduhan ke UI: {error}");
            }
        };
        download_file_inner(&request, &mut emit)
    })
    .await
    .map_err(|error| format!("Proses unduhan berhenti tidak wajar: {error}"))?
}

/// Bandingkan versi yt-dlp terpasang dengan rilis terbaru GitHub.
/// Frontend: `invoke('check_ytdlp_update')`.
#[tauri::command]
pub async fn check_ytdlp_update() -> Result<YtDlpUpdateCheck, String> {
    tauri::async_runtime::spawn_blocking(check_ytdlp_update_inner)
        .await
        .map_err(|error| format!("Pengecekan update yt-dlp berhenti tidak wajar: {error}"))?
}

/// Update yt-dlp sesuai cara install terdeteksi. UI wajib minta
/// konfirmasi pengguna dulu. Baris output dikirim lewat event
/// `ytdlp-update-progress` (payload `YtDlpUpdateProgress`).
/// Frontend: `invoke('update_ytdlp')`.
#[tauri::command]
pub async fn update_ytdlp(app: tauri::AppHandle) -> Result<YtDlpUpdateResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut emit = |message: String| {
            let payload = YtDlpUpdateProgress { message };
            if let Err(error) = app.emit(YTDLP_UPDATE_PROGRESS_EVENT, payload) {
                eprintln!("Tidak bisa mengirim progress update yt-dlp ke UI: {error}");
            }
        };
        update_ytdlp_inner(&mut emit)
    })
    .await
    .map_err(|error| format!("Proses update yt-dlp berhenti tidak wajar: {error}"))?
}

// === AKHIR BAGIAN PERINTAH TAURI ===

#[cfg(test)]
mod tests {
    use super::*;
    use std::cmp::Ordering;

    fn request(url: &str, quality: &str, mode: &str, playlist: bool) -> DownloadFileRequest {
        DownloadFileRequest {
            url: url.to_string(),
            output_dir: "C:\\videos\\unduhan".to_string(),
            quality: quality.to_string(),
            mode: mode.to_string(),
            playlist,
        }
    }

    #[test]
    fn validates_url_scheme_and_host() {
        assert!(validate_download_url("https://www.youtube.com/watch?v=abc").is_ok());
        assert!(validate_download_url("http://example.com/file.mp4").is_ok());
        assert!(validate_download_url("").is_err());
        assert!(validate_download_url("bukan url").is_err());
        assert!(validate_download_url("ftp://example.com/file.mp4").is_err());
        assert!(validate_download_url("file:///etc/passwd").is_err());
        assert!(validate_download_url("javascript:alert(1)").is_err());
    }

    #[test]
    fn classifies_direct_files_vs_platforms() {
        let direct = validate_download_url("https://cdn.example.com/video.mp4?token=abc").unwrap();
        assert_eq!(classify_url(&direct, "video"), DownloadEngine::Direct);
        // Mode audio dari file video harus lewat yt-dlp (ekstrak MP3).
        assert_eq!(classify_url(&direct, "audio"), DownloadEngine::YtDlp);
        let mp3 = validate_download_url("https://example.com/lagu.mp3").unwrap();
        assert_eq!(classify_url(&mp3, "audio"), DownloadEngine::Direct);
        let youtube = validate_download_url("https://www.youtube.com/watch?v=abc").unwrap();
        assert_eq!(classify_url(&youtube, "video"), DownloadEngine::YtDlp);
        let tiktok = validate_download_url("https://www.tiktok.com/@user/video/123").unwrap();
        assert_eq!(classify_url(&tiktok, "video"), DownloadEngine::YtDlp);
    }

    #[test]
    fn builds_ytdlp_args_quality_mode_playlist() {
        let args = build_ytdlp_args(
            &request("https://youtu.be/abc", "720", "video", false),
            "https://youtu.be/abc",
        );
        let joined = args.join(" ");
        assert!(joined.contains("--no-playlist"));
        assert!(joined.contains("bv*[ext=mp4][height<=720]+ba[ext=m4a]"));
        assert!(joined.contains("--merge-output-format mp4"));
        assert!(joined.contains("--ignore-config"));
        assert!(!joined.contains("--cookies"));
        // URL argumen terakhir setelah pemisah --.
        assert_eq!(args[args.len() - 2], "--");
        assert_eq!(args[args.len() - 1], "https://youtu.be/abc");

        let audio = build_ytdlp_args(
            &request("https://youtu.be/abc", "best", "audio", true),
            "https://youtu.be/abc",
        );
        let joined = audio.join(" ");
        assert!(joined.contains("--yes-playlist"));
        assert!(joined.contains("-x --audio-format mp3"));
        assert!(joined.contains("%(playlist_title).100B"));
        assert!(!joined.contains("--merge-output-format"));
    }

    #[test]
    fn output_template_is_inside_output_dir() {
        let template = ytdlp_output_template("C:\\videos\\unduhan\\", false);
        assert_eq!(
            template,
            "C:\\videos\\unduhan/%(title).150B [%(id)s].%(ext)s"
        );
    }

    #[test]
    fn parses_ytdlp_progress_and_files() {
        let progress = parse_ytdlp_line("LEMO_PROGRESS  42.3%|12345|29185|NA|102400.5|12")
            .expect("progress line parses");
        assert_eq!(
            progress,
            YtDlpLine::Progress {
                percent: Some(42.3),
                downloaded_bytes: Some(12345),
                total_bytes: Some(29185),
                speed_bps: Some(102400.5),
                eta_seconds: Some(12),
            }
        );
        // total_bytes NA -> pakai estimasi.
        let estimated = parse_ytdlp_line("LEMO_PROGRESS N/A|100|NA|200|NA|NA").unwrap();
        assert_eq!(
            estimated,
            YtDlpLine::Progress {
                percent: None,
                downloaded_bytes: Some(100),
                total_bytes: Some(200),
                speed_bps: None,
                eta_seconds: None,
            }
        );
        assert_eq!(
            parse_ytdlp_line("LEMO_FILE C:\\videos\\Judul [abc].mp4"),
            Some(YtDlpLine::FinalFile("C:\\videos\\Judul [abc].mp4".into()))
        );
        assert_eq!(
            parse_ytdlp_line("[download] C:\\videos\\Judul [abc].mp4 has already been downloaded"),
            Some(YtDlpLine::AlreadyDownloaded(
                "C:\\videos\\Judul [abc].mp4".into()
            ))
        );
        assert!(parse_ytdlp_line("[youtube] abc: Downloading webpage").is_none());
    }

    #[test]
    fn maps_ytdlp_errors_to_indonesian() {
        assert!(map_ytdlp_error("ERROR: Unsupported URL: https://x").contains("tidak didukung"));
        assert!(
            map_ytdlp_error("ERROR: Private video. Sign in if you've been granted access")
                .contains("privat atau butuh login")
        );
        assert!(map_ytdlp_error("ERROR: HTTP Error 404: Not Found").contains("tidak ditemukan"));
        assert!(map_ytdlp_error("ERROR: Requested format is not available").contains("Terbaik"));
        assert!(
            map_ytdlp_error("ERROR: Postprocessing: WARNING: unable to obtain file audio codec with ffprobe")
                .contains("tidak punya suara")
        );
    }

    #[test]
    fn sanitizes_file_names_and_traversal() {
        assert_eq!(
            sanitize_file_name("../../etc/passwd").as_deref(),
            Some("passwd")
        );
        assert_eq!(
            sanitize_file_name("C:\\Windows\\System32\\evil.exe").as_deref(),
            Some("evil.exe")
        );
        assert_eq!(
            sanitize_file_name("judul: video?.mp4").as_deref(),
            Some("judul_ video_.mp4")
        );
        assert_eq!(sanitize_file_name("CON.mp4").as_deref(), Some("_CON.mp4"));
        assert_eq!(sanitize_file_name("...").as_deref(), None);
        assert_eq!(sanitize_file_name("").as_deref(), None);
        let long = format!("{}.mp4", "a".repeat(300));
        let truncated = sanitize_file_name(&long).unwrap();
        assert!(truncated.chars().count() <= 180);
        assert!(truncated.ends_with(".mp4"));
    }

    #[test]
    fn file_name_from_headers_and_url() {
        assert_eq!(
            file_name_from_content_disposition(
                "attachment; filename=\"video saya.mp4\""
            )
            .as_deref(),
            Some("video saya.mp4")
        );
        assert_eq!(
            file_name_from_content_disposition(
                "attachment; filename*=UTF-8''video%20saya%20baru.mp4"
            )
            .as_deref(),
            Some("video saya baru.mp4")
        );
        assert_eq!(
            file_name_from_content_disposition(
                "attachment; filename=\"../../jahat.exe\""
            )
            .as_deref(),
            Some("jahat.exe")
        );
        let url = validate_download_url("https://example.com/folder/video%20bagus.mp4?x=1").unwrap();
        assert_eq!(file_name_from_url(&url).as_deref(), Some("video bagus.mp4"));
        let root = validate_download_url("https://example.com/").unwrap();
        assert_eq!(file_name_from_url(&root), None);
    }

    #[test]
    fn unique_destination_adds_suffix() {
        let dir = Path::new("/tmp/unduhan");
        let existing: HashSet<PathBuf> = [
            dir.join("video.mp4"),
            dir.join("video (1).mp4"),
            dir.join("tanpa-ekstensi"),
        ]
        .into_iter()
        .collect();
        let exists = |candidate: &Path| existing.contains(candidate);
        assert_eq!(
            unique_destination(dir, "video.mp4", &exists),
            dir.join("video (2).mp4")
        );
        assert_eq!(
            unique_destination(dir, "baru.mp4", &exists),
            dir.join("baru.mp4")
        );
        assert_eq!(
            unique_destination(dir, "tanpa-ekstensi", &exists),
            dir.join("tanpa-ekstensi (1)")
        );
    }

    #[test]
    fn redacts_credentials_and_query() {
        let url =
            validate_download_url("https://user:rahasia@example.com/video.mp4?token=abc#frag")
                .unwrap();
        assert_eq!(redact_url(&url), "https://example.com/video.mp4");
    }

    #[test]
    fn ytdlp_candidates_order_and_override() {
        let candidates = ytdlp_candidates(None, Some("/usr/bin:/home/user/.local/bin"), false);
        assert_eq!(candidates[0].program, "/usr/bin/yt-dlp");
        assert_eq!(candidates[1].program, "/home/user/.local/bin/yt-dlp");
        assert_eq!(candidates[2].program, "python3");
        assert_eq!(candidates[2].prefix_args, vec!["-m", "yt_dlp"]);

        let windows = ytdlp_candidates(None, Some("C:\\tools"), true);
        assert_eq!(windows[0].program, "C:\\tools\\yt-dlp.exe");

        let overridden = ytdlp_candidates(Some("D:\\apps\\yt-dlp.exe"), Some("/usr/bin"), true);
        assert_eq!(overridden.len(), 1);
        assert_eq!(overridden[0].program, "D:\\apps\\yt-dlp.exe");
        assert!(overridden[0].must_exist);
    }

    #[test]
    fn classifies_install_kind() {
        assert_eq!(
            classify_install("python", true),
            (InstallKind::Pip, Some("python".to_string()))
        );
        assert_eq!(
            classify_install(
                "C:\\Users\\x\\AppData\\Local\\Microsoft\\WinGet\\Packages\\yt-dlp.yt-dlp\\yt-dlp.exe",
                false
            )
            .0,
            InstallKind::Winget
        );
        assert_eq!(
            classify_install("C:\\Users\\x\\AppData\\Local\\Programs\\Python\\Python312\\Scripts\\yt-dlp.exe", false),
            (
                InstallKind::Pip,
                Some(
                    "C:\\Users\\x\\AppData\\Local\\Programs\\Python\\Python312\\python.exe"
                        .to_string()
                )
            )
        );
        assert_eq!(
            classify_install("D:\\apps\\yt-dlp.exe", false).0,
            InstallKind::Standalone
        );
    }

    #[test]
    fn compares_ytdlp_versions() {
        assert_eq!(compare_versions("2025.09.26", "2025.09.26"), Ordering::Equal);
        assert_eq!(compare_versions("2025.09.26", "2025.10.14"), Ordering::Less);
        assert_eq!(compare_versions("2025.10.14", "2025.09.26"), Ordering::Greater);
        assert_eq!(compare_versions("v2025.09.26", "2025.09.26"), Ordering::Equal);
        assert_eq!(
            compare_versions("2025.09.26.123456", "2025.09.26"),
            Ordering::Greater
        );
        assert_eq!(compare_versions("2026.1.1", "2025.12.31"), Ordering::Greater);
    }

    fn install(kind: InstallKind, python: Option<&str>) -> YtDlpInstall {
        YtDlpInstall {
            program: "yt-dlp".to_string(),
            prefix_args: Vec::new(),
            python: python.map(str::to_string),
            kind,
            version: "2025.09.26".to_string(),
            display_path: "yt-dlp".to_string(),
        }
    }

    #[test]
    fn builds_update_command_per_install_kind() {
        let (program, args, label) =
            build_update_command(&install(InstallKind::Standalone, None));
        assert_eq!(program, "yt-dlp");
        assert_eq!(args, vec!["-U"]);
        assert_eq!(label, "yt-dlp -U");

        let (program, args, _) =
            build_update_command(&install(InstallKind::Pip, Some("python")));
        assert_eq!(program, "python");
        assert_eq!(args, vec!["-m", "pip", "install", "-U", "yt-dlp"]);

        let (program, args, _) = build_update_command(&install(InstallKind::Winget, None));
        assert_eq!(program, "winget");
        assert!(args.contains(&"yt-dlp.yt-dlp".to_string()));
    }

    #[test]
    fn maps_update_errors() {
        assert!(
            map_update_error(
                InstallKind::Standalone,
                "ERROR: You installed yt-dlp with pip or using the wheel from PyPi; Use that to update"
            )
            .contains("pip install -U yt-dlp")
        );
        assert!(
            map_update_error(InstallKind::Winget, "No applicable update found.")
                .contains("winget upgrade")
        );
    }

    #[test]
    fn parses_github_latest_release() {
        let body = serde_json::json!({
            "tag_name": "2026.12.12",
            "html_url": "https://github.com/yt-dlp/yt-dlp/releases/tag/2026.12.12"
        });
        assert_eq!(
            parse_github_latest_release(&body),
            Some((
                "2026.12.12".to_string(),
                "https://github.com/yt-dlp/yt-dlp/releases/tag/2026.12.12".to_string()
            ))
        );
        assert_eq!(
            parse_github_latest_release(&serde_json::json!({"message": "Not Found"})),
            None
        );
    }

    #[test]
    fn rejects_bad_quality_mode_and_empty_folder() {
        assert!(validate_request(&request("https://youtu.be/abc", "4k", "video", false)).is_err());
        assert!(validate_request(&request("https://youtu.be/abc", "best", "gif", false)).is_err());
        let mut empty_dir = request("https://youtu.be/abc", "best", "video", false);
        empty_dir.output_dir = "  ".to_string();
        assert!(validate_request(&empty_dir).is_err());
        assert!(validate_request(&request("https://youtu.be/abc", "480", "audio", false)).is_ok());
    }
}
