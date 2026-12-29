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
/// Batas arsip folder publik Nextcloud/Zodia dan hasil ekstraknya.
/// Cukup longgar untuk folder footage campaign, tetap menolak zip bomb.
const MAX_FOLDER_ZIP_BYTES: u64 = 8 * 1024 * 1024 * 1024; // 8 GiB
const MAX_EXTRACTED_BYTES: u64 = 16 * 1024 * 1024 * 1024; // 16 GiB
const MAX_ZIP_ENTRIES: usize = 10_000;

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
    /// Folder/file publik Nextcloud/Zodia (`/s/<token>`): unduh arsip
    /// zip dari endpoint publik lalu ekstrak ke folder tujuan.
    NextcloudShare,
    /// Platform medsos / halaman web, lewat yt-dlp.
    YtDlp,
}

/// Tentukan mesin unduh dari ekstensi path URL dan mode terpilih.
pub fn classify_url(url: &reqwest::Url, mode: &str) -> DownloadEngine {
    if parse_nextcloud_share(url).is_some() {
        return DownloadEngine::NextcloudShare;
    }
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

/// Link publik Nextcloud/Zodia yang dikenali, mis.
/// `https://host/index.php/s/<token>`, `https://host/s/<token>`, atau
/// terpasang di subpath `https://host/nextcloud/index.php/s/<token>`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct NextcloudShare {
    pub token: String,
    /// Prefix sebelum `/s/...` (kosong atau mis. `/nextcloud`).
    pub base_path: String,
    /// true bila link memakai bentuk `/index.php/s/...`.
    pub uses_index_php: bool,
    /// Subfolder dari query `?path=/...`, bila ada.
    pub sub_path: Option<String>,
}

pub fn parse_nextcloud_share(url: &reqwest::Url) -> Option<NextcloudShare> {
    let segments: Vec<&str> = url.path_segments()?.collect();
    // Cari pola [index.php, s, token] atau [s, token] di akhir path
    // (boleh diikuti segmen "download" bila pengguna menempelkannya).
    let mut found: Option<(usize, bool, &str)> = None;
    for index in 0..segments.len() {
        if segments[index] == "index.php"
            && segments.get(index + 1) == Some(&"s")
            && let Some(token) = segments.get(index + 2)
        {
            found = Some((index, true, token));
        } else if segments[index] == "s"
            && (index == 0 || segments[index - 1] != "index.php")
            && let Some(token) = segments.get(index + 1)
        {
            found = Some((index, false, token));
        }
    }
    let (start, uses_index_php, token) = found?;
    let token_index = if uses_index_php { start + 2 } else { start + 1 };
    let rest = &segments[token_index + 1..];
    if !rest.is_empty() && rest != ["download"] && rest != ["download", ""] && rest != [""] {
        return None;
    }
    let token = percent_decode(token);
    if token.len() < 6
        || token.len() > 64
        || !token
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || ch == '-' || ch == '_')
    {
        return None;
    }
    let base_path = if start == 0 {
        String::new()
    } else {
        format!("/{}", segments[..start].join("/"))
    };
    let sub_path = url
        .query_pairs()
        .find(|(key, _)| key == "path")
        .map(|(_, value)| value.into_owned())
        .filter(|value| !value.trim_matches('/').is_empty());
    Some(NextcloudShare {
        token,
        base_path,
        uses_index_php,
        sub_path,
    })
}

/// Endpoint unduh arsip folder publik, urut dari yang paling baru:
/// 1. WebDAV publik Nextcloud 29+:
///    `GET {base}/public.php/dav/files/<token>` + `Accept: application/zip`
/// 2. Endpoint lama: `GET {base}/index.php/s/<token>/download`
///    (atau `{base}/s/<token>/download` mengikuti bentuk link asal).
pub fn nextcloud_download_endpoints(
    url: &reqwest::Url,
    share: &NextcloudShare,
) -> Vec<reqwest::Url> {
    let mut endpoints = Vec::new();
    let mut webdav = url.clone();
    webdav.set_query(None);
    webdav.set_fragment(None);
    let mut webdav_path = format!(
        "{}/public.php/dav/files/{}",
        share.base_path, share.token
    );
    if let Some(sub_path) = &share.sub_path {
        for segment in sub_path.split('/').filter(|part| !part.is_empty()) {
            webdav_path.push('/');
            webdav_path.push_str(segment);
        }
    }
    webdav.set_path(&webdav_path);
    endpoints.push(webdav);

    let mut legacy = url.clone();
    legacy.set_fragment(None);
    let legacy_path = if share.uses_index_php {
        format!(
            "{}/index.php/s/{}/download",
            share.base_path, share.token
        )
    } else {
        format!("{}/s/{}/download", share.base_path, share.token)
    };
    legacy.set_path(&legacy_path);
    if share.sub_path.is_none() {
        legacy.set_query(None);
    }
    if !endpoints.contains(&legacy) {
        endpoints.push(legacy);
    }
    endpoints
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

// --- Eksekusi: folder publik Nextcloud/Zodia (zip + ekstrak aman) ---

/// Path tujuan aman untuk satu entri zip. Menolak path absolut, drive
/// Windows, komponen `..`, dan nama kosong; karakter ilegal Windows
/// dibersihkan per komponen. Struktur subfolder dipertahankan.
pub fn safe_zip_entry_path(entry_name: &str) -> Option<PathBuf> {
    let normalized = entry_name.replace('\\', "/");
    if normalized.starts_with('/') {
        return None;
    }
    let mut path = PathBuf::new();
    for component in normalized.split('/') {
        if component.is_empty() || component == "." {
            continue;
        }
        if component == ".."
            || (component.len() == 2
                && component.as_bytes()[1] == b':'
                && component.as_bytes()[0].is_ascii_alphabetic())
        {
            return None;
        }
        path.push(sanitize_file_name(component)?);
    }
    if path.as_os_str().is_empty() {
        None
    } else {
        Some(path)
    }
}

pub struct ExtractedArchive {
    pub files: Vec<DownloadedFile>,
    /// Entri yang dilewati karena path tidak aman / symlink.
    pub skipped_unsafe: usize,
}

/// Ekstrak zip ke folder tujuan tanpa menimpa file lama (nama bentrok
/// diberi akhiran (1), (2), dst), dengan batas jumlah entri dan total
/// ukuran hasil ekstrak. Progress fase "mengekstrak".
pub fn extract_zip_archive(
    zip_path: &Path,
    output_dir: &Path,
    progress: &mut dyn FnMut(DownloadProgress),
) -> Result<ExtractedArchive, String> {
    let file = std::fs::File::open(zip_path)
        .map_err(|error| format!("Arsip hasil unduhan tidak terbaca: {error}"))?;
    let mut archive = zip::ZipArchive::new(file).map_err(|error| {
        format!("Arsip dari server bukan zip yang valid ({error}). Link mungkin butuh password/login, atau unduhan tidak lengkap.")
    })?;
    if archive.len() > MAX_ZIP_ENTRIES {
        return Err(format!(
            "Arsip berisi {} entri, melebihi batas aman {}. Ekstrak dibatalkan.",
            archive.len(),
            MAX_ZIP_ENTRIES
        ));
    }
    let mut total_uncompressed: u64 = 0;
    for index in 0..archive.len() {
        let entry = archive
            .by_index(index)
            .map_err(|error| format!("Entri arsip tidak terbaca: {error}"))?;
        total_uncompressed = total_uncompressed.saturating_add(entry.size());
        if total_uncompressed > MAX_EXTRACTED_BYTES {
            return Err(format!(
                "Hasil ekstrak arsip melebihi batas aman {}. Ekstrak dibatalkan.",
                format_bytes_id(MAX_EXTRACTED_BYTES)
            ));
        }
    }

    let entry_count = archive.len();
    progress(DownloadProgress::simple(
        "mengekstrak",
        format!("Mengekstrak {entry_count} entri arsip…"),
    ));
    let mut files: Vec<DownloadedFile> = Vec::new();
    let mut skipped_unsafe = 0usize;
    let mut extracted_bytes: u64 = 0;
    let mut last_emit = Instant::now();
    for index in 0..archive.len() {
        let mut entry = archive
            .by_index(index)
            .map_err(|error| format!("Entri arsip tidak terbaca: {error}"))?;
        let is_symlink = entry
            .unix_mode()
            .is_some_and(|mode| mode & 0o170000 == 0o120000);
        let Some(relative) = safe_zip_entry_path(entry.name()) else {
            skipped_unsafe += 1;
            continue;
        };
        if is_symlink {
            skipped_unsafe += 1;
            continue;
        }
        if entry.is_dir() {
            std::fs::create_dir_all(output_dir.join(&relative)).map_err(|error| {
                format!("Gagal membuat subfolder hasil ekstrak: {error}")
            })?;
            continue;
        }
        let parent = match relative.parent() {
            Some(parent) if !parent.as_os_str().is_empty() => output_dir.join(parent),
            _ => output_dir.to_path_buf(),
        };
        std::fs::create_dir_all(&parent)
            .map_err(|error| format!("Gagal membuat subfolder hasil ekstrak: {error}"))?;
        let file_name = relative
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_else(|| "file-ekstrak".to_string());
        let destination = unique_destination(&parent, &file_name, &|candidate| {
            candidate.exists()
        });
        let mut out = std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&destination)
            .map_err(|error| format!("Gagal menulis file hasil ekstrak: {error}"))?;
        let expected = entry.size();
        let copied = std::io::copy(&mut entry.by_ref().take(expected + 1), &mut out)
            .map_err(|error| format!("Gagal mengekstrak {}: {error}", entry.name()))?;
        if copied != expected {
            drop(out);
            let _ = std::fs::remove_file(&destination);
            return Err(format!(
                "Entri {} rusak: terbaca {} dari {}.",
                entry.name(),
                format_bytes_id(copied),
                format_bytes_id(expected)
            ));
        }
        out.flush()
            .map_err(|error| format!("Gagal menyelesaikan file hasil ekstrak: {error}"))?;
        drop(out);
        extracted_bytes += copied;
        if let Some(info) = downloaded_file_info(&destination) {
            files.push(info);
        }
        if last_emit.elapsed() >= Duration::from_millis(250) || index + 1 == entry_count {
            last_emit = Instant::now();
            let percent = if total_uncompressed > 0 {
                Some(extracted_bytes as f64 * 100.0 / total_uncompressed as f64)
            } else {
                Some(100.0)
            };
            progress(DownloadProgress {
                phase: "mengekstrak".to_string(),
                percent,
                downloaded_bytes: Some(extracted_bytes),
                total_bytes: Some(total_uncompressed),
                speed_bps: None,
                eta_seconds: None,
                file_name: Some(file_name.clone()),
                message: format!(
                    "Mengekstrak {file_name}… {} dari {} file",
                    files.len(),
                    entry_count
                ),
            });
        }
    }
    Ok(ExtractedArchive {
        files,
        skipped_unsafe,
    })
}

