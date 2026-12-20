# Mode Video Custom + Penempatan Teks Bebas — catatan lokal

Belum commit/push. Parent yang push.

## Yang dibuat

### Mode custom (galeri Mode Video, storyboard afiliasi)
- Tombol **Buat Mode Sendiri**; mode custom tampil berdampingan 21 default
  dengan badge "Custom", bisa diedit (pensil) dan dihapus (konfirmasi
  bahasa Indonesia). Hapus mode yang sedang terpilih -> kembali Klasik;
  proyek yang sudah memakainya tetap bisa render dari snapshot definisi
  di workflow proyek (`workflow.customMotionMode`, tersimpan di SQLite).
- Pustaka mode custom persisten di **localStorage perangkat ini**
  (`lemo-custom-video-modes-v1`, pola sama seperti uiMode/pra-produksi) —
  jujur: belum sinkron antar perangkat; yang ikut proyek adalah snapshot
  definisinya, bukan pustakanya.
- **Semua komponen visual editable** (audit dari render-demo.html):
  - Latar: 2 warna gradien + arah 0-360°
  - Pola: jenis (8), kekuatan/opacity, ukuran, kecepatan drift
  - Produk: ukuran, posisi Y, bentuk bingkai (stiker/tanpa/membulat/
    lingkaran), warna bingkai, kelengkungan, kekuatan+blur bayangan,
    gerakan melayang (bob+tilt)
  - Badge: teks (kosong = nama produk), warna badge/teks (otomatis =
    aksen/putih), ukuran, posisi X/Y
  - Judul: warna, ukuran, ketebalan 400-900, perataan kiri/tengah/kanan,
    rotasi -45..45°, geser standar, **posisi bebas X/Y** (drag pratinjau
    + slider/angka)
  - Teks pendukung: isi, warna, ukuran (komponen baru di renderer)
  - CTA: warna tombol/teks, ukuran, posisi Y, denyut on/off; panah
    keranjang on/off + warna; confetti on/off + jumlah + ukuran;
    bar progress on/off + warna
  - Gerakan: gaya masuk produk, animasi teks, transisi antar scene,
    kecepatan masuk + kecepatan teks
- Pratinjau editor mencerminkan editan (gradien/pola/produk/badge/judul/
  pendukung/CTA/confetti/progress/panah) dan judul bisa diseret.
- Renderer benar-benar memakai definisi: frontend -> workflow SQLite ->
  Rust `validated_custom_motion_mode` (hex/enum/range/teks) ->
  render.json `motionMode:"custom"` + `customMotionMode` ->
  render-demo.html validasi ulang -> canvas. Definisi rusak/tidak dikenal
  jatuh ke renderer Klasik, bukan error/crash.
- Mode bawaan tidak berubah: field baru semua punya default = perilaku lama.

### Penempatan teks bebas
- **Mode custom**: judul bebas X/Y % (drag + slider/angka), perataan,
  skala (ukuran judul), rotasi. Berlaku scene hook, scene tengah, endcard.
- **Animasi Produk**: teks per scene bebas X/Y % (klik/seret di pratinjau
  + slider/angka presisi), perataan kiri/tengah/kanan, skala 50-250%,
  rotasi -45..45°. Preset atas/tengah/bawah tetap ada dan mengosongkan
  posisi bebas. Render ASS: `\pos(x,y)` + alignment style 4/5/6 + Angle
  style + font terskala (caption-core `TextAnimationOptions` diperluas:
  `x_percent`, `align`, `rotation_deg`, `scale_percent`).
- Cakupan persis: storyboard/mode custom + Animasi Produk. Halaman Caption
  (animasi teks mandiri) belum dapat UI posisi bebas di batch ini,
  walau mesin ASS-nya sudah mendukung.

## Bukti tes nyata
- `npm run build` lulus; oxlint file baru/diubah 0 warning.
- Harness TS: simpan+muat pustaka custom, definisi lama tanpa field baru
  terisi default, clamp range, hex/pola/label rusak ditolak, entri
  pustaka korup dibuang.
- Harness renderer: definisi custom sampai `motionMode()`, warna jahat
  ditolak, mode bawaan tetap jalan, definisi hilang -> Klasik.
