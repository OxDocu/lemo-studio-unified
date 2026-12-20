# Animasi Produk + Hapus Proyek — catatan lokal

Belum di-commit/push. Parent yang push, lalu CI Windows membuktikan
compile Tauri-nya; bukti di Windows pemilik menyusul setelah `git pull`
+ mode dev / installer berikutnya.

## Yang dibuat

### Animasi Produk (`/animasi-produk`, menu mode sederhana + lanjutan)
- Scene per foto produk: file picker (jpg/jpeg/png/webp/bmp) + path
  manual, urut naik/turun/hapus, durasi per foto 1–30 detik, hasil
  vertikal 1080×1920 30fps.
- Animasi foto 2D 8 opsi: Zoom masuk/keluar (Ken Burns), Geser
  kiri/kanan/atas/bawah (pan), Putar pelan, Diam. Render FFmpeg
  zoompan anti-jitter: scale crop-fill 2160×3840 dulu, zoompan turun
  ke 1080×1920 fps tetap; putar via `rotate` setelah scale 1,12×.
- Transisi antar foto: fade/slide/zoom/blur (xfade) + potong langsung,
  durasi 0,1–2 detik, divalidasi lebih pendek dari foto terpendek.
- Teks per scene: bebas, posisi atas/tengah/bawah, **14 opsi animasi
  teks** (lihat bawah), dibakar otomatis ke video (ASS caption-core +
  filter `ass` libass, font bundel Poppins ExtraBold via fontsdir di
  folder kerja sementara; path relatif agar aman dari escaping Windows).
  Jendela teks menghormati overlap transisi.
- Audio opsional musik/VO: dipotong mengikuti total durasi, fade-out
  0,5 detik; tanpa audio diberi trek senyap AAC stereo.
- UI bahasa Indonesia: preset cepat "Hook → Keunggulan → CTA" (3 scene
  template teks bisa diedit, juga jadi keadaan awal halaman), chip
  visual animasi foto berpratinjau CSS bergerak, chip 14 animasi teks
  + pratinjau teks beranimasi, total durasi tampil.
- Backend `src-tauri/src/product_animation.rs`: command
  `render_product_animation`, validasi + error bahasa Indonesia,
  FFmpeg/ffprobe dari env `LEMO_FFMPEG`/`LEMO_FFPROBE` lalu PATH.

### Animasi teks 6 → 14 preset (caption-core)
Baru: Fade Halus, Geser dari Kiri, Geser dari Kanan, Turun dari Atas,
Goyang (`\frz` berosilasi), Berdenyut (skala berulang), Muncul per
Kata, Garis Bawah Tumbuh (gambar `\p1` + `\clip` teranimasi, lebar
diestimasi per kelas karakter, dikalibrasi render libass nyata).
Plus API linimasa `render_text_animation_timeline_ass` (banyak teks
beda preset/waktu/posisi/font dalam satu ASS) dan opsi `font_family`.
Galeri halaman Caption ikut menampilkan 14 preset + pratinjau CSS baru.

### Hapus proyek
- Backend command `delete_project(id)` di `src-tauri/src/lib.rs`:
  satu DELETE di `projects`; semua tabel anak
  (affiliate_workflows, affiliate_photos, affiliate_audio_assets,
  video_generation_jobs, production_specifications,
  creative_treatments) sudah `ON DELETE CASCADE` di skema, dan
  `PRAGMA foreign_keys = ON` ditegaskan di koneksi. Folder aset yang
  jelas milik proyek ikut dihapus: `product-images/<id>`,
  `audio-assets/<id>`, `production-specification-images/<id>`,
  `affiliate-renders/<id>`, `generation-assets/<id>` di app-data.
  Kegagalan bersih-bersih file dilaporkan sebagai peringatan, bukan
  menggagalkan penghapusan. Id tidak valid / proyek tidak ada ditolak
  dengan pesan bahasa Indonesia.
- UI: tombol "Hapus" per proyek di daftar Affiliate video production
  dan Proyek Saya (komponen `DeleteProjectButton`), konfirmasi
  bahasa Indonesia menyebut nama proyek + yang ikut terhapus.
  Daftar langsung diperbarui lewat context `remove`.