enum ShareAttempt {
    Done(DownloadFileResult),
    /// Endpoint ini tidak menghasilkan arsip/file; coba endpoint berikutnya.
    Retry(String),
}

fn download_nextcloud_attempt(
    client: &reqwest::blocking::Client,
    endpoint: &reqwest::Url,
    request: &DownloadFileRequest,
    progress: &mut dyn FnMut(DownloadProgress),
) -> Result<ShareAttempt, String> {
    let output_dir = PathBuf::from(request.output_dir.trim());
    let mut response = match client
        .get(endpoint.clone())
        .header(reqwest::header::ACCEPT, "application/zip")
        .header("X-Requested-With", "XMLHttpRequest")
        .send()
    {
        Ok(response) => response,
        Err(error) => {
            return Ok(ShareAttempt::Retry(format!(
                "tidak bisa terhubung ({error})"
            )));
        }
    };
    let status = response.status();
    if !status.is_success() {
        return Ok(ShareAttempt::Retry(format!(
            "server menjawab HTTP {}",
            status.as_u16()
        )));
    }
    let content_type = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .unwrap_or("")
        .to_lowercase();
    if content_type.contains("text/html") {
        return Ok(ShareAttempt::Retry(
            "server mengembalikan halaman web (link mungkin butuh password/login)".to_string(),
        ));
    }
    let content_disposition = response
        .headers()
        .get(reqwest::header::CONTENT_DISPOSITION)
        .map(|value| String::from_utf8_lossy(value.as_bytes()).into_owned());
    let total_bytes = response.content_length();
    if let Some(total) = total_bytes
        && total > MAX_FOLDER_ZIP_BYTES
    {
        return Err(format!(
            "Arsip folder terlalu besar ({}) untuk batas aman {}.",
            format_bytes_id(total),
            format_bytes_id(MAX_FOLDER_ZIP_BYTES)
        ));
    }

    // File sementara di folder tujuan, nama unik, dibuang sesudah ekstrak.
    let mut part_path = output_dir.join(".lemo-folder-unduhan.zip.part");
    let mut counter = 1u32;
    while part_path.exists() {
        part_path = output_dir.join(format!(".lemo-folder-unduhan ({counter}).zip.part"));
        counter += 1;
    }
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

    let started = Instant::now();
    let mut downloaded: u64 = 0;
    let mut buffer = [0u8; 64 * 1024];
    let mut last_emit = Instant::now();
    let stream_result = (|| -> Result<(), String> {
        loop {
            let read = response
                .read(&mut buffer)
                .map_err(|error| format!("Koneksi terputus saat mengunduh folder: {error}"))?;
            if read == 0 {
                break;
            }
            downloaded += read as u64;
            if downloaded > MAX_FOLDER_ZIP_BYTES {
                return Err(format!(
                    "Arsip folder melebihi batas aman {}. Unduhan dibatalkan.",
                    format_bytes_id(MAX_FOLDER_ZIP_BYTES)
                ));
            }
            file.write_all(&buffer[..read])
                .map_err(|error| format!("Gagal menulis arsip di folder tujuan: {error}"))?;
            if last_emit.elapsed() >= Duration::from_millis(250) {
                last_emit = Instant::now();
                let percent = total_bytes
                    .filter(|total| *total > 0)
                    .map(|total| downloaded as f64 * 100.0 / total as f64);
                let elapsed = started.elapsed().as_secs_f64();
                let speed = if elapsed > 0.0 {
                    Some(downloaded as f64 / elapsed)
                } else {
                    None
                };
                let eta = match (total_bytes, speed) {
                    (Some(total), Some(speed)) if speed > 0.0 && total > downloaded => {
                        Some(((total - downloaded) as f64 / speed).ceil() as u64)
                    }
                    _ => None,
                };
                progress(DownloadProgress {
                    phase: "mengunduh".to_string(),
                    percent,
                    downloaded_bytes: Some(downloaded),
                    total_bytes,
                    speed_bps: speed,
                    eta_seconds: eta,
                    file_name: None,
                    message: match percent {
                        Some(value) => {
                            format!("Mengunduh folder publik sebagai zip… {value:.1}%")
                        }
                        None => format!(
                            "Mengunduh folder publik sebagai zip… {}",
                            format_bytes_id(downloaded)
                        ),
                    },
                });
            }
        }
        file.flush()
            .map_err(|error| format!("Gagal menyelesaikan penulisan arsip: {error}"))?;
        file.sync_all()
            .map_err(|error| format!("Gagal menyelesaikan penulisan arsip: {error}"))?;
        Ok(())
    })();
    drop(file);
    if let Err(message) = stream_result {
        let _ = std::fs::remove_file(&part_path);
        return Err(message);
    }
    if let Some(total) = total_bytes
        && downloaded != total
    {
        let _ = std::fs::remove_file(&part_path);
        return Err(format!(
            "Unduhan folder tidak lengkap: diterima {} dari {}. Coba lagi.",
            format_bytes_id(downloaded),
            format_bytes_id(total)
        ));
    }

    // Kenali isi sebenarnya dari magic bytes, bukan percaya header saja.
    let mut magic = [0u8; 4];
    let magic_len = std::fs::File::open(&part_path)
        .and_then(|mut handle| handle.read(&mut magic))
        .unwrap_or(0);
    let is_zip = magic_len >= 4
        && magic[0] == b'P'
        && magic[1] == b'K'
        && matches!((magic[2], magic[3]), (3, 4) | (5, 6) | (7, 8));
    if !is_zip {
        let looks_html = magic_len > 0 && magic[0] == b'<';
        if looks_html {
            let _ = std::fs::remove_file(&part_path);
            return Ok(ShareAttempt::Retry(
                "server mengembalikan halaman web (link mungkin butuh password/login)"
                    .to_string(),
            ));
        }
        // Link publik satu file: simpan apa adanya dengan nama dari server.
        let file_name = content_disposition
            .as_deref()
            .and_then(file_name_from_content_disposition)
            .unwrap_or_else(|| "file-unduhan".to_string());
        let destination = unique_destination(&output_dir, &file_name, &|candidate| {
            candidate.exists()
        });
        std::fs::rename(&part_path, &destination).map_err(|error| {
            let _ = std::fs::remove_file(&part_path);
            format!("Gagal memindahkan file hasil unduhan: {error}")
        })?;
        let info = downloaded_file_info(&destination).ok_or_else(|| {
            "File selesai diunduh tapi tidak terbaca di folder tujuan.".to_string()
        })?;
        let message = format!(
            "Selesai: {} ({}) dari link publik",
            info.file_name,
            format_bytes_id(info.size_bytes)
        );
        let mut done = DownloadProgress::simple("selesai", message.clone());
        done.percent = Some(100.0);
        progress(done);
        return Ok(ShareAttempt::Done(DownloadFileResult {
            ok: true,
            engine: "folder-publik".to_string(),
            files: vec![info],
            output_dir: request.output_dir.clone(),
            message,
        }));
    }

    let mut downloaded_done = DownloadProgress::simple(
        "mengunduh",
        format!(
            "Unduhan zip selesai ({})",
            format_bytes_id(downloaded)
        ),
    );
    downloaded_done.percent = Some(100.0);
    downloaded_done.downloaded_bytes = Some(downloaded);
    downloaded_done.total_bytes = total_bytes;
    progress(downloaded_done);
    progress(DownloadProgress::simple(
        "mengekstrak",
        format!(
            "Unduhan zip selesai ({}), mengekstrak ke folder tujuan…",
            format_bytes_id(downloaded)
        ),
    ));
    let extracted = extract_zip_archive(&part_path, &output_dir, progress);
    let _ = std::fs::remove_file(&part_path);
    let extracted = extracted?;
    if extracted.files.is_empty() {
        return Err(
            "Arsip folder publik kosong atau semua isinya tidak aman diekstrak.".to_string(),
        );
    }
    let mut message = format!(
        "Selesai: {} file diekstrak ke {}",
        extracted.files.len(),
        request.output_dir.trim()
    );
    if extracted.skipped_unsafe > 0 {
        message.push_str(&format!(
            " ({} entri tidak aman dilewati)",
            extracted.skipped_unsafe
        ));
    }
    let mut done = DownloadProgress::simple("selesai", message.clone());
    done.percent = Some(100.0);
    progress(done);
    Ok(ShareAttempt::Done(DownloadFileResult {
        ok: true,
        engine: "folder-publik".to_string(),
        files: extracted.files,
        output_dir: request.output_dir.clone(),
        message,
    }))
}

/// Unduh folder publik Nextcloud/Zodia sebagai zip lalu ekstrak.
/// Mencoba endpoint WebDAV publik baru dulu, lalu endpoint `/download`
/// lama, supaya server versi lama dan baru sama-sama jalan.
pub fn download_nextcloud_share(
    url: &reqwest::Url,
    request: &DownloadFileRequest,
    progress: &mut dyn FnMut(DownloadProgress),
) -> Result<DownloadFileResult, String> {
    let share = parse_nextcloud_share(url)
        .ok_or_else(|| "Link ini bukan link publik Nextcloud/Zodia.".to_string())?;
    let client = reqwest::blocking::Client::builder()
        .user_agent("LemoStudio/0.1")
        .connect_timeout(Duration::from_secs(30))
        .build()
        .map_err(|error| format!("Tidak bisa menyiapkan pengunduh: {error}"))?;
    progress(DownloadProgress::simple(
        "menyiapkan",
        "Link folder publik Nextcloud/Zodia terdeteksi, menyiapkan unduhan semua file…",
    ));
    let mut last_reason = String::new();
    for endpoint in nextcloud_download_endpoints(url, &share) {
        match download_nextcloud_attempt(&client, &endpoint, request, progress)? {
            ShareAttempt::Done(result) => return Ok(result),
            ShareAttempt::Retry(reason) => last_reason = reason,
        }
    }
    let message = format!(
        "Folder publik tidak bisa diunduh: {last_reason}. Pastikan link-nya publik tanpa password dan izin unduhnya tidak dimatikan pemilik folder."
    );
    progress(DownloadProgress::simple("gagal", message.clone()));
    Err(message)
}

