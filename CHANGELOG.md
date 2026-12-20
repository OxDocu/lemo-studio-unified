# Changelog

Semua perubahan penting Lemo Studio dicatat di sini.
Format mengikuti Keep a Changelog, versi mengikuti Semantic Versioning.

## [Belum rilis]

### Ditambah
- Dokumen proses pengembangan profesional (`docs/PROSES-PENGEMBANGAN.md`).
- Konverter: input aac/flac/opus/wma/aiff/avi dan output aac.
- Animasi teks 6 preset, Sambung Klip + transisi, Pra-Produksi,
  Unduh File multi-platform (yt-dlp) + cek/update yt-dlp, Konverter
  image/audio/video.
- Mode sederhana: beranda 3 alur, sidebar ringkas bahasa Indonesia.
- File picker + bahasa Indonesia untuk Clipper dan Audio.
- Modul gabungan: Captions (galeri model), Audio, Clipper, Skills/Rules
  sebagai preset visual, di atas fondasi Lemo Studio.

### Diperbaiki
- Versi plugin dialog Tauri disinkronkan (Rust 2.8.4 = frontend 2.8.4).
- Sidecar Audio/Clipper ikut bundle installer, error audio rapi,
  pencarian Python di Windows diperbaiki.
- Teks literal `\u2014` di halaman Affiliate.
