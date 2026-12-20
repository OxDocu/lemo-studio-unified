# Proses Pengembangan Lemo Studio

Dokumen ini adalah jalur resmi setiap fitur/perbaikan Lemo Studio, diadaptasi
dari praktik tim profesional (SDLC + trunk-based development + CI/CD) untuk
tim kecil: satu pemilik produk (Ali) + Muse sebagai developer. Tujuannya:
app ini bisa dipakai kerja beneran, bukan sekadar demo.

## Prinsip

1. **Main selalu bisa dipakai.** Branch `main` tidak pernah dalam keadaan rusak.
   Build merah diperbaiki atau di-revert sebelum kerja lain.
2. **Perubahan kecil, sering.** Satu batch = satu tema. Batch besar dipecah.
3. **Bukti sebelum klaim.** Tiga status dibedakan selalu: (a) teruji di
   komputer Muse, (b) CI Windows hijau, (c) terkonfirmasi jalan di Windows
   pemilik. Fitur baru "selesai" setelah (c) untuk alur utamanya.
4. **Tes matriks format.** Setiap konverter/importer/ekspor diuji semua format
   yang ditawarkan UI + format umum yang akan dicoba pengguna pertama kali
   (pelajaran kasus AAC, 19 Des 2026).
5. **Tidak ada rahasia di repo.** Kunci penandatanganan updater, token, dan
   password hanya di GitHub Actions secrets / password manager.
6. **Rilis membosankan.** Rilis = prosedur tetap: versi naik, changelog,
   CI hijau, installer, tag. Bukan acara dadakan.

## Tahapan setiap fitur

### 1. Kebutuhan (sebelum ngoding)
- Masalahnya apa, untuk alur kerja apa (pra-produksi / produksi /
  pasca-produksi / ekspor / posting).
- Definisi selesai: pengguna bisa melakukan apa, dengan file contoh apa.
- Yang sengaja TIDAK dikerjakan dicatat (contoh: import skill ditunda).

### 2. Desain
- Alur klik dalam mode sederhana, bahasa Indonesia, preset visual bila
  berupa pilihan gaya.
- Bila menyentuh data: skema/migrasi SQLite dipikirkan dulu, migrasi harus
  aman untuk data lama (backward compatible).
- Dependensi eksternal baru (FFmpeg, yt-dlp, Python) dinyatakan eksplisit:
  dideteksi, pesan error jelas, tidak ditemukan pengguna saat ekspor.

### 3. Pengembangan
- Kerja di salinan lokal Muse, tes dengan file nyata.
- Commit kecil per tema dengan pesan jelas (bahasa Indonesia).
- Branch fitur berumur pendek (< 2 hari) untuk perubahan berisiko;
  perubahan kecil boleh langsung main selama CI hijau.
- Pemilik mengembangkan/mencoba via mode dev di `F:\lemo-studio-unified`
  (`npm run tauri dev`, `git pull` untuk update).

### 4. Pengujian
- Unit test untuk logika murni (Rust/TS), integration test untuk pipeline
  (render, convert, download) dengan file contoh nyata + verifikasi ffprobe.
- Matriks format untuk konverter; kasus tepi: file hilang, ekstensi aneh,
  path dengan spasi, tool eksternal tidak ada, klip tanpa audio.
- Screenshot UI sebelum pemilik diminta mencoba.
- Checklist regresi manual singkat dijalankan sebelum rilis (menu utama:
  Beranda, Sambung Klip, Caption, Audio, Unduh File, Konverter).

### 5. CI (otomatis tiap push)
Urutan fail-fast di GitHub Actions (Windows):
checkout → Node/Rust → `npm ci` → build frontend → tes caption-core →
compile+tes Tauri → build installer NSIS → upload artifact.
Target umpan balik < 15 menit; cache dependensi bila mulai lambat.

### 6. Rilis
- Semantic versioning `MAJOR.MINOR.PATCH`, satu versi sinkron di
  `package.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`.
- `CHANGELOG.md` diperbarui tiap rilis; tag git `vX.Y.Z`.
- Installer dari CI yang hijau; pemilik install menimpa versi lama
  (data proyek aman), tanpa uninstall.
- Tujuan berikutnya: GitHub Releases + auto-updater Tauri (manifest
  `latest.json` bertanda tangan; kunci privat hanya di Actions secrets,
  kunci publik di `tauri.conf.json`). Repo private berarti endpoint
  updater perlu host statis atau repo rilis terpisah — keputusan pemilik.
- Rollback: installer versi sebelumnya tetap tersedia; data pengguna
  tidak pernah dihapus oleh update.

### 7. Pemeliharaan
- Error dari pemilik dikumpulkan, diperbaiki satu batch, satu installer.
- Setiap bug yang lolos menjadi kasus tes baru di matriks.
- Update dependensi berkala; versi plugin Tauri (Rust vs npm) harus
  sinkron mayor/minor (pelajaran run #9).
- yt-dlp: fitur cek/update di dalam app; FFmpeg/Python: deteksi + pesan
  cara install, target jangka panjang dibundel/dikelola app.

## Peta jalan menuju produksi penuh

Urutan yang disepakati (20 Des 2026):
1. Bakar caption + animasi teks otomatis ke render Sambung Klip.
2. Pra-produksi tersambung ke proyek nyata (aset, brief, checklist).
3. Preset ekspor TikTok/Shorts/Reels (resolusi, bitrate, loudness).
4. Rilis berversi + changelog + auto-updater.
5. Posting terjadwal (butuh koneksi akun; dibahas terpisah).

## Referensi praktik
- Trunk-based development + CI cepat + artefak sekali bangun:
  praktik DORA/CI-CD tim kecil.
- Tauri updater: plugin updater+process, `createUpdaterArtifacts`,
  manifest `latest.json` di GitHub Releases, penandatanganan Ed25519.