// --- Pindai link: daftar isi dulu, unduh yang dipilih ---

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanDownloadLinkRequest {
    pub url: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScannedDownloadItem {
    pub id: String,
    pub name: String,
    /// Path relatif di dalam folder publik (Nextcloud/Zodia).
    pub relative_path: Option<String>,
    /// URL file langsung (halaman web umum).
    pub url: Option<String>,
    pub size_bytes: Option<u64>,
    pub content_type: Option<String>,
    /// Video | Audio | Gambar | Arsip | Dokumen | Lainnya
    pub kind: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanDownloadLinkResult {
    /// "folder-publik" | "halaman-web" | "file-langsung" | "platform"
    pub kind: String,
    pub title: Option<String>,
    pub items: Vec<ScannedDownloadItem>,
    pub message: String,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadSelectedRequest {
    pub url: String,
    pub output_dir: String,
    pub items: Vec<ScannedDownloadItem>,
}

pub fn download_file_kind(name: &str, content_type: Option<&str>) -> String {
    let mime = content_type.unwrap_or("").to_lowercase();
    if mime.starts_with("video/") {
        return "Video".to_string();
    }
    if mime.starts_with("audio/") {
        return "Audio".to_string();
    }
    if mime.starts_with("image/") {
        return "Gambar".to_string();
    }
    let extension = name
        .rsplit_once('.')
        .map(|(_, ext)| ext.to_lowercase())
        .unwrap_or_default();
    match extension.as_str() {
        "mp4" | "mkv" | "webm" | "mov" | "avi" | "m4v" => "Video",
        "mp3" | "m4a" | "wav" | "ogg" | "flac" | "aac" => "Audio",
        "jpg" | "jpeg" | "png" | "gif" | "webp" | "bmp" | "svg" => "Gambar",
        "zip" | "rar" | "7z" | "tar" | "gz" => "Arsip",
        "pdf" | "doc" | "docx" | "xls" | "xlsx" | "ppt" | "pptx" | "txt" | "srt" | "vtt"
        | "ass" => "Dokumen",
        _ => "Lainnya",
    }
    .to_string()
}

fn xml_unescape(value: &str) -> String {
    value
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&apos;", "'")
        .replace("&amp;", "&")
}

/// Ambil isi tag XML berdasarkan nama lokal (prefix namespace diabaikan),
/// mis. `d:href`, `oc:size`, atau `href` polos.
fn xml_tag_text(block: &str, local_name: &str) -> Option<String> {
    let mut search_from = 0;
    while let Some(open_rel) = block[search_from..].find('<') {
        let open = search_from + open_rel;
        let Some(close_bracket_rel) = block[open..].find('>') else {
            break;
        };
        let tag = &block[open + 1..open + close_bracket_rel];
        let tag_name = tag
            .trim()
            .trim_end_matches('/')
            .split_whitespace()
            .next()
            .unwrap_or("");
        let local = tag_name.rsplit(':').next().unwrap_or(tag_name);
        if local == local_name && !tag.starts_with('/') && !tag.ends_with('/') {
            let content_start = open + close_bracket_rel + 1;
            let closing = format!("</{tag_name}>");
            if let Some(end_rel) = block[content_start..].find(&closing) {
                return Some(xml_unescape(
                    block[content_start..content_start + end_rel].trim(),
                ));
            }
            return None;
        }
        search_from = open + close_bracket_rel + 1;
    }
    None
}

fn xml_blocks(xml: &str, local_name: &str) -> Vec<String> {
    let mut blocks = Vec::new();
    let mut search_from = 0;
    while let Some(open_rel) = xml[search_from..].find('<') {
        let open = search_from + open_rel;
        let Some(close_bracket_rel) = xml[open..].find('>') else {
            break;
        };
        let tag = &xml[open + 1..open + close_bracket_rel];
        let tag_name = tag
            .trim()
            .trim_end_matches('/')
            .split_whitespace()
            .next()
            .unwrap_or("")
            .to_string();
        let local = tag_name.rsplit(':').next().unwrap_or(&tag_name);
        if local == local_name && !tag.starts_with('/') && !tag.ends_with('/') {
            let closing = format!("</{tag_name}>");
            if let Some(end_rel) = xml[open..].find(&closing) {
                let end = open + end_rel + closing.len();
                blocks.push(xml[open..end].to_string());
                search_from = end;
                continue;
            }
        }
        search_from = open + close_bracket_rel + 1;
    }
    blocks
}

/// Parse jawaban PROPFIND WebDAV publik jadi daftar file.
pub fn parse_nextcloud_propfind(
    xml: &str,
    share: &NextcloudShare,
) -> (Option<String>, Vec<ScannedDownloadItem>) {
    let (title, items, _) = parse_nextcloud_propfind_entries(xml, share);
    (title, items)
}

/// Sama seperti parse_nextcloud_propfind, plus daftar subfolder (relatif)
/// supaya pindai bisa jalan Depth: 1 per folder. Depth: infinity sering
/// ditolak/diputus server Nextcloud/Zodia.
pub fn parse_nextcloud_propfind_entries(
    xml: &str,
    share: &NextcloudShare,
) -> (Option<String>, Vec<ScannedDownloadItem>, Vec<String>) {
    let mut title: Option<String> = None;
    let mut items = Vec::new();
    let mut collections = Vec::new();
    for block in xml_blocks(xml, "response") {
        let Some(href_raw) = xml_tag_text(&block, "href") else {
            continue;
        };
        let href = percent_decode(&href_raw);
        let display_name = xml_tag_text(&block, "displayname");
        let relative = [
            format!("/public.php/dav/files/{}/", share.token),
            "/public.php/webdav/".to_string(),
        ]
        .iter()
        .find_map(|marker| href.split(marker).nth(1).map(str::to_string))
        .map(|value| value.trim_matches('/').to_string());
        let Some(mut relative) = relative else {
            if title.is_none() {
                title = display_name;
            }
            continue;
        };
        if let Some(sub_path) = &share.sub_path {
            let prefix = sub_path.trim_matches('/');
            if relative == prefix {
                if title.is_none() {
                    title = display_name;
                }
                continue;
            }
            if let Some(stripped) = relative.strip_prefix(&format!("{prefix}/")) {
                relative = stripped.to_string();
            }
        }
        if relative.is_empty() {
            if title.is_none() {
                title = display_name;
            }
            continue;
        }
        let is_collection = xml_tag_text(&block, "resourcetype")
            .map(|value| value.contains("collection"))
            .unwrap_or(false)
            || block.contains("collection");
        if is_collection {
            if safe_zip_entry_path(&relative).is_some() && !collections.contains(&relative) {
                collections.push(relative);
            }
            continue;
        }
        if safe_zip_entry_path(&relative).is_none() {
            continue;
        }
        let name = display_name
            .filter(|value| !value.trim().is_empty())
            .unwrap_or_else(|| {
                relative
                    .rsplit('/')
                    .next()
                    .unwrap_or(&relative)
                    .to_string()
            });
        let size_bytes = xml_tag_text(&block, "getcontentlength")
            .and_then(|value| value.parse::<u64>().ok())
            .or_else(|| xml_tag_text(&block, "size").and_then(|value| value.parse().ok()));
        let content_type = xml_tag_text(&block, "getcontenttype");
        items.push(ScannedDownloadItem {
            id: relative.clone(),
            kind: download_file_kind(&name, content_type.as_deref()),
            name,
            relative_path: Some(relative),
            url: None,
            size_bytes,
            content_type,
        });
        if items.len() >= MAX_ZIP_ENTRIES {
            break;
        }
    }
    items.sort_by(|a, b| a.id.to_lowercase().cmp(&b.id.to_lowercase()));
    collections.sort_by(|a, b| a.to_lowercase().cmp(&b.to_lowercase()));
    (title, items, collections)
}

fn percent_encode_segment(segment: &str) -> String {
    let mut out = String::new();
    for byte in segment.bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.' | b'~') {
            out.push(byte as char);
        } else {
            out.push_str(&format!("%{byte:02X}"));
        }
    }
    out
}

fn nextcloud_webdav_url(
    url: &reqwest::Url,
    share: &NextcloudShare,
    relative_path: Option<&str>,
) -> reqwest::Url {
    let mut endpoint = url.clone();
    endpoint.set_query(None);
    endpoint.set_fragment(None);
    let mut path = format!(
        "{}/public.php/dav/files/{}",
        share.base_path, share.token
    );
    if let Some(sub_path) = &share.sub_path {
        for segment in sub_path.split('/').filter(|part| !part.is_empty()) {
            path.push('/');
            path.push_str(&percent_encode_segment(segment));
        }
    }
    if let Some(relative) = relative_path {
        for segment in relative.split('/').filter(|part| !part.is_empty()) {
            path.push('/');
            path.push_str(&percent_encode_segment(segment));
        }
    }
    endpoint.set_path(&path);
    endpoint
}

const BROWSER_USER_AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

fn nextcloud_client() -> Result<reqwest::blocking::Client, String> {
    reqwest::blocking::Client::builder()
        .user_agent(BROWSER_USER_AGENT)
        .http1_only()
        .connect_timeout(Duration::from_secs(30))
        .timeout(Duration::from_secs(60))
        .build()
        .map_err(|error| format!("Tidak bisa menyiapkan pemindai link: {error}"))
}

fn cookie_header_from(response: &reqwest::blocking::Response) -> Option<String> {
    let cookies: Vec<String> = response
        .headers()
        .get_all(reqwest::header::SET_COOKIE)
        .iter()
        .filter_map(|value| value.to_str().ok())
        .filter_map(|value| value.split(';').next().map(str::trim).map(str::to_string))
        .filter(|value| value.contains('='))
        .collect();
    (!cookies.is_empty()).then(|| cookies.join("; "))
}

/// Ambil halaman publik dulu (seperti browser): dapat cookie sesi +
/// HTML untuk fallback parse daftar file. Server Zodia/Nextcloud lama
/// sering memutus PROPFIND tanpa sesi/UA browser (error sending request).
fn fetch_nextcloud_public_page(
    client: &reqwest::blocking::Client,
    url: &reqwest::Url,
) -> (Option<String>, Option<String>, Option<String>) {
    match client
        .get(url.clone())
        .header(reqwest::header::ACCEPT, "text/html,application/xhtml+xml")
        .send()
    {
        Ok(mut response) => {
            let cookie = cookie_header_from(&response);
            if !response.status().is_success() {
                return (cookie, None, Some(format!("halaman publik HTTP {}", response.status().as_u16())));
            }
            let mut bytes = Vec::new();
            match response.by_ref().take(4 * 1024 * 1024).read_to_end(&mut bytes) {
                Ok(_) => (cookie, Some(String::from_utf8_lossy(&bytes).into_owned()), None),
                Err(error) => (cookie, None, Some(format!("halaman publik tidak terbaca ({error})"))),
            }
        }
        Err(error) => (None, None, Some(format!("halaman publik tidak terhubung ({error})"))),
    }
}

fn nextcloud_legacy_webdav_url(
    url: &reqwest::Url,
    share: &NextcloudShare,
    relative_path: Option<&str>,
) -> reqwest::Url {
    let mut endpoint = url.clone();
    endpoint.set_query(None);
    endpoint.set_fragment(None);
    let mut path = format!("{}/public.php/webdav", share.base_path);
    if let Some(sub_path) = &share.sub_path {
        for segment in sub_path.split('/').filter(|part| !part.is_empty()) {
            path.push('/');
            path.push_str(&percent_encode_segment(segment));
        }
    }
    if let Some(relative) = relative_path {
        for segment in relative.split('/').filter(|part| !part.is_empty()) {
            path.push('/');
            path.push_str(&percent_encode_segment(segment));
        }
    }
    endpoint.set_path(&path);
    endpoint
}

#[derive(Clone, Copy, PartialEq)]
enum NextcloudDavKind {
    /// Nextcloud 29+: /public.php/dav/files/<token>, tanpa auth.
    DavFiles,
    /// Nextcloud lama: /public.php/webdav, basic auth token:kosong.
    LegacyWebdav,
}

fn propfind_once(
    client: &reqwest::blocking::Client,
    endpoint: reqwest::Url,
    kind: NextcloudDavKind,
    share: &NextcloudShare,
    cookie: Option<&str>,
    body: &str,
) -> Result<String, String> {
    let method = reqwest::Method::from_bytes(b"PROPFIND").expect("PROPFIND method valid");
    let mut request = client
        .request(method, endpoint)
        .header("Depth", "1")
        .header(reqwest::header::CONTENT_TYPE, "application/xml; charset=utf-8")
        .header(reqwest::header::ACCEPT, "application/xml, text/xml, */*")
        .header("X-Requested-With", "XMLHttpRequest")
        .body(body.to_string());
    if let Some(cookie) = cookie {
        request = request.header(reqwest::header::COOKIE, cookie);
    }
    if kind == NextcloudDavKind::LegacyWebdav {
        request = request.basic_auth(&share.token, Some(""));
    }
    let response = request
        .send()
        .map_err(|error| format!("tidak bisa terhubung ({error})"))?;
    let status = response.status();
    if !status.is_success() {
        return Err(format!("server menjawab HTTP {}", status.as_u16()));
    }
    response
        .text()
        .map_err(|error| format!("jawaban server tidak terbaca ({error})"))
}

fn scan_nextcloud_dav(
    client: &reqwest::blocking::Client,
    url: &reqwest::Url,
    share: &NextcloudShare,
    kind: NextcloudDavKind,
    cookie: Option<&str>,
) -> Result<(Option<String>, Vec<ScannedDownloadItem>), String> {
    let body = r#"<?xml version="1.0" encoding="utf-8"?>
<d:propfind xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns">
  <d:prop>
    <d:displayname/>
    <d:getcontentlength/>
    <d:getcontenttype/>
    <d:resourcetype/>
    <oc:size/>
  </d:prop>
</d:propfind>"#;
    // BFS Depth: 1 per folder; Depth: infinity diputus banyak server.
    let mut queue: Vec<Option<String>> = vec![None];
    let mut visited: HashSet<String> = HashSet::new();
    let mut title: Option<String> = None;
    let mut items: Vec<ScannedDownloadItem> = Vec::new();
    let mut seen_items: HashSet<String> = HashSet::new();
    while let Some(dir) = queue.pop() {
        let key = dir.clone().unwrap_or_default();
        if !visited.insert(key) || visited.len() > 500 {
            continue;
        }
        let endpoint = match kind {
            NextcloudDavKind::DavFiles => nextcloud_webdav_url(url, share, dir.as_deref()),
            NextcloudDavKind::LegacyWebdav => {
                nextcloud_legacy_webdav_url(url, share, dir.as_deref())
            }
        };
        let xml = propfind_once(client, endpoint, kind, share, cookie, body)?;
        let (found_title, found_items, collections) =
            parse_nextcloud_propfind_entries(&xml, share);
        if title.is_none() {
            title = found_title;
        }
        for item in found_items {
            if seen_items.insert(item.id.clone()) {
                items.push(item);
            }
        }
        for collection in collections {
            if !visited.contains(&collection) {
                queue.push(Some(collection));
            }
        }
        if items.len() >= MAX_ZIP_ENTRIES {
            break;
        }
    }
    items.sort_by(|a, b| a.id.to_lowercase().cmp(&b.id.to_lowercase()));
    if items.is_empty() {
        return Err("daftar file kosong".to_string());
    }
    Ok((title, items))
}

fn json_unescape_string(value: &str) -> String {
    let mut out = String::new();
    let mut chars = value.chars();
    while let Some(ch) = chars.next() {
        if ch != '\\' {
            out.push(ch);
            continue;
        }
        match chars.next() {
            Some('n') => out.push('\n'),
            Some('t') => out.push('\t'),
            Some('r') => out.push('\r'),
            Some('u') => {
                let hex: String = chars.by_ref().take(4).collect();
                if let Some(decoded) = u32::from_str_radix(&hex, 16)
                    .ok()
                    .and_then(char::from_u32)
                {
                    out.push(decoded);
                }
            }
            Some(other) => out.push(other),
            None => {}
        }
    }
    out
}

fn collect_json_file_items(
    value: &serde_json::Value,
    items: &mut Vec<ScannedDownloadItem>,
    seen: &mut HashSet<String>,
) {
    match value {
        serde_json::Value::Object(map) => {
            let name = ["name", "basename", "displayname", "displayName", "filename"]
                .iter()
                .find_map(|key| map.get(*key).and_then(|v| v.as_str()))
                .map(|v| percent_decode(v.trim()))
                .filter(|v| !v.is_empty());
            if let Some(name) = name {
                let mime = ["mimetype", "mimeType", "contentType", "contenttype"]
                    .iter()
                    .find_map(|key| map.get(*key).and_then(|v| v.as_str()))
                    .map(str::to_string);
                let type_text = map
                    .get("type")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_lowercase();
                let is_dir = type_text == "dir"
                    || type_text == "folder"
                    || mime.as_deref() == Some("httpd/unix-directory");
                let path = ["path", "relativePath", "relative_path"]
                    .iter()
                    .find_map(|key| map.get(*key).and_then(|v| v.as_str()))
                    .map(|v| percent_decode(v.trim().trim_matches('/')))
                    .filter(|v| !v.is_empty());
                let relative = match &path {
                    Some(path) if path.ends_with(&name) => path.clone(),
                    Some(path) => format!("{path}/{name}"),
                    None => name.clone(),
                };
                let has_ext = name.rsplit_once('.').is_some_and(|(_, ext)| {
                    (2..=5).contains(&ext.len())
                        && ext.chars().all(|c| c.is_ascii_alphanumeric())
                });
                if !is_dir
                    && (has_ext || mime.is_some())
                    && safe_zip_entry_path(&relative).is_some()
                    && seen.insert(relative.to_lowercase())
                {
                    let size_bytes = ["size", "getcontentlength", "contentLength"]
                        .iter()
                        .find_map(|key| map.get(*key))
                        .and_then(|v| {
                            v.as_u64().or_else(|| {
                                v.as_str().and_then(|text| text.parse::<u64>().ok())
                            })
                        })
                        .filter(|size| *size > 0);
                    items.push(ScannedDownloadItem {
                        id: relative.clone(),
                        kind: download_file_kind(&name, mime.as_deref()),
                        name,
                        relative_path: Some(relative),
                        url: None,
                        size_bytes,
                        content_type: mime,
                    });
                }
            }
            for child in map.values() {
                collect_json_file_items(child, items, seen);
            }
        }
        serde_json::Value::Array(values) => {
            for child in values {
                collect_json_file_items(child, items, seen);
            }
        }
        _ => {}
    }
}

/// Fallback: parse halaman publik Nextcloud (initial-state base64 JSON +
/// string nama file tertanam) bila WebDAV diputus server.
pub fn parse_nextcloud_public_page(
    html: &str,
    _share: &NextcloudShare,
) -> (Option<String>, Vec<ScannedDownloadItem>) {
    use base64::Engine as _;
    let lower = html.to_lowercase();
    let title = lower.find("<title").and_then(|start| {
        let content_start = html[start..].find('>')? + start + 1;
        let content_end = lower[content_start..].find("</title>")? + content_start;
        let value = xml_unescape(html[content_start..content_end].trim());
        let value = value
            .split(" - ")
            .next()
            .unwrap_or(&value)
            .trim()
            .to_string();
        (!value.is_empty()).then_some(value)
    });
    let mut items = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();
    // Hidden input initial-state: value="base64-json".
    let mut search_from = 0;
    while let Some(found_rel) = lower[search_from..].find("initial-state-") {
        let found = search_from + found_rel;
        let Some(value_rel) = lower[found..].find("value=") else {
            break;
        };
        let value_start = found + value_rel + "value=".len();
        let bytes = html.as_bytes();
        if value_start >= bytes.len() {
            break;
        }
        let quote = bytes[value_start];
        if quote != b'"' && quote != b'\'' {
            search_from = value_start;
            continue;
        }
        let start = value_start + 1;
        let mut end = start;
        while end < bytes.len() && bytes[end] != quote {
            end += 1;
        }
        let encoded = xml_unescape(&html[start..end]);
        search_from = end;
        let decoded = base64::engine::general_purpose::STANDARD
            .decode(encoded.trim())
            .ok()
            .and_then(|bytes| serde_json::from_slice::<serde_json::Value>(&bytes).ok())
            .or_else(|| serde_json::from_str::<serde_json::Value>(&encoded).ok());
        if let Some(json) = decoded {
            collect_json_file_items(&json, &mut items, &mut seen);
        }
    }
    // String nama file tertanam di HTML/JSON mentah.
    if items.is_empty() {
        for extension in [
            ".mp4", ".mov", ".mkv", ".webm", ".avi", ".m4v", ".mp3", ".m4a", ".wav",
            ".jpg", ".jpeg", ".png", ".webp", ".zip", ".pdf",
        ] {
            let mut from = 0;
            while let Some(found_rel) = lower[from..].find(extension) {
                let found = from + found_rel;
                from = found + extension.len();
                // Mundur ke awal string (kutip / > / spasi).
                let mut start = found;
                while start > 0 {
                    let ch = html[..start].chars().last().unwrap_or(' ');
                    if matches!(ch, '"' | '\'' | '>' | '<' | '\n' | '\r' | '\t' | '=') {
                        break;
                    }
                    start -= ch.len_utf8();
                    if found - start > 300 {
                        break;
                    }
                }
                let raw = &html[start..found + extension.len()];
                let cleaned = percent_decode(&json_unescape_string(&xml_unescape(raw.trim())));
                let cleaned = cleaned
                    .trim_matches(|c| matches!(c, '"' | '\'' | ' ' | ',' | ':'))
                    .to_string();
                if cleaned.contains("://")
                    || cleaned.starts_with('/')
                    || cleaned.to_lowercase().contains("/apps/")
                    || cleaned.to_lowercase().contains("/core/")
                    || cleaned.to_lowercase().contains("preview")
                {
                    continue;
                }
                let name = cleaned
                    .rsplit('/')
                    .next()
                    .unwrap_or(&cleaned)
                    .trim()
                    .to_string();
                if name.len() < 5 || safe_zip_entry_path(&cleaned).is_none() {
                    continue;
                }
                if seen.insert(cleaned.to_lowercase()) {
                    items.push(ScannedDownloadItem {
                        id: cleaned.clone(),
                        kind: download_file_kind(&name, None),
                        name,
                        relative_path: Some(cleaned),
                        url: None,
                        size_bytes: None,
                        content_type: None,
                    });
                }
                if items.len() >= MAX_ZIP_ENTRIES {
                    break;
                }
            }
        }
    }
    items.sort_by(|a, b| a.id.to_lowercase().cmp(&b.id.to_lowercase()));
    (title, items)
}

fn scan_nextcloud_share(
    url: &reqwest::Url,
    share: &NextcloudShare,
) -> Result<ScanDownloadLinkResult, String> {
    let client = nextcloud_client()?;
    let (cookie, page_html, page_error) = fetch_nextcloud_public_page(&client, url);
    let mut reasons: Vec<String> = Vec::new();
    if let Some(error) = page_error {
        reasons.push(error);
    }
    for (kind, label) in [
        (NextcloudDavKind::DavFiles, "WebDAV publik"),
        (NextcloudDavKind::LegacyWebdav, "WebDAV lama"),
    ] {
        match scan_nextcloud_dav(&client, url, share, kind, cookie.as_deref()) {
            Ok((title, items)) => {
                let total: u64 = items.iter().filter_map(|item| item.size_bytes).sum();
                return Ok(ScanDownloadLinkResult {
                    kind: "folder-publik".to_string(),
                    title,
                    message: format!(
                        "Ketemu {} file di folder publik (total {}). Centang yang mau diunduh.",
                        items.len(),
                        format_bytes_id(total)
                    ),
                    items,
                });
            }
            Err(reason) => reasons.push(format!("{label}: {reason}")),
        }
    }
    if let Some(html) = page_html {
        let (title, items) = parse_nextcloud_public_page(&html, share);
        if !items.is_empty() {
            return Ok(ScanDownloadLinkResult {
                kind: "folder-publik".to_string(),
                title,
                message: format!(
                    "Ketemu {} file dari halaman publik (WebDAV ditolak server, ukuran mungkin tidak lengkap). Centang yang mau diunduh.",
                    items.len()
                ),
                items,
            });
        }
        reasons.push("halaman publik tidak memuat daftar file".to_string());
    }
    Err(format!(
        "Folder publik tidak bisa dipindai ({}). Kamu tetap bisa klik Unduh untuk mengambil semua sebagai zip, atau periksa apakah link-nya publik tanpa password.",
        reasons.join("; ")
    ))
}

/// Ambil link file langsung dari HTML halaman web umum (href/src).
pub fn extract_html_file_links(html: &str, base: &reqwest::Url) -> Vec<reqwest::Url> {
    let lower = html.to_lowercase();
    let mut seen: HashSet<String> = HashSet::new();
    let mut links = Vec::new();
    for attribute in ["href", "src"] {
        let mut search_from = 0;
        while let Some(found_rel) = lower[search_from..].find(attribute) {
            let found = search_from + found_rel;
            let mut cursor = found + attribute.len();
            let bytes = html.as_bytes();
            while cursor < bytes.len() && bytes[cursor].is_ascii_whitespace() {
                cursor += 1;
            }
            if cursor >= bytes.len() || bytes[cursor] != b'=' {
                search_from = found + attribute.len();
                continue;
            }
            cursor += 1;
            while cursor < bytes.len() && bytes[cursor].is_ascii_whitespace() {
                cursor += 1;
            }
            if cursor >= bytes.len() {
                break;
            }
            let value = if bytes[cursor] == b'"' || bytes[cursor] == b'\'' {
                let quote = bytes[cursor];
                let start = cursor + 1;
                let mut end = start;
                while end < bytes.len() && bytes[end] != quote {
                    end += 1;
                }
                &html[start..end]
            } else {
                let start = cursor;
                let mut end = start;
                while end < bytes.len()
                    && !bytes[end].is_ascii_whitespace()
                    && bytes[end] != b'>'
                {
                    end += 1;
                }
                &html[start..end]
            };
            search_from = cursor + value.len() + 1;
            let value = xml_unescape(value.trim());
            if value.is_empty()
                || value.starts_with('#')
                || value.to_lowercase().starts_with("javascript:")
                || value.to_lowercase().starts_with("data:")
                || value.to_lowercase().starts_with("mailto:")
            {
                continue;
            }
            let Ok(joined) = base.join(&value) else {
                continue;
            };
            if !matches!(joined.scheme(), "http" | "https") {
                continue;
            }
            if classify_url(&joined, "video") != DownloadEngine::Direct
                && parse_nextcloud_share(&joined).is_none()
            {
                continue;
            }
            if seen.insert(joined.to_string()) {
                links.push(joined);
                if links.len() >= 500 {
                    return links;
                }
            }
        }
    }
    links
}

fn scan_web_page(url: &reqwest::Url) -> Result<ScanDownloadLinkResult, String> {
    let client = reqwest::blocking::Client::builder()
        .user_agent("LemoStudio/0.1")
        .connect_timeout(Duration::from_secs(20))
        .timeout(Duration::from_secs(60))
        .build()
        .map_err(|error| format!("Tidak bisa menyiapkan pemindai link: {error}"))?;
    let mut response = client
        .get(url.clone())
        .header(reqwest::header::ACCEPT, "text/html,application/xhtml+xml")
        .send()
        .map_err(|error| format!("Halaman tidak bisa dibuka untuk dipindai: {error}"))?;
    if !response.status().is_success() {
        return Err(format!(
            "Halaman menjawab HTTP {} saat dipindai.",
            response.status().as_u16()
        ));
    }
    let content_type = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .unwrap_or("")
        .to_lowercase();
    if !content_type.contains("html") && !content_type.is_empty() {
        return Err(
            "Link ini bukan halaman web HTML, jadi tidak ada daftar link di dalamnya."
                .to_string(),
        );
    }
    let final_url = response.url().clone();
    let mut html_bytes = Vec::new();
    response
        .by_ref()
        .take(2 * 1024 * 1024)
        .read_to_end(&mut html_bytes)
        .map_err(|error| format!("Isi halaman tidak terbaca: {error}"))?;
    let html = String::from_utf8_lossy(&html_bytes).into_owned();
    let title = {
        let lower = html.to_lowercase();
        lower.find("<title").and_then(|start| {
            let content_start = html[start..].find('>')? + start + 1;
            let content_end = lower[content_start..].find("</title>")? + content_start;
            let value = xml_unescape(html[content_start..content_end].trim());
            (!value.is_empty()).then_some(value)
        })
    };
    let links = extract_html_file_links(&html, &final_url);
    if links.is_empty() {
        return Err(
            "Tidak ketemu link file langsung di halaman ini. Kalau ini halaman video platform, pakai tombol Unduh biasa (yt-dlp)."
                .to_string(),
        );
    }
    // Ukuran/jenis lewat HEAD, sejajar terbatas, gagal = ukuran tidak diketahui.
    let mut items: Vec<ScannedDownloadItem> = links
        .iter()
        .take(200)
        .map(|link| {
            let name = file_name_from_url(link)
                .unwrap_or_else(|| "file-unduhan".to_string());
            ScannedDownloadItem {
                id: link.to_string(),
                kind: download_file_kind(&name, None),
                name,
                relative_path: None,
                url: Some(link.to_string()),
                size_bytes: None,
                content_type: None,
            }
        })
        .collect();
    std::thread::scope(|scope| {
        for chunk in items.chunks_mut(16) {
            let client = client.clone();
            scope.spawn(move || {
                for item in chunk {
                    let Some(item_url) = item.url.clone() else {
                        continue;
                    };
                    if let Ok(head) = client.head(&item_url).send()
                        && head.status().is_success()
                    {
                        item.size_bytes = head.content_length();
                        item.content_type = head
                            .headers()
                            .get(reqwest::header::CONTENT_TYPE)
                            .and_then(|value| value.to_str().ok())
                            .map(str::to_string);
                        item.kind =
                            download_file_kind(&item.name, item.content_type.as_deref());
                    }
                }
            });
        }
    });
    Ok(ScanDownloadLinkResult {
        kind: "halaman-web".to_string(),
        title,
        message: format!(
            "Ketemu {} link file di halaman ini. Centang yang mau diunduh.",
            items.len()
        ),
        items,
    })
}

/// Pindai link utama: folder publik Nextcloud/Zodia atau halaman web umum.
pub fn scan_download_link_inner(
    request: &ScanDownloadLinkRequest,
) -> Result<ScanDownloadLinkResult, String> {
    let url = validate_download_url(&request.url)?;
    if let Some(share) = parse_nextcloud_share(&url) {
        return scan_nextcloud_share(&url, &share);
    }
    match classify_url(&url, "video") {
        DownloadEngine::Direct => {
            let name = file_name_from_url(&url).unwrap_or_else(|| "file-unduhan".to_string());
            Ok(ScanDownloadLinkResult {
                kind: "file-langsung".to_string(),
                title: None,
                message: "Link ini file langsung, tinggal klik Unduh.".to_string(),
                items: vec![ScannedDownloadItem {
                    id: url.to_string(),
                    kind: download_file_kind(&name, None),
                    name,
                    relative_path: None,
                    url: Some(url.to_string()),
                    size_bytes: None,
                    content_type: None,
                }],
            })
        }
        _ => scan_web_page(&url),
    }
}

fn stream_response_to_destination(
    mut response: reqwest::blocking::Response,
    destination: &Path,
    progress: &mut dyn FnMut(DownloadProgress),
    label: &str,
    overall_done_before: u64,
    overall_total: Option<u64>,
) -> Result<u64, String> {
    let part_path = {
        let mut part = destination.as_os_str().to_owned();
        part.push(".part");
        PathBuf::from(part)
    };
    let mut file = std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&part_path)
        .map_err(|error| format!("Folder tujuan tidak bisa ditulis: {error}"))?;
    let file_total = response.content_length();
    let mut downloaded: u64 = 0;
    let mut buffer = [0u8; 64 * 1024];
    let mut last_emit = Instant::now();
    let result = (|| -> Result<(), String> {
        loop {
            let read = response
                .read(&mut buffer)
                .map_err(|error| format!("Koneksi terputus saat mengunduh {label}: {error}"))?;
            if read == 0 {
                break;
            }
            downloaded += read as u64;
            if downloaded > MAX_FOLDER_ZIP_BYTES {
                return Err(format!(
                    "File {label} melebihi batas aman {}.",
                    format_bytes_id(MAX_FOLDER_ZIP_BYTES)
                ));
            }
            file.write_all(&buffer[..read])
                .map_err(|error| format!("Gagal menulis {label}: {error}"))?;
            if last_emit.elapsed() >= Duration::from_millis(250) {
                last_emit = Instant::now();
                let percent = overall_total
                    .filter(|total| *total > 0)
                    .map(|total| {
                        (overall_done_before + downloaded) as f64 * 100.0 / total as f64
                    })
                    .or_else(|| {
                        file_total
                            .filter(|total| *total > 0)
                            .map(|total| downloaded as f64 * 100.0 / total as f64)
                    });
                progress(DownloadProgress {
                    phase: "mengunduh".to_string(),
                    percent,
                    downloaded_bytes: Some(overall_done_before + downloaded),
                    total_bytes: overall_total.or(file_total),
                    speed_bps: None,
                    eta_seconds: None,
                    file_name: Some(label.to_string()),
                    message: match percent {
                        Some(value) => format!("Mengunduh {label}… {value:.1}%"),
                        None => format!(
                            "Mengunduh {label}… {}",
                            format_bytes_id(downloaded)
                        ),
                    },
                });
            }
        }
        file.flush()
            .map_err(|error| format!("Gagal menyelesaikan {label}: {error}"))?;
        Ok(())
    })();
    drop(file);
    if let Err(message) = result {
        let _ = std::fs::remove_file(&part_path);
        return Err(message);
    }
    std::fs::rename(&part_path, destination).map_err(|error| {
        let _ = std::fs::remove_file(&part_path);
        format!("Gagal memindahkan {label}: {error}")
    })?;
    Ok(downloaded)
}