- Frame renderer nyata (Chromium headless, render-demo.html + render.json
  custom lengkap): badge "PROMO GILA" merah di X25%, gradien 45°, pola
  blobs, bingkai membulat, judul ungu miring di posisi bebas X25%/Y70%,
  teks pendukung, CTA hijau Y82%, panah, confetti, progress — dilihat
  sendiri di frame hook + endcard.
- caption-core: seluruh tes lulus, termasuk tes baru
  `free_text_position_align_rotation_scale_reach_ass` (x25%/y70% ->
  `\pos(270,1344)`, align 4, Angle 12, font 76->114).
- Burn-in ASS nyata via FFmpeg: frame menunjukkan teks di kiri-bawah
  miring sesuai posisi bebas.
- Screenshot editor: drag judul terbukti mengubah X=25/Y=70 (dibaca dari
  input angka), simpan membuat kartu Custom kedua dan terpilih:
  `~/workspace/lemo-ui-screenshots/18-mode-custom.png` (dilihat sendiri).
- Tes Rust baru `custom_motion_mode_validation_...` ditanam di lib.rs
  untuk CI (compile Tauri penuh tidak jalan di VM ini: gdk tidak ada).

## Batasan jujur
- Pustaka mode custom localStorage per perangkat; snapshot di proyek yang
  membuat render portabel.
- Pratinjau editor pendekatan CSS (bukan frame renderer); foto produk asli
  belum dipakai di kartu/pratinjau.
- Tanda rotasi: canvas mode custom positif = searah jarum jam; ASS
  Animasi Produk positif = berlawanan jarum jam (konvensi ASS).
- Teks pendukung hanya tampil scene pertama + endcard (mengikuti judul).
- Posisi bebas bisa menaruh teks keluar area aman/terpotong — itu pilihan
  pengguna, tidak dikunci.
- Compile Windows + klik nyata menunggu CI/Windows pemilik.

## File untuk push parent
Baru:
- `src/lib/customVideoModes.ts`
- `CUSTOM-VIDEO-MODE-NOTES.md`
Berubah:
- `src/components/VideoModeGallery.tsx`
- `src/components/videoModeGallery.css`
- `src/lib/motionModes.ts`
- `src/types/affiliate.ts`
- `src/pages/AffiliateWorkflowPage.tsx`
- `src/lib/productAnimation.ts`
- `src/pages/ProductAnimationPage.tsx`
- `src/pages/productAnimation.css`
- `src-tauri/src/lib.rs`
- `src-tauri/src/render-demo.html`
- `src-tauri/src/product_animation.rs`
- `src-tauri/src/captions.rs`
- `crates/caption-core/src/text_animation.rs`
- `crates/caption-core/tests/text_animation_tests.rs`
- `CHANGELOG.md`

## Halaman Mode Video Saya (20 Des 2026 malam)

Editor mode custom dipindah keluar dari storyboard ke halaman sendiri
**Mode Video Saya** (`/pra-produksi/mode-video`), masuk grup menu
Pra-Produksi di sidebar mode sederhana bersama Pra-Produksi, Unduh
File, dan Konverter (grup ALAT lama dihapus; route/fitur tidak
berubah). `VideoModeGallery` kini punya dua varian: `manage` (halaman
Mode Video Saya: galeri 21 bawaan + custom dengan Edit/Duplikat/Hapus,
tombol Buat Mode Sendiri, editor komponen lengkap, pratinjau besar
sticky + panduan zona aman tab atas 8% / rel kanan 14% / kartu produk
bawah 35%, aksi Simpan Mode/Duplikat/Hapus) dan `compact` (storyboard:
pilih mode saja, tanpa editor, tautan "Kelola mode di Pra-Produksi").
Duplikat membuat salinan berlabel "… salinan" dengan id baru. Pustaka
localStorage (`lemo-custom-video-modes-v1`) tidak berubah, mode custom
lama tetap ada, dan snapshot `customMotionMode` di proyek tetap
tampil/terpilih di storyboard walau pustakanya berubah.

Bukti: `npm run build` lulus; screenshot mock Tauri (mode sederhana,
satu mode custom tersimpan) membuktikan 22 kartu, sidebar grup
PRA-PRODUKSI, editor terbuka dengan panduan zona aman, dan storyboard
tanpa tombol buat/editor (createBtn 0, editor 0, tautan kelola 1).
