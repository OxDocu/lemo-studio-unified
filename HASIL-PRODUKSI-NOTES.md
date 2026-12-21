# Hasil Produksi — catatan implementasi

Visualisasi 70 disetujui user. Tanpa akun/antrean posting.

## Yang diterapkan

- **Pengaturan folder hasil produksi** di halaman Hasil Produksi:
  pilih folder (mis. `F:\Lemo Hasil Produksi`), tersimpan di
  `production-settings.json` di app data. Render baru masuk ke sana
  (`<folder>/<id-proyek>/render-<timestamp>-<profil>/`). Kosongkan +
  Simpan = kembali ke folder bawaan
  (`app_data/affiliate-renders`). Folder divalidasi absolut dan
  benar-benar bisa ditulis sebelum disimpan.
- **Pindah hasil lama**: centang "Pindahkan hasil lama" memindah
  folder render dari root lama ke root baru, lintas drive bisa
  (rename, fallback salin+lalu hapus). Tujuan yang sudah ada
  dilewati, tidak pernah menimpa. Manifest diperbarui path barunya.
  Hasil yang belum dipindah tetap kelihatan di daftar (dipindai dari
  folder aktif + folder bawaan) dan dihitung sebagai "di folder lama".
- **Nama file**: `produk-platform-durasi-tanggal-jam.mp4`, contoh
  `habotest-ht123-facebook-reels-27dtk-20261221-1802.mp4`.
  Slug aman Windows (aksen dilipat, maks 60 karakter), platform
  `shopee-video` -> `shopee`, jam lokal (chrono `Local`).
  Render lama `video.mp4` tetap terbaca.
- **Halaman Hasil Produksi** (`/hasil-produksi`, menu mode sederhana
  + lanjutan): grup per proyek, thumbnail frame asli
  (`thumbnail.jpg` dari FFmpeg saat render selesai, best-effort),
  waktu dibuat lokal, resolusi, ukuran, filter
  Semua/Belum/Sudah/Shopee/Sosmed, cari nama produk/file.
- **Status posting**: label SUDAH/BELUM DIPOSTING, klik untuk ganti,
  tersimpan di `render-result.json` per video.
- **Deskripsi + hashtag per video/platform**: saat render selesai,
  disusun dari brief & script yang sudah dibuat di awal proses
  (hook + pengantar + manfaat script AI, fallback deskripsi/fitur
  brief) + CTA sesuai platform, jadi versi Shopee dan sosmed beda.
  Hashtag dari nama produk + kategori + generik platform.
  Label sumber jujur: "dari brief & script AI awal" / "dari brief
  awal" / "edit sendiri". Tombol Salin deskripsi / Salin hashtag /
  Salin semua (clipboard), Edit deskripsi + hashtag lalu Simpan
  menulis balik ke manifest.
- **Bersihkan sisa render** (aman): hanya menghapus `assets/`,
  `index.html`, `render.json`, `video-rendered.mp4`. MP4, manifest,
  thumbnail, deskripsi tetap. Laporan byte terbebas.
- **Hapus video…**: menghapus folder render termasuk MP4, wajib
  ketik nama file persis (dicek di UI dan di Rust).
- Keamanan path: perintah kelola hanya menerima folder tepat
  `root/<proyek>/<render>` di root yang dikenal dengan manifest
  valid yang menunjuk MP4 di folder itu sendiri.
- Hapus proyek ikut membersihkan render proyek di folder custom.

## Tes

- `test:animation` 55/55 (4 tes baru `productionLibrary.test.mjs`:
  grup per proyek, salin semua, parse hashtag, format ukuran).
- `npm run build` lulus, oxlint file baru 0 error (1 warning
  set-state-in-effect pola reload yang sama seperti halaman lain).
- Harness Rust nyata (fungsi diekstrak persis dari `lib.rs`):
  nama file persis `habotest-ht123-facebook-reels-27dtk-20261221-1802.mp4`
  untuk 21 Des 2026 18.02 WIB, thumbnail frame dari MP4 dummy
  h264 270x480 2 detik, cleanup menghapus 3 sisa (5.008 byte)
  video+manifest tetap, pindah folder berhasil dan tujuan yang
  sudah ada ditolak.
- Tes Rust ditanam untuk CI: nama file slug/platform/durasi dan
  cleanup menjaga video+manifest.
- Screenshot final `71-hasil-final.png` dari build asli + mock Tauri
  (data contoh), sudah dilihat.

## Batasan jujur

- Crate Tauri penuh tidak bisa compile di VM ini (`gdk-3.0` tidak
  ada); compile Rust + render nyata ke folder F: menunggu
  CI/Windows user. Dependensi baru `chrono` (clock) untuk jam lokal
  nama file; `Cargo.lock` ikut berubah.
- Deskripsi bukan generate AI baru saat render: disusun dari
  brief/script AI yang sudah ada, dilabeli apa adanya. Render lama
  sebelum fitur ini deskripsinya kosong sampai diedit manual.
- Thumbnail hanya untuk render baru; render lama tampil ikon play.
- Hanya hasil render afiliasi yang dikelola; output fitur lain
  (Caption, Animasi Produk, Sambung Klip) belum masuk halaman ini.