/// Unduh file yang dicentang dari hasil pindai.
pub fn download_selected_inner(
    request: &DownloadSelectedRequest,
    progress: &mut dyn FnMut(DownloadProgress),
) -> Result<DownloadFileResult, String> {
    let url = validate_download_url(&request.url)?;
    let output_dir = PathBuf::from(request.output_dir.trim());
    if !output_dir.is_dir() {
        return Err(format!(
            "Folder tujuan tidak ditemukan: {}. Pilih folder yang sudah ada.",
            request.output_dir.trim()
        ));
    }
    if request.items.is_empty() {
        return Err("Belum ada file yang dicentang.".to_string());
    }
    if request.items.len() > MAX_ZIP_ENTRIES {
        return Err("Terlalu banyak file dipilih sekaligus.".to_string());
    }
    let overall_total: Option<u64> = {
        let known: Vec<u64> = request
            .items
            .iter()
            .filter_map(|item| item.size_bytes)
            .collect();
        if known.len() == request.items.len() {
            Some(known.iter().sum())
        } else {
            None
        }
    };
    let mut files: Vec<DownloadedFile> = Vec::new();
    let mut done_bytes: u64 = 0;

    if let Some(share) = parse_nextcloud_share(&url) {
        let client = nextcloud_client()
            .map_err(|error| error.replace("pemindai link", "pengunduh"))?;
        let (share_cookie, _, _) = fetch_nextcloud_public_page(&client, &url);
        for (index, item) in request.items.iter().enumerate() {
            let relative = item
                .relative_path
                .as_deref()
                .ok_or_else(|| "File pilihan tidak punya path folder publik.".to_string())?;
            let safe = safe_zip_entry_path(relative)
                .ok_or_else(|| format!("Path file tidak aman: {relative}"))?;
            let parent = match safe.parent() {
                Some(parent) if !parent.as_os_str().is_empty() => output_dir.join(parent),
                _ => output_dir.clone(),
            };
            std::fs::create_dir_all(&parent)
                .map_err(|error| format!("Gagal membuat subfolder tujuan: {error}"))?;
            let file_name = safe
                .file_name()
                .map(|name| name.to_string_lossy().into_owned())
                .unwrap_or_else(|| item.name.clone());
            let destination =
                unique_destination(&parent, &file_name, &|candidate| candidate.exists());
            progress(DownloadProgress::simple(
                "mengunduh",
                format!(
                    "Mengunduh {} ({}/{})…",
                    item.name,
                    index + 1,
                    request.items.len()
                ),
            ));
            // Endpoint utama WebDAV, cadangan endpoint download lama.
            let mut legacy = url.clone();
            legacy.set_fragment(None);
            let legacy_path = if share.uses_index_php {
                format!("{}/index.php/s/{}/download", share.base_path, share.token)
            } else {
                format!("{}/s/{}/download", share.base_path, share.token)
            };
            legacy.set_path(&legacy_path);
            {
                let (parent_part, file_part) = match relative.rsplit_once('/') {
                    Some((parent, file)) => (format!("/{parent}"), file.to_string()),
                    None => ("/".to_string(), relative.to_string()),
                };
                let mut pairs = legacy.query_pairs_mut();
                pairs.clear();
                pairs.append_pair("path", &parent_part);
                pairs.append_pair("files", &file_part);
            }
            let endpoints = [
                (nextcloud_webdav_url(&url, &share, Some(relative)), false),
                (
                    nextcloud_legacy_webdav_url(&url, &share, Some(relative)),
                    true,
                ),
                (legacy, false),
            ];
            let mut downloaded: Option<u64> = None;
            let mut last_reason = String::new();
            for (endpoint, use_token_auth) in endpoints {
                let mut request = client
                    .get(endpoint)
                    .header("X-Requested-With", "XMLHttpRequest");
                if let Some(cookie) = &share_cookie {
                    request = request.header(reqwest::header::COOKIE, cookie);
                }
                if use_token_auth {
                    request = request.basic_auth(&share.token, Some(""));
                }
                match request.send() {
                    Ok(response) if response.status().is_success() => {
                        let content_type = response
                            .headers()
                            .get(reqwest::header::CONTENT_TYPE)
                            .and_then(|value| value.to_str().ok())
                            .unwrap_or("")
                            .to_lowercase();
                        if content_type.contains("text/html") {
                            last_reason =
                                "server mengembalikan halaman web".to_string();
                            continue;
                        }
                        downloaded = Some(stream_response_to_destination(
                            response,
                            &destination,
                            progress,
                            &item.name,
                            done_bytes,
                            overall_total,
                        )?);
                        break;
                    }
                    Ok(response) => {
                        last_reason = format!("HTTP {}", response.status().as_u16());
                    }
                    Err(error) => {
                        last_reason = error.to_string();
                    }
                }
            }
            let Some(bytes) = downloaded else {
                return Err(format!(
                    "File {} tidak bisa diunduh ({last_reason}).",
                    item.name
                ));
            };
            done_bytes += bytes;
            if let Some(info) = downloaded_file_info(&destination) {
                files.push(info);
            }
        }
    } else {
        for (index, item) in request.items.iter().enumerate() {
            let item_url_text = item
                .url
                .as_deref()
                .ok_or_else(|| "File pilihan tidak punya URL.".to_string())?;
            let item_url = validate_download_url(item_url_text)?;
            progress(DownloadProgress::simple(
                "mengunduh",
                format!(
                    "Mengunduh {} ({}/{})…",
                    item.name,
                    index + 1,
                    request.items.len()
                ),
            ));
            let item_request = DownloadFileRequest {
                url: item_url_text.to_string(),
                output_dir: request.output_dir.clone(),
                quality: "best".to_string(),
                mode: "video".to_string(),
                playlist: false,
            };
            let result = if parse_nextcloud_share(&item_url).is_some() {
                download_nextcloud_share(&item_url, &item_request, progress)?
            } else if classify_url(&item_url, "video") == DownloadEngine::Direct {
                download_direct(&item_url, &item_request, progress)?
            } else {
                return Err(format!(
                    "Link pilihan {} bukan file langsung, tidak diunduh demi keamanan.",
                    item.name
                ));
            };
            done_bytes += result.files.iter().map(|file| file.size_bytes).sum::<u64>();
            files.extend(result.files);
        }
    }

    let message = format!(
        "Selesai: {} file pilihan terunduh ke {}",
        files.len(),
        request.output_dir.trim()
    );
    let mut done = DownloadProgress::simple("selesai", message.clone());
    done.percent = Some(100.0);
    done.downloaded_bytes = Some(done_bytes);
    done.total_bytes = overall_total;
    progress(done);
    Ok(DownloadFileResult {
        ok: true,
        engine: "pilihan".to_string(),
        files,
        output_dir: request.output_dir.clone(),
        message,
    })
}

