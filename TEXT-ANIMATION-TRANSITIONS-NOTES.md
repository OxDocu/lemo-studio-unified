# Batch pengganti CapCut Pro + pra-produksi/downloader/konverter — catatan

Belum di-commit/push. Parent yang push. Auto-updater TIDAK termasuk batch ini.

## Yang dibuat

### 1. Animasi teks (di halaman Caption)
- Modul baru `crates/caption-core/src/text_animation.rs`: 6 preset render .ass
  nyata — Pop (`\t` skala), Memantul (rangkaian `\move`), Mesin Tik (event
  bertahap + kursor), Zoom Masuk (`\t` skala+alpha), Geser Naik
  (`\move`+`\fad`), Sorot Kata (karaoke `\kf` per kata). Input teks +
  mulai/durasi/kanvas/font/posisi vertikal, validasi + escape teks user.
- Command Tauri `list_text_animation_presets` + `render_text_animation_ass`
  di `src-tauri/src/captions.rs`, terdaftar di `lib.rs`.
- UI `src/components/TextAnimationGallery.tsx` (+ css sendiri) di
  CaptionsPage: kartu preset klik, pratinjau loop CSS/JS, teks contoh bisa
  diedit, kontrol timing/posisi, Render/Unduh/Salin .ass, catatan jujur
  pratinjau = pendekatan, hasil sebenarnya file .ass.

### 2. Sambung Klip + transisi (`/sambung-klip`)
- Backend `src-tauri/src/transitions.rs`, command `join_clips`
  (spawn_blocking): normalisasi crop-fill 1080x1920 30fps, audio 44100
  stereo, klip tanpa audio diberi anullsrc, probe ffprobe untuk offset.
- Transisi per sambungan: potong langsung (concat), fade, slide
  (slideleft), zoom (zoomin), whip (smoothleft — padanan terdekat, xfade
  tidak punya whip motion-blur sejati), glitch (pixelize — padanan
  terdekat), blur (hblur); audio acrossfade. Durasi 0,1–2 dtk, divalidasi
  < klip terpendek. FFmpeg dari env `LEMO_FFMPEG`/`LEMO_FFPROBE` lalu PATH,
  error Indonesia + ekor stderr.
- UI bahasa Indonesia: tambah klip satu-satu via file picker (+ path
  manual), urut naik/turun/hapus, transisi per sambungan + terapkan ke
  semua, pilih output, status/hasil.

### 3. Pra-Produksi (`/pra-produksi`)
- Beberapa rencana, satu aktif: brief (judul/ide, produk, target, hook,
  script, shotlist, aset, platform, jadwal) + checklist 8 item bawaan
  (centang/tambah/hapus, progress).
- Simpan otomatis localStorage `lemo-preproduction-v1` — perangkat ini
  saja, dinyatakan di UI; data rusak disanitasi.
- Referensi 5 skill asli dari `resources/skills/skills.json` (judul+
  deskripsi persis): Hook & Naskah Video Pendek, TikTok Script,
  Storyboard and previsualization direction, Pemilih Segmen Berbasis
  Brief, Flow Affiliate Video.

### 4. Unduh File (`/unduh-file`) — multi-platform berbasis yt-dlp
- URL medsos (YouTube/TikTok/Instagram/X/Facebook dll via yt-dlp) atau
  file langsung (fallback reqwest, maks 4 GiB, tidak menimpa, suffix
  (1)/(2), nama dari Content-Disposition, anti-traversal).
- Kualitas terbaik/1080/720/480, mode video / audio MP3, playlist mati
  default (opsi centang sadar), progress event dari yt-dlp.
- Deteksi yt-dlp: env `LEMO_YTDLP` → PATH → `python -m yt_dlp`; tidak ada
  → pesan cara install (winget/pip), tidak unduh binary otomatis. Tanpa
  cookie/login, tanpa bypass DRM (`--ignore-config`, URL setelah `--`).
- Cek/update yt-dlp di halaman: versi terpasang, tombol cek versi terbaru
  (API rilis GitHub yt-dlp), tombol update dengan konfirmasi UI yang
  menjalankan cara sesuai install terdeteksi (`yt-dlp -U` / pip /
  winget upgrade), status Indonesia.
- Command: `downloader_probe`, `download_file`, `check_ytdlp_update`,
  `update_ytdlp`.

### 5. Konverter (`/konverter`)
- Gambar png/jpg/webp via crate image (alpha→jpg latar putih; webp
  lossless). Audio wav/mp3/m4a/ogg dan video mp4/mov/webm/mkv + ekstrak
  MP3 via FFmpeg (env `LEMO_FFMPEG` lalu PATH). Preset Tinggi/Standar/
  Kecil. Command `convert_media`. Error Indonesia, input tidak ditimpa.

### 6. Integrasi + perbaikan versi
- Sidebar mode sederhana berkelompok: MENU (Beranda, Pra-Produksi, Bikin
  Video Afiliasi, Sambung Klip, Potong Jadi Shorts, Caption, Audio,
  Proyek Saya) + ALAT (Unduh File, Konverter). Mode lanjutan juga memuat
  halaman baru. Beranda: 3 kartu tetap, kartu Caption menyebut animasi
  teks, strip tautan kecil Pra-Produksi/Sambung/Unduh/Konverter.
