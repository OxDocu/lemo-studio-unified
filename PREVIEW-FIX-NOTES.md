# Preview Storyboard Fix — foto utuh, teks kinetik, safe zone

Belum commit/push. Parent yang push.

## Penyebab (screenshot ZEEGY user)
- Preview memakai `object-fit: cover` untuk semua foto: foto listing
  persegi 1024×1024 di frame 9:16 ter-crop kiri-kanan, produk tumpah.
- Renderer klasik `drawPhoto` juga cover-crop. Mode motion sudah contain.
- Teks preview statis: tidak ada animasi teks sama sekali di preview.
- Teks renderer (feature/standard/motion tengah) duduk di 80–90% tinggi,
  masuk zona keranjang produk TikTok di bawah.

## Perbaikan
- Scene punya `imageFit` ('contain' default | 'cover'), tersimpan di
  workflow (Rust `#[serde(default)]`, nilai divalidasi sebelum renderer),
  toggle di Preview: "Tampilkan utuh (latar blur)" / "Penuhi layar (crop)".
- Preview default: foto contain utuh di tengah-atas (area 4–62% tinggi)
  di atas latar blur dari foto itu sendiri; area bawah untuk teks.
- Renderer klasik: contain di atas latar blur+gelap (kamera zoom/pan
  diperkecil supaya tidak crop lagi); cover tetap tersedia per scene.
  Motion: produk default lebih atas (productY 36, stage 42%).
- Teks preview kinetik: kata masuk bergantian (pop/geser/miring, delay
  per kata, kata terakhir aksen kuning), loop, restart saat ganti scene
  (key scene id), gaya per style (hook pop, feature/standard slide,
  endcard pulse), hormati prefers-reduced-motion.
- Preset animasi teks baru **Kinetik** (ke-15): ASS kata bergantian pop
  + kata baru aksen kuning; masuk galeri Caption + daftar Animasi Produk.
- Safe zone bawah 25%: teks kinetik/CTA/progress/panah/confetti renderer
  dan preview semua di atas garis 75%; panduan zona aman samar di preview
  dengan toggle "Tampilkan panduan zona aman bawah" (default tampil).

## Tes
- `npm run build` lulus; caption-core semua tes lulus (termasuk tes
  kinetik baru + daftar 15 preset).
- Screenshot preview mock Tauri + foto dummy persegi 1024×1024:
  foto utuh tidak tumpah, teks kinetik tampil di atas zona aman,
  panduan zona terlihat; dua waktu berbeda membuktikan animasi jalan
  (opacity teks berubah). Computed style: animationName
  affiliate-text-pop, objectFit contain.
  - ~/workspace/lemo-ui-screenshots/19-preview-fix.png
  - ~/workspace/lemo-ui-screenshots/19-preview-fix-t2.png

## Batasan jujur
- Compile Tauri penuh + render MP4 nyata menunggu CI/Windows user;
  renderer dibuktikan dari kode + preview, belum frame render baru.
- Mode custom dengan posisi judul bebas dibatasi maks 68% di scene tengah
  motion supaya tidak masuk safe zone; pilihan user lain (badge/CTA Y)
  tetap bisa diatur sendiri.
- Narasi kecil di preview masih tampil; di render tidak ada narasi visual.

## File push parent
Baru: PREVIEW-FIX-NOTES.md.
Berubah: src/pages/AffiliateWorkflowPage.tsx, src/App.css,
src/types/affiliate.ts, src-tauri/src/lib.rs, src-tauri/src/render-demo.html,
crates/caption-core/src/text_animation.rs,
crates/caption-core/tests/text_animation_tests.rs,
src/components/TextAnimationGallery.tsx, src/components/textAnimation.css,
src/lib/productAnimation.ts, CHANGELOG.md.