// --- Analisa audio dulu: ambil audio ringan sebelum unduh video ---

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtractRemoteAudioRequest {
    /// Link utama (folder publik / file langsung / halaman file).
    pub url: String,
    /// Path relatif file di folder publik, bila dari hasil pindai.
    #[serde(default)]
    pub relative_path: Option<String>,
    /// URL file langsung, bila dari hasil pindai halaman web.
    #[serde(default)]
    pub file_url: Option<String>,
    pub output_dir: String,
    #[serde(default)]
    pub file_name: Option<String>,
}

fn find_ffmpeg_program() -> Option<String> {
    if let Ok(value) = std::env::var("LEMO_FFMPEG")
        && !value.trim().is_empty()
    {
        return Some(value.trim().to_string());
    }
    let names: &[&str] = if cfg!(windows) {
        &["ffmpeg.exe", "ffmpeg"]
    } else {
        &["ffmpeg"]
    };
    let path_var = std::env::var_os("PATH")?;
    for dir in std::env::split_paths(&path_var) {
        for name in names {
            let candidate = dir.join(name);
            if candidate.is_file() {
                return Some(candidate.to_string_lossy().into_owned());
            }
        }
    }
    None
}

/// Argumen FFmpeg ambil audio ringan (mono 16 kHz) dari URL streaming.
/// Murni untuk unit test; URL selalu sesudah `-i`, protokol dibatasi.
pub fn build_remote_audio_args(source_url: &str, output_path: &Path) -> Vec<String> {
    vec![
        "-nostdin".into(),
        "-hide_banner".into(),
        "-loglevel".into(),
        "error".into(),
        "-protocol_whitelist".into(),
        "file,http,https,tcp,tls,crypto".into(),
        "-i".into(),
        source_url.to_string(),
        "-vn".into(),
        "-ac".into(),
        "1".into(),
        "-ar".into(),
        "16000".into(),
        "-b:a".into(),
        "48k".into(),
        "-y".into(),
        output_path.to_string_lossy().into_owned(),
    ]
}

