# Perbaikan Konverter: input AAC (dan format lain) — catatan lokal

Belum di-commit/push. Parent yang push.

## Masalah

User lapor file audio AAC tidak bisa dikonversi. Penyebab: ekstensi
`aac` tidak ada di filter file picker, deteksi format frontend, maupun
backend, jadi file ditolak sebagai "format belum didukung" sebelum
FFmpeg sempat bekerja — padahal FFmpeg sanggup membaca AAC.

## Yang diubah

- `src-tauri/src/converter.rs`
  - Konstanta input terpisah dari output: `AUDIO_INPUT_FORMATS`
    (wav/mp3/m4a/aac/ogg/flac/opus/wma/aiff) dan
    `VIDEO_INPUT_FORMATS` (mp4/mov/webm/mkv/avi).
  - `kind_of_format` memakai daftar input; `aif` dinormalisasi ke
    `aiff` (seperti `jpeg` -> `jpg`).
  - Output audio ditambah `aac` (AAC mentah ADTS, `-f adts`),
    melengkapi `m4a` (AAC dalam wadah MP4). Bitrate mengikuti preset:
    tinggi 256k / standar 192k / kecil 96k.
  - Pesan error daftar format diperbarui.
  - Unit test: deteksi aac/flac/opus/wma/aiff/aif/.AAC sebagai audio,
    avi sebagai video, plan aac->mp3, flac->aac, avi->mp4, dan argumen
    FFmpeg output aac.
- `src/lib/converter.ts`
  - `AUDIO_INPUT_FORMATS` + `VIDEO_INPUT_FORMATS` untuk deteksi;
    `AUDIO_FORMATS` (output) ditambah `aac`.
- `src/pages/ConverterPage.tsx`
  - Filter file picker memuat format input baru; teks deskripsi dan
    pesan format-tidak-didukung diperbarui.

Catatan: flac/opus/wma/aiff/avi diterima sebagai **input** saja;
output tetap wav/mp3/m4a/aac/ogg (audio) dan mp4/mov/webm/mkv (video).

## Bukti tes nyata (mesin ini)

Harness Rust dari salinan persis logika `converter.rs`
(`plan_conversion` + `ffmpeg_args` + `convert_with_ffmpeg`, tanpa
bagian image/Tauri) dikompilasi dengan rustc dan dijalankan:

- File `tone.aac` dibuat FFmpeg (sine 440 Hz, 2 dtk, codec aac).
- aac -> mp3: output codec mp3, durasi 2,04 dtk, 50.826 byte.
- aac -> wav: output codec pcm_s16le, durasi 2,04 dtk, 180.302 byte.
- flac -> aac: output codec aac (format aac/ADTS), durasi 2,04 dtk,
  33.441 byte.
- Deteksi format aac/flac/opus/wma/aiff/aif/avi terverifikasi assert.
- `npm run build` lulus (dist dibersihkan sesudahnya).

Unit test Rust baru belum dijalankan lewat cargo di mesin ini (crate
Tauri penuh tidak ter-compile di VM, gdk tidak ada); logika yang sama
terbukti lewat harness di atas, compile+tes Windows dibuktikan CI
setelah push.

## File persis untuk push

- `src-tauri/src/converter.rs`
- `src/lib/converter.ts`
- `src/pages/ConverterPage.tsx`
- `CONVERTER-AAC-FIX-NOTES.md` (file ini)