## Bukti tes nyata (komputer Muse, 20 Des 2026)
- caption-core: seluruh tes lulus (`--no-default-features`), termasuk
  8 tes preset baru + tes linimasa; total file tes animasi teks 20.
- Animasi Produk render nyata (harness salinan persis logika backend,
  command Tauri dilepas): 3 foto contoh buatan FFmpeg (gradien,
  kotak kuning, grid), animasi zoom-in/geser-kiri/putar, transisi
  fade+slide 0,5 dtk, teks Pop atas / Garis Bawah Tumbuh bawah /
  Berdenyut tengah, musik nada 12 dtk → MP4 **8,000 dtk** (9 − 2×0,5),
  ffprobe h264 1080×1920 30fps + AAC 44100 stereo. Frame tengah tiap
  scene diekstrak dan dilihat: teks terbakar terbaca, posisi benar,
  garis kuning tumbuh terlihat.
- Matriks animasi foto: kedelapan animasi dirender satu-satu (1,5 dtk,
  1080×1920) dan transisi zoom/blur/none antar 2 scene (3,5/3,5/4,0
  dtk) — semua berhasil.
- Hapus proyek: harness salinan persis fungsi DB dari lib.rs
  (skema asli + create/list/delete): proyek dummy + baris anak di 3
  tabel + folder aset 5 jenis untuk 2 proyek; setelah hapus, proyek
  target + anak + foldernya hilang, proyek lain utuh semua; hapus
  ulang dan id 0 ditolak. Tes yang sama ditanam sebagai unit test di
  lib.rs untuk CI Windows.
- `npm run build` lulus, oxlint file baru/berubah 0 warning, dist
  dibersihkan.
- Screenshot: `~/workspace/lemo-ui-screenshots/16-animasi-produk.png`
  (vite preview + Chromium headless, mock `list_projects` kosong;
  halaman tampil penuh, sidebar mode sederhana memuat Animasi Produk).

## Batasan jujur
- Crate Tauri penuh tidak ter-compile di VM ini (gdk tidak ada):
  logika backend terbukti via harness salinan persis; compile Windows
  dibuktikan CI setelah push; alur klik nyata menunggu Windows pemilik.
- FFmpeg eksternal (PATH/env), belum dibundel installer.
- Foto dipotong crop-fill memenuhi frame vertikal; belum ada pilihan
  fit/blur-background. Lebar garis bawah hasil estimasi karakter,
  bisa sedikit lebih panjang/pendek dari teks sebenarnya.
- Pratinjau CSS pendekatan; hasil render ASS/FFmpeg yang sebenarnya.
- Hapus proyek tidak bisa dibatalkan dan tidak ada tong sampah;
  konfirmasi adalah satu-satunya pengaman. Render di luar folder
  per-proyek (mis. motion-graphics-renders bertimestamp) tidak ikut
  dihapus karena tidak jelas pemiliknya.

## File untuk push parent
Baru:
- `src-tauri/src/product_animation.rs`
- `src/lib/productAnimation.ts`
- `src/pages/ProductAnimationPage.tsx`
- `src/pages/productAnimation.css`
- `src/components/DeleteProjectButton.tsx`
- `ANIMASI-PRODUK-NOTES.md` (file ini)

Berubah:
- `crates/caption-core/src/text_animation.rs`
- `crates/caption-core/src/lib.rs`
- `crates/caption-core/tests/text_animation_tests.rs`
- `src-tauri/src/lib.rs` (modul + command render/delete + tes hapus)
- `src-tauri/src/captions.rs` (font_family None + jumlah preset 14)
- `src/App.tsx` (route /animasi-produk)
- `src/App.css` (baris proyek + tombol hapus)
- `src/components/AppLayout.tsx` (menu Animasi Produk)
- `src/components/TextAnimationGallery.tsx` (14 preset + per kata)
- `src/components/textAnimation.css` (pratinjau preset baru)
- `src/components/AffiliateProjectList.tsx` (tombol hapus)
- `src/components/ProjectList.tsx` (tombol hapus)
- `src/context/ProjectContext.tsx` (remove)
- `src/context/project-store-context.ts` (remove)
- `src/lib/projectStore.ts` (deleteProject)
- `CHANGELOG.md`