/// Ambil audio saja dari file video jarak jauh tanpa mengunduh videonya
/// utuh, sejauh server mendukung streaming/range. Folder publik
/// Nextcloud/Zodia tidak menyediakan endpoint audio-saja, jadi FFmpeg
/// membaca stream file-nya dan hanya menyimpan audionya; bila server
/// menolak streaming, error menjelaskan batas itu dan pengguna diarahkan
/// memakai metadata hasil pindai atau mengunduh videonya/proxy dulu.
pub fn extract_remote_audio_inner(
    request: &ExtractRemoteAudioRequest,
    progress: &mut dyn FnMut(DownloadProgress),
) -> Result<DownloadFileResult, String> {
    let url = validate_download_url(&request.url)?;
    let output_dir = PathBuf::from(request.output_dir.trim());
    if !output_dir.is_dir() {
        return Err(format!(
            "Folder tujuan tidak ditemukan: {}. Pilih folder yang sudah ada.",
            request.output_dir.trim()
        ));
    }
    let source_url = if let Some(share) = parse_nextcloud_share(&url) {
        let relative = request.relative_path.as_deref().ok_or_else(|| {
            "Pindai folder publik dulu lalu pilih file videonya untuk analisa audio.".to_string()
        })?;
        if safe_zip_entry_path(relative).is_none() {
            return Err(format!("Path file tidak aman: {relative}"));
        }
        nextcloud_webdav_url(&url, &share, Some(relative))
    } else if let Some(file_url) = request.file_url.as_deref() {
        validate_download_url(file_url)?
    } else if classify_url(&url, "video") == DownloadEngine::Direct {
        url.clone()
    } else {
        return Err(
            "Link platform video tidak bisa diambil audionya lewat streaming langsung di sini. Pakai Mode Audio saja (MP3) untuk ambil audionya dulu, lalu transkrip."
                .to_string(),
        );
    };
    let ffmpeg = find_ffmpeg_program().ok_or_else(|| {
        "FFmpeg tidak ditemukan, padahal dibutuhkan untuk mengambil audio ringan. Install FFmpeg lalu coba lagi.".to_string()
    })?;
    let analysis_dir = output_dir.join("analisa-audio");
    std::fs::create_dir_all(&analysis_dir)
        .map_err(|error| format!("Gagal membuat folder analisa-audio: {error}"))?;
    let stem = request
        .file_name
        .as_deref()
        .and_then(sanitize_file_name)
        .map(|name| {
            split_extension(&name)
                .0
                .to_string()
        })
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| "audio-analisa".to_string());
    let destination = unique_destination(
        &analysis_dir,
        &format!("{stem}-audio.mp3"),
        &|candidate| candidate.exists(),
    );
    progress(DownloadProgress::simple(
        "mengunduh",
        "Mengambil audio ringan saja (mono 16 kHz) untuk dianalisa, video belum diunduh…",
    ));
    let args = build_remote_audio_args(source_url.as_str(), &destination);
    let mut command = Command::new(&ffmpeg);
    command
        .args(&args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    hide_console_window(&mut command);
    let mut child = command
        .spawn()
        .map_err(|error| format!("Tidak bisa menjalankan FFmpeg: {error}"))?;
    let deadline = Instant::now() + Duration::from_secs(600);
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) => {
                if Instant::now() > deadline {
                    let _ = child.kill();
                    let _ = std::fs::remove_file(&destination);
                    return Err(
                        "Ambil audio kelamaan (lebih dari 10 menit) dan dibatalkan. Server mungkin tidak mendukung streaming/range; pakai metadata hasil pindai atau unduh videonya dulu."
                            .to_string(),
                    );
                }
                std::thread::sleep(Duration::from_millis(200));
            }
            Err(error) => {
                let _ = std::fs::remove_file(&destination);
                return Err(format!("Proses FFmpeg berhenti tidak wajar: {error}"));
            }
        }
    };
    let mut stderr_text = String::new();
    if let Some(mut stderr) = child.stderr.take() {
        let _ = stderr.read_to_string(&mut stderr_text);
    }
    let info = downloaded_file_info(&destination);
    if !status.success() || info.as_ref().is_none_or(|file| file.size_bytes == 0) {
        let _ = std::fs::remove_file(&destination);
        let tail: String = stderr_text
            .lines()
            .map(str::trim)
            .filter(|line| !line.is_empty())
            .last()
            .unwrap_or("FFmpeg gagal tanpa pesan.")
            .chars()
            .take(240)
            .collect();
        return Err(format!(
            "Audio saja tidak bisa diambil dari sumber ini ({tail}). Folder Zodia/Nextcloud memang tidak punya endpoint audio-saja; kalau streaming ditolak server, pakai metadata hasil pindai (nama/ukuran/jenis) untuk memilih, atau unduh videonya/proxy dulu baru analisa."
        ));
    }
    let info = info.expect("info checked above");
    let message = format!(
        "Audio ringan siap dianalisa: {} ({}) — video belum diunduh",
        info.file_name,
        format_bytes_id(info.size_bytes)
    );
    let mut done = DownloadProgress::simple("selesai", message.clone());
    done.percent = Some(100.0);
    progress(done);
    Ok(DownloadFileResult {
        ok: true,
        engine: "audio-dulu".to_string(),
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
        DownloadEngine::NextcloudShare => download_nextcloud_share(&url, request, progress),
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

/// Pindai link utama jadi daftar file (folder publik / halaman web).
/// Frontend: `invoke('scan_download_link', { request })`.
#[tauri::command]
pub async fn scan_download_link(
    request: ScanDownloadLinkRequest,
) -> Result<ScanDownloadLinkResult, String> {
    tauri::async_runtime::spawn_blocking(move || scan_download_link_inner(&request))
        .await
        .map_err(|error| format!("Pemindaian link berhenti tidak wajar: {error}"))?
}

/// Unduh file yang dicentang dari hasil pindai, dengan progress event sama.
#[tauri::command]
pub async fn download_selected_files(
    app: tauri::AppHandle,
    request: DownloadSelectedRequest,
) -> Result<DownloadFileResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut emit = |update: DownloadProgress| {
            if let Err(error) = app.emit(DOWNLOAD_PROGRESS_EVENT, update) {
                eprintln!("Tidak bisa mengirim progress unduhan ke UI: {error}");
            }
        };
        download_selected_inner(&request, &mut emit)
    })
    .await
    .map_err(|error| format!("Proses unduhan pilihan berhenti tidak wajar: {error}"))?
}