- **Version mismatch CI run #9 diperbaiki**: npm
  `@tauri-apps/plugin-dialog` `^2.9.0` → `~2.8.4` (terpasang 2.8.4),
  sama dengan crate Rust tauri-plugin-dialog 2.8.4. Cargo.toml/lock tidak
  berubah untuk perbaikan ini.

## Tes nyata (mesin ini)
- `npm run build` lulus setelah integrasi penuh.
- caption-core: **124 tes lulus** (12 baru animasi teks: tag khas tiap
  preset, validasi ASS, total `\kf`, escape, input invalid).
- Sambung Klip: harness salinan persis logika inti, 6 unit test; render
  nyata 3 klip contoh (720p+suara, vertikal tanpa suara, persegi 24fps)
  total 7,5 dtk → fade+slide 6,500 dtk, zoom+blur 6,500, whip+glitch
  6,500, potong langsung 7,500, fade 0,8+potong 6,700; semua ffprobe
  1080x1920 30fps AAC 44100 stereo. Transisi kepanjangan ditolak rapi.
- Konverter: harness salinan persis, 8 unit test; convert nyata
  png→jpg 320x240, png→webp, wav→mp3 192kbps 2,00 dtk, mp4→webm
  VP9+Opus 2,03 dtk, mp4→mp3 ekstrak 2,02 dtk; pasangan format tak masuk
  akal ditolak Indonesia.
- Downloader: harness kode inti sama persis, 17 unit test; yt-dlp nyata
  mengunduh Big Buck Bunny CC 360p (991.017 byte, h264 640x360 10 dtk),
  mode audio MP3 nyata 3,02 dtk, file langsung reqwest nyata (redirect +
  Content-Disposition, suffix (1), hash cocok). Cek update: API GitHub
  terjangkau, latest 2026.12.12 = terpasang. Update sungguhan TIDAK
  dijalankan di mesin ini (konstruksi perintah ter-unit-test).
- Screenshot (vite preview + Chromium headless, mock Tauri seperlunya,
  data preset asli): `~/workspace/lemo-ui-screenshots/10-animasi-teks.png`,
  `11-sambung-klip.png`, `12-pra-produksi.png`, `13-unduh-file.png`,
  `14-konverter.png`, `15-beranda-baru.png` — semua dilihat, tidak blank,
  sidebar berkelompok tampil rapi.

## Batasan jujur
- Crate Tauri penuh tidak ter-compile di VM Linux ini (gdk-3.0 tidak
  ada): wrapper command baru terbukti logikanya via harness salinan
  persis; compile Windows dibuktikan CI setelah push.
- FFmpeg + yt-dlp eksternal (PATH/env), belum dibundel installer; UI
  memberi pesan cara install. Merge/mp3 downloader butuh FFmpeg.
- YouTube dari VM ini timeout (jaringan/proxy VM): extractor platform
  belum terbukti end-to-end di sini, perlu uji di Windows user. Cek
  update via reqwest di VM gagal TLS proxy MITM; internet langsung
  normal.
- Animasi teks: hasil .ass belum otomatis dibakar ke video di app;
  font/warna tetap; pratinjau CSS pendekatan.
- Sambung Klip: tambah satu-satu (picker belum multi), tanpa progress
  bar, output existing ditimpa, maks 50 klip, crop-fill memotong sisi
  klip landscape.
- Pra-Produksi: localStorage perangkat ini saja, tidak sinkron, tidak
  terhubung Proyek Saya. Deskripsi skill salinan bisa basi bila
  skills.json berubah.
- Downloader: tanpa tombol batal; heuristik jenis install yt-dlp bisa
  salah baca venv (pesan error diarahkan ke pip/winget); reqwest
  rustls webpki roots bisa gagal di proxy CA khusus (opsi
  `rustls-tls-native-roots` keputusan terpisah).
- Konverter: webp selalu lossless, tanpa resize/batch/GIF, subtitle
  tidak dibawa, output existing ditimpa (dialog OS mengonfirmasi).

## File persis untuk push parent
Baru:
- `crates/caption-core/src/text_animation.rs`
- `crates/caption-core/tests/text_animation_tests.rs`
- `src/components/TextAnimationGallery.tsx`
- `src/components/textAnimation.css`
- `src-tauri/src/transitions.rs`
- `src/pages/JoinClipsPage.tsx`
- `src/lib/joinClips.ts`
- `src/pages/joinClips.css`
- `src/pages/PreProductionPage.tsx`
- `src/lib/preProduction.ts`
- `src/pages/preProduction.css`
- `src-tauri/src/downloader.rs`
- `src/pages/DownloaderPage.tsx`
- `src/lib/downloader.ts`
- `src/pages/downloader.css`
- `src-tauri/src/converter.rs`
- `src/lib/converter.ts`
- `src/pages/ConverterPage.tsx`
- `src/pages/converter.css`
- `TEXT-ANIMATION-TRANSITIONS-NOTES.md`

Berubah:
- `crates/caption-core/src/lib.rs`
- `src-tauri/src/captions.rs`
- `src/lib/captions.ts`
- `src/pages/CaptionsPage.tsx`
- `src-tauri/src/lib.rs`
- `src/App.tsx`
- `src/components/AppLayout.tsx`
- `src/pages/DashboardPage.tsx`
- `package.json`
- `package-lock.json`
