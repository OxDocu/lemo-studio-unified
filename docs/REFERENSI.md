# Referensi GitHub untuk Pengembangan Lemo Studio

Dikumpulkan 20 Des 2026. Repo-referensi untuk belajar pola/arsitektur,
bukan untuk menyalin kode tanpa memeriksa lisensinya. Periksa lisensi
tiap repo sebelum memakai kode apa pun; pola/ide umum aman dipelajari.

## Video editor desktop (Tauri/Rust/React)
- `AIEraDev/Clypra` (~3,4 rb star) — video editor Rust + Tauri v2 + React,
  hardware-accelerated. Referensi arsitektur timeline + performa.
- `Hao0321/Editkin` (~1,5 rb) — local-first video editor, timeline editable.
- `medhachim/CapRocket` — desktop editor gaya CapCut: timeline, offline.
  Paling dekat dengan kebutuhan pengganti CapCut Pro.
- `appergb/OpenTake` — AI video editor Rust/Tauri (fork GPL-3.0; hati-hati
  lisensi copyleft, jangan salin kode ke repo private tanpa pertimbangan).
- `AMVerge-team/AMVerge` — scene splitting + pencarian scene semantik +
  organisasi klip. Relevan untuk pra-produksi/aset.

## Timeline & FFmpeg
- `kajisho5/ffmpeg-skill` (~18 rb) — 41 tool FFmpeg dengan kontrak
  machine-readable untuk coding agent. Referensi pola perintah FFmpeg
  yang terstruktur (transisi, overlay, caption burn-in).
- `ipmotionmc/AiCut` — komponen editor React/Vue, canvas timeline,
  proyek JSON. Referensi model data timeline.
- `ColinGPT9/clips-studio` (~900) — AI clipper & editor open-source.
  Referensi alur clipper seperti modul Potong Jadi Shorts.

## Downloader yt-dlp GUI
- `vanloctech/youwee` (~1,7 rb) — downloader yt-dlp multi-platform
  (YouTube/TikTok/Instagram 1800+ situs). Referensi UX unduh + kualitas.
- `imsyy/yt-dlp-gui` (~860) — GUI yt-dlp cross-platform modern.
- `MediaHarbor/mediaharbor` — GUI media ripping + browsing.

## Caption / Whisper
- `vorniches/cutstorm` — editor dengan caption Whisper lokal.
- `MakeMyClip/editor` — AI editor, hapus silence/repeat; relevan untuk
  pembersihan otomatis rekaman.

## Cara memakai referensi ini
1. Pelajari pola: struktur timeline, model proyek JSON, UX preset,
   cara mereka menangani FFmpeg/yt-dlp sebagai proses eksternal.
2. Cek lisensi sebelum menyalin kode; utamakan MIT/Apache untuk
   pemakaian ulang, hindari GPL untuk kode yang masuk repo ini.
3. Catat di sini repo mana yang polanya benar-benar dipakai, supaya
   atribusi dan keputusan desain bisa dilacak.