/// Ambil audio ringan saja untuk analisa sebelum unduh video terpilih.
#[tauri::command]
pub async fn extract_remote_audio(
    app: tauri::AppHandle,
    request: ExtractRemoteAudioRequest,
) -> Result<DownloadFileResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut emit = |update: DownloadProgress| {
            if let Err(error) = app.emit(DOWNLOAD_PROGRESS_EVENT, update) {
                eprintln!("Tidak bisa mengirim progress unduhan ke UI: {error}");
            }
        };
        extract_remote_audio_inner(&request, &mut emit)
    })
    .await
    .map_err(|error| format!("Proses ambil audio berhenti tidak wajar: {error}"))?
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
    fn detects_nextcloud_share_links_and_endpoints() {
        let zodia =
            validate_download_url("https://zodia.mybati.co.id/index.php/s/2rHzSek2fR3pez5")
                .unwrap();
        assert_eq!(classify_url(&zodia, "video"), DownloadEngine::NextcloudShare);
        let share = parse_nextcloud_share(&zodia).unwrap();
        assert_eq!(share.token, "2rHzSek2fR3pez5");
        assert_eq!(share.base_path, "");
        assert!(share.uses_index_php);
        let endpoints = nextcloud_download_endpoints(&zodia, &share);
        assert_eq!(
            endpoints[0].as_str(),
            "https://zodia.mybati.co.id/public.php/dav/files/2rHzSek2fR3pez5"
        );
        assert_eq!(
            endpoints[1].as_str(),
            "https://zodia.mybati.co.id/index.php/s/2rHzSek2fR3pez5/download"
        );

        let subpath =
            validate_download_url("https://cloud.example.com/nextcloud/s/AbCd1234EfGh5678?path=/footage/hook")
                .unwrap();
        let share = parse_nextcloud_share(&subpath).unwrap();
        assert_eq!(share.base_path, "/nextcloud");
        assert!(!share.uses_index_php);
        let endpoints = nextcloud_download_endpoints(&subpath, &share);
        assert_eq!(
            endpoints[0].as_str(),
            "https://cloud.example.com/nextcloud/public.php/dav/files/AbCd1234EfGh5678/footage/hook"
        );
        assert!(endpoints[1].as_str().contains("/nextcloud/s/AbCd1234EfGh5678/download"));

        // Bukan link share: platform dan file langsung tetap ke mesin lain.
        let youtube = validate_download_url("https://www.youtube.com/watch?v=abc").unwrap();
        assert_eq!(classify_url(&youtube, "video"), DownloadEngine::YtDlp);
        let direct = validate_download_url("https://example.com/s/video.mp4").unwrap();
        assert_eq!(classify_url(&direct, "video"), DownloadEngine::Direct);
    }

    #[test]
    fn zip_entry_paths_reject_traversal() {
        assert_eq!(
            safe_zip_entry_path("footage/hook wajib.mp4"),
            Some(PathBuf::from("footage").join("hook wajib.mp4"))
        );
        assert_eq!(safe_zip_entry_path("../jahat.exe"), None);
        assert_eq!(safe_zip_entry_path("footage/../../jahat.exe"), None);
        assert_eq!(safe_zip_entry_path("/etc/passwd"), None);
        assert_eq!(safe_zip_entry_path("C:\\Windows\\jahat.exe"), None);
        assert_eq!(safe_zip_entry_path("..\\jahat.exe"), None);
    }

    fn temp_test_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "lemo-downloader-test-{}-{name}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn make_test_zip(entries: &[(&str, &[u8])]) -> Vec<u8> {
        let mut writer = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
        let options = zip::write::SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Deflated);
        for (name, bytes) in entries {
            writer.start_file(*name, options).unwrap();
            writer.write_all(bytes).unwrap();
        }
        writer.finish().unwrap().into_inner()
    }

    #[test]
    fn extracts_zip_safely_without_overwrite() {
        let dir = temp_test_dir("extract");
        std::fs::write(dir.join("video.mp4"), b"lama").unwrap();
        let zip_path = dir.join("arsip.zip");
        std::fs::write(
            &zip_path,
            make_test_zip(&[
                ("video.mp4", b"baru"),
                ("footage/hook.mp4", b"hook"),
                ("../jahat.txt", b"jahat"),
            ]),
        )
        .unwrap();
        let mut phases = Vec::new();
        let extracted = extract_zip_archive(&zip_path, &dir, &mut |update| {
            phases.push(update.phase);
        })
        .unwrap();
        assert_eq!(extracted.files.len(), 2);
        assert_eq!(extracted.skipped_unsafe, 1);
        assert_eq!(std::fs::read(dir.join("video.mp4")).unwrap(), b"lama");
        assert_eq!(std::fs::read(dir.join("video (1).mp4")).unwrap(), b"baru");
        assert_eq!(
            std::fs::read(dir.join("footage").join("hook.mp4")).unwrap(),
            b"hook"
        );
        assert!(!dir.parent().unwrap().join("jahat.txt").exists());
        assert!(phases.iter().any(|phase| phase == "mengekstrak"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn downloads_public_folder_from_mock_nextcloud() {
        use std::io::{Read as _, Write as _};
        let zip_bytes = make_test_zip(&[
            ("ASSET HOOK DAN FOOTAGE WAJIB/clara black.mp4", b"video-clara"),
            ("ASSET HOOK DAN FOOTAGE WAJIB/leona cream.mov", b"video-leona"),
        ]);
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let server = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut request = Vec::new();
            let mut buffer = [0u8; 1024];
            loop {
                let read = stream.read(&mut buffer).unwrap();
                if read == 0 {
                    break;
                }
                request.extend_from_slice(&buffer[..read]);
                if request.windows(4).any(|window| window == b"\r\n\r\n") {
                    break;
                }
            }
            let request_text = String::from_utf8_lossy(&request).into_owned();
            assert!(
                request_text.contains("GET /public.php/dav/files/AbCd1234EfGh5678 "),
                "request: {request_text}"
            );
            assert!(request_text.to_lowercase().contains("accept: application/zip"));
            let header = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: application/zip\r\nContent-Disposition: attachment; filename=\"folder.zip\"\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                zip_bytes.len()
            );
            stream.write_all(header.as_bytes()).unwrap();
            stream.write_all(&zip_bytes).unwrap();
        });

        let dir = temp_test_dir("mock-nextcloud");
        let request = DownloadFileRequest {
            url: format!("http://127.0.0.1:{port}/index.php/s/AbCd1234EfGh5678"),
            output_dir: dir.to_string_lossy().into_owned(),
            quality: "best".to_string(),
            mode: "video".to_string(),
            playlist: true,
        };
        let mut phases = Vec::new();
        let result = download_file_inner(&request, &mut |update| phases.push(update.phase))
            .unwrap();
        server.join().unwrap();
        assert_eq!(result.engine, "folder-publik");
        assert_eq!(result.files.len(), 2);
        assert!(dir
            .join("ASSET HOOK DAN FOOTAGE WAJIB")
            .join("clara black.mp4")
            .is_file());
        assert!(phases.iter().any(|phase| phase == "mengunduh"));
        assert!(phases.iter().any(|phase| phase == "mengekstrak"));
        // Arsip sementara dibuang sesudah ekstrak.
        assert!(!dir.join(".lemo-folder-unduhan.zip.part").exists());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn parses_propfind_and_html_links() {
        let share = parse_nextcloud_share(
            &validate_download_url("https://zodia.mybati.co.id/index.php/s/2rHzSek2fR3pez5")
                .unwrap(),
        )
        .unwrap();
        let xml = r#"<?xml version="1.0"?>
<d:multistatus xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns">
  <d:response>
    <d:href>/public.php/dav/files/2rHzSek2fR3pez5/</d:href>
    <d:propstat><d:prop>
      <d:displayname>ASSET HOOK DAN FOOTAGE WAJIB</d:displayname>
      <d:resourcetype><d:collection/></d:resourcetype>
    </d:prop></d:propstat>
  </d:response>
  <d:response>
    <d:href>/public.php/dav/files/2rHzSek2fR3pez5/clara%20black.mp4</d:href>
    <d:propstat><d:prop>
      <d:displayname>clara black.mp4</d:displayname>
      <d:getcontentlength>2097152</d:getcontentlength>
      <d:getcontenttype>video/mp4</d:getcontenttype>
      <d:resourcetype/>
    </d:prop></d:propstat>
  </d:response>
  <d:response>
    <d:href>/public.php/dav/files/2rHzSek2fR3pez5/sub/leona.mov</d:href>
    <d:propstat><d:prop>
      <d:displayname>leona.mov</d:displayname>
      <d:getcontentlength>1048576</d:getcontentlength>
      <d:getcontenttype>video/quicktime</d:getcontenttype>
    </d:prop></d:propstat>
  </d:response>
</d:multistatus>"#;
        let (title, items) = parse_nextcloud_propfind(xml, &share);
        assert_eq!(title.as_deref(), Some("ASSET HOOK DAN FOOTAGE WAJIB"));
        assert_eq!(items.len(), 2);
        assert_eq!(items[0].relative_path.as_deref(), Some("clara black.mp4"));
        assert_eq!(items[0].size_bytes, Some(2097152));
        assert_eq!(items[0].kind, "Video");
        assert_eq!(items[1].relative_path.as_deref(), Some("sub/leona.mov"));

        let base = validate_download_url("https://example.com/campaign/").unwrap();
        let links = extract_html_file_links(
            r#"<a href="footage/clara.mp4">a</a><img src='/img/cover.jpg'><a href="https://www.youtube.com/watch?v=x">yt</a><a href="footage/clara.mp4">dup</a>"#,
            &base,
        );
        assert_eq!(links.len(), 2);
        assert_eq!(links[0].as_str(), "https://example.com/campaign/footage/clara.mp4");
    }

    #[test]
    fn scans_and_downloads_selected_from_mock_nextcloud() {
        use std::io::{Read as _, Write as _};
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let server = std::thread::spawn(move || {
            // 0) GET halaman publik (cookie sesi), 1) PROPFIND,
            // 2) GET halaman publik lagi, 3) GET file terpilih.
            for round in 0..4 {
                let (mut stream, _) = listener.accept().unwrap();
                let mut request = Vec::new();
                let mut buffer = [0u8; 2048];
                loop {
                    let read = stream.read(&mut buffer).unwrap();
                    if read == 0 {
                        break;
                    }
                    request.extend_from_slice(&buffer[..read]);
                    if let Some(header_end) = request
                        .windows(4)
                        .position(|window| window == b"\r\n\r\n")
                    {
                        let headers = String::from_utf8_lossy(&request[..header_end])
                            .to_lowercase();
                        let content_length = headers
                            .lines()
                            .find_map(|line| line.strip_prefix("content-length:"))
                            .and_then(|value| value.trim().parse::<usize>().ok())
                            .unwrap_or(0);
                        if request.len() >= header_end + 4 + content_length {
                            break;
                        }
                    }
                }
                let request_text = String::from_utf8_lossy(&request).into_owned();
                if round == 0 || round == 2 {
                    assert!(request_text.starts_with("GET /index.php/s/AbCd1234EfGh5678 "));
                    let body = "<html><head><title>Folder Campaign</title></head><body>publik</body></html>";
                    let header = format!(
                        "HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nSet-Cookie: oc_session=abc123; path=/\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                        body.len()
                    );
                    stream.write_all(header.as_bytes()).unwrap();
                    stream.write_all(body.as_bytes()).unwrap();
                } else if round == 1 {
                    assert!(request_text.starts_with("PROPFIND /public.php/dav/files/AbCd1234EfGh5678 "));
                    assert!(request_text.to_lowercase().contains("depth: 1"));
                    assert!(request_text.to_lowercase().contains("cookie: oc_session=abc123"));
                    let xml = r#"<?xml version="1.0"?><d:multistatus xmlns:d="DAV:">
<d:response><d:href>/public.php/dav/files/AbCd1234EfGh5678/</d:href><d:propstat><d:prop><d:displayname>Folder Campaign</d:displayname><d:resourcetype><d:collection/></d:resourcetype></d:prop></d:propstat></d:response>
<d:response><d:href>/public.php/dav/files/AbCd1234EfGh5678/clara.mp4</d:href><d:propstat><d:prop><d:displayname>clara.mp4</d:displayname><d:getcontentlength>11</d:getcontentlength><d:getcontenttype>video/mp4</d:getcontenttype></d:prop></d:propstat></d:response>
<d:response><d:href>/public.php/dav/files/AbCd1234EfGh5678/leona.mp4</d:href><d:propstat><d:prop><d:displayname>leona.mp4</d:displayname><d:getcontentlength>11</d:getcontentlength><d:getcontenttype>video/mp4</d:getcontenttype></d:prop></d:propstat></d:response>
</d:multistatus>"#;
                    let header = format!(
                        "HTTP/1.1 207 Multi-Status\r\nContent-Type: application/xml\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                        xml.len()
                    );
                    stream.write_all(header.as_bytes()).unwrap();
                    stream.write_all(xml.as_bytes()).unwrap();
                } else {
                    assert!(request_text.starts_with("GET /public.php/dav/files/AbCd1234EfGh5678/leona.mp4 "));
                    let body = b"video-leona";
                    let header = format!(
                        "HTTP/1.1 200 OK\r\nContent-Type: video/mp4\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                        body.len()
                    );
                    stream.write_all(header.as_bytes()).unwrap();
                    stream.write_all(body).unwrap();
                }
            }
        });
        let url = format!("http://127.0.0.1:{port}/index.php/s/AbCd1234EfGh5678");
        let scan = scan_download_link_inner(&ScanDownloadLinkRequest { url: url.clone() })
            .unwrap();
        assert_eq!(scan.kind, "folder-publik");
        assert_eq!(scan.items.len(), 2);
        let dir = temp_test_dir("mock-scan-selected");
        let selected = vec![scan.items[1].clone()];
        let result = download_selected_inner(
            &DownloadSelectedRequest {
                url,
                output_dir: dir.to_string_lossy().into_owned(),
                items: selected,
            },
            &mut |_| {},
        )
        .unwrap();
        server.join().unwrap();
        assert_eq!(result.files.len(), 1);
        assert_eq!(std::fs::read(dir.join("leona.mp4")).unwrap(), b"video-leona");
        assert!(!dir.join("clara.mp4").exists());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn parses_nextcloud_public_page_fallback() {
        use base64::Engine as _;
        let share = parse_nextcloud_share(
            &validate_download_url("https://zodia.mybati.co.id/index.php/s/2rHzSek2fR3pez5")
                .unwrap(),
        )
        .unwrap();
        let state = serde_json::json!({
            "files": [
                {"name": "clara black.mp4", "size": 2097152, "mimetype": "video/mp4", "type": "file"},
                {"name": "sub/leona.mov", "size": 1048576, "mimetype": "video/quicktime", "type": "file"},
                {"name": "folder", "type": "dir"}
            ]
        });
        let encoded = base64::engine::general_purpose::STANDARD
            .encode(serde_json::to_vec(&state).unwrap());
        let html = format!(
            "<html><head><title>ASSET HOOK DAN FOOTAGE WAJIB - ZODIA</title></head><body><input type=\"hidden\" id=\"initial-state-files-sharing\" value=\"{encoded}\"></body></html>"
        );
        let (title, items) = parse_nextcloud_public_page(&html, &share);
        assert_eq!(title.as_deref(), Some("ASSET HOOK DAN FOOTAGE WAJIB"));
        assert_eq!(items.len(), 2);
        assert_eq!(items[0].relative_path.as_deref(), Some("clara black.mp4"));
        assert_eq!(items[0].size_bytes, Some(2097152));
        assert_eq!(items[1].relative_path.as_deref(), Some("sub/leona.mov"));

        // Tanpa initial-state: nama file tertanam tetap ketemu.
        let (_, items) = parse_nextcloud_public_page(
            r#"<script>var files=["hook wajib.mp4","leona cream.mov"];</script>"#,
            &share,
        );
        assert_eq!(items.len(), 2);
    }

    #[test]
    fn remote_audio_args_are_light_and_safe() {
        let args = build_remote_audio_args(
            "https://zodia.mybati.co.id/public.php/dav/files/token/clara.mp4",
            Path::new("/tmp/analisa/clara-audio.mp3"),
        );
        let joined = args.join(" ");
        assert!(joined.contains("-vn -ac 1 -ar 16000 -b:a 48k"));
        assert!(joined.contains("-protocol_whitelist file,http,https,tcp,tls,crypto"));
        let input_index = args.iter().position(|arg| arg == "-i").unwrap();
        assert!(args[input_index + 1].starts_with("https://"));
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
