# Captions Merge Notes

Modul Captions dari repo `caption-maker` sudah digabung ke Lemo Studio
(salinan lokal, belum di-commit/push ke mana pun).

## Yang ditambah

- `crates/caption-core/` — salinan utuh crate `caption-core` dari
  caption-maker (engine render ASS, 12 preset bawaan di `presets/`,
  font OFL di `assets/fonts/`, tes integrasi di `tests/`).
  Lisensi/atribusi ikut disalin: `LICENSE` (MIT),
  `THIRD_PARTY_NOTICES.md`, `PRESETS.md`, dan file `*-OFL.txt` per font.
- `src-tauri/src/captions.rs` — modul Tauri baru dengan dua command:
  - `list_caption_presets` → daftar 12 preset (id, nama, kategori,
    font, kata per baris).
  - `render_caption_ass(wordsJson, presetId, width, height)` →
    menerima words-json (`[{"text","start_ms","end_ms"}]`) dan
    mengembalikan teks file `.ass` hasil render preset.
- `src/lib/captions.ts` — wrapper `invoke` untuk dua command di atas.
- `src/pages/CaptionsPage.tsx` — halaman Captions: pilih preset,
  atur ukuran video, edit words-json, render, lihat dan unduh `.ass`.

## Yang diubah

- `src-tauri/Cargo.toml` — dependency path `caption-core`
  (`default-features = false`) dan fitur opsional `captions-whisper`
  yang meneruskan ke `caption-core/whisper`.
- `src-tauri/Cargo.lock` — ter-update otomatis oleh Cargo.
- `src-tauri/src/lib.rs` — `pub mod captions;` + dua command
  didaftarkan di `invoke_handler`.
- `src/App.tsx` — route `/captions`.
- `src/components/AppLayout.tsx` — menu "Captions" di grup Production.
- `src/App.css` — styling minimal halaman Captions di akhir file.

Repo sumber `caption-maker` tidak diubah.

## Whisper: belum aktif secara default

Fitur transkripsi Whisper **sengaja dimatikan** di build default supaya
build tidak butuh cmake/clang untuk mengompilasi whisper.cpp.
Kemampuannya tidak dihapus; aktifkan dengan:

```sh
cargo build --features captions-whisper   # di src-tauri, butuh cmake + clang
```

Command transkripsi dari audio belum diekspos ke UI — langkah berikutnya.

## Cara menjalankan

```sh
npm install
npm run tauri dev
```

Lalu buka menu **Captions** di sidebar.

## Verifikasi yang sudah dijalankan (19 Desember 2026, Linux)

- `cargo test --no-default-features` di `crates/caption-core`:
  **112 tes lulus, 0 gagal** (ass_preset 28, ass 14, ass_validator 7,
  audio 2, exporter 6, group 8, merge 9, preset 13, video 25).
- Tes unit modul `captions.rs` (3 tes: daftar preset, render `.ass`,
  penolakan input buruk) lulus lewat harness sementara di luar repo,
  karena `cargo check` penuh `src-tauri` di Linux ini berhenti di
  dependensi sistem Tauri: `Package gdk-3.0 was not found`
  (crate `gdk-sys`). Di Windows/mesin dev pemilik repo, jalankan
  `cargo test` di `src-tauri` untuk verifikasi penuh.
- `npm run build` (tsc + vite): **lulus**, termasuk halaman Captions.
- `cargo tree` memastikan `caption-core` terhubung sebagai path
  dependency dan fitur `captions-whisper` ter-resolve ke
  `whisper-rs 0.14.2` + `clap` (belum di-build).

## Langkah berikutnya

1. Ekspos command transkripsi Whisper (audio → words-json) di balik
   fitur `captions-whisper`, plus UI pilih model/file audio.
2. Burn-in `.ass` ke MP4 memakai `caption_core::video`
   (`build_burn_args`, font terbundel) dan FFmpeg yang sudah dipakai Lemo.
3. Sambungkan hasil transkrip dari modul Clipper (clip-pro) ke halaman
   Captions supaya words-json tidak perlu ditempel manual.
4. Setelah semua modul masuk, hasil gabungan dipindah ke repo GitHub
   baru tersendiri; repo lama tidak ditimpa.
