# Unduh File: router link, folder publik, pindai, analisa audio dulu

Branch: `kerja-satu-lembar`

- Router link otomatis tampil di UI: YouTube/TikTok/platform -> yt-dlp,
  folder publik Nextcloud/Zodia (`/s/<token>`) -> zip + ekstrak,
  file langsung -> unduh langsung, halaman web umum -> pindai link / yt-dlp.
- Folder publik: endpoint WebDAV publik Nextcloud 29+
  (`GET /public.php/dav/files/<token>`, `Accept: application/zip`),
  cadangan endpoint lama `/index.php/s/<token>/download`.
  Zip diunduh dengan progress, diekstrak aman (anti path traversal,
  symlink dilewati, batas entri/ukuran, file lama tidak ditimpa).
- Pindai link: PROPFIND WebDAV publik untuk daftar file folder
  (nama, ukuran, jenis), halaman web umum dipindai link file langsungnya
  (ukuran/jenis via HEAD). Centang pilih, unduh yang dicentang atau semua.
- Analisa audio dulu: platform memakai mode audio yt-dlp; file langsung
  dan file folder publik diambil audionya ringan (mono 16 kHz) lewat
  streaming FFmpeg tanpa menyimpan video, lalu transkrip Whisper +
  analisa momen, baru unduh video terpilih.
  Batas jujur: Nextcloud/Zodia tidak punya endpoint audio-saja; bila
  streaming ditolak server, pakai metadata hasil pindai untuk memilih
  atau unduh video/proxy dulu.
- Tes: harness Rust downloader 24/24 (mock Nextcloud zip, PROPFIND,
  unduh terpilih, ekstrak aman), router frontend 1/1, build hijau,
  oxlint 0 error, screenshot mock scan.
- Belum terbukti: compile Tauri penuh, endpoint Zodia asli, Whisper asli,
  dan render/rasa pakai di Windows pengguna.

## Perbaikan pindai Zodia (30 Des 2026)

- Error pengguna: `error sending request` ke `public.php/webdav`.
- Pindai sekarang meniru browser: GET halaman publik dulu (cookie sesi,
  UA browser, HTTP/1.1), lalu PROPFIND `Depth: 1` per folder (bukan
  `infinity` yang sering diputus server) ke
  `/public.php/dav/files/<token>` (Nextcloud 29+), cadangan
  `/public.php/webdav` basic auth token:kosong (Nextcloud lama).
- Bila WebDAV tetap ditolak, fallback parse halaman publik
  (initial-state base64 JSON + nama file tertanam).
- Unduh terpilih ikut memakai cookie sesi + endpoint WebDAV lama.
- Tes: harness Rust downloader 25/25 (mock cookie+Depth 1, parse
  halaman publik). Endpoint Zodia asli tidak terjangkau dari mesin
  Muse (koneksi diputus), bukti asli menunggu Windows pengguna.
