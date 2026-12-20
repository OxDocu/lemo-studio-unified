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
- Preview default: foto contain utuh di tengah-atas (area 10–50% tinggi,
  di bawah zona tab atas 8%) di atas latar blur dari foto itu sendiri;
  teks kinetik di bawahnya, selesai di atas garis 65%.
- Renderer klasik: contain di atas latar blur+gelap (kamera zoom/pan
  diperkecil supaya tidak crop lagi); cover tetap tersedia per scene.
  Motion: produk default lebih atas (productY 32, stage 28–30%;
  endcard productY 24, stage 26%).
- Teks preview kinetik: kata masuk bergantian (pop/geser/miring, delay
  per kata, kata terakhir aksen kuning), loop, restart saat ganti scene
  (key scene id), gaya per style (hook pop, feature/standard slide,
  endcard pulse), hormati prefers-reduced-motion.
- Preset animasi teks baru **Kinetik** (ke-15): ASS kata bergantian pop
  + kata baru aksen kuning; masuk galeri Caption + daftar Animasi Produk.
- Safe zone dari screenshot Shopee Video nyata user: kartu produk
  "Beli Sekarang" menutup ~30–38% terbawah, rel tombol kanan
  (profil/love/komentar/bagikan) sisi kanan bawah-tengah, promo/misi
  kanan atas, tab di atas. Zona default sekarang: bawah 35% (teks
  kinetik/CTA/progress/panah/confetti preview + renderer klasik/motion
  selesai di atas garis 65%), rel kanan 14% lebar dari 45% tinggi ke
  bawah (teks dibatasi berakhir di 84–86% lebar, pusat teks 43%), tab
  atas 8% (badge/judul/foto mulai di bawahnya). Panduan tiga zona samar
  berlabel persen di preview, toggle "Tampilkan panduan zona aman
  (bawah 35%, rel kanan, tab atas)" (default tampil). Penempatan teks
  bebas mode custom boleh masuk zona; panduan hanya memperingatkan
  (batas paksa 68% di scene tengah motion dicabut).
- Default mode custom disesuaikan zona baru: productY 32 (rentang
  20–78), badgeX/Y 43/10, titleX 43, ctaY 60 — konsisten frontend,
  Rust, dan renderer. Mode custom lama tersimpan tidak diubah.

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
- Screenshot panduan zona baru (mock Tauri, proyek dummy ZEEGY): tiga
  zona berlabel terlihat, foto utuh 10–50%, teks selesai ~63%:
  ~/workspace/lemo-ui-screenshots/20-safe-zone-shopee.png
- Frame renderer nyata (Chromium, render.json dummy): motion tengah/
  endcard + klasik feature/endcard, semua teks/CTA/progress di atas
  garis 65%, bawah bersih.

## Batasan jujur
- Compile Tauri penuh + render MP4 nyata menunggu CI/Windows user;
  renderer dibuktikan dari kode + preview, belum frame render baru.
- Posisi bebas mode custom (judul/badge/CTA/produk) tetap pilihan user
  dan bisa masuk zona aman; panduan preview yang memperingatkan.
- Promo/misi kanan atas Shopee tidak dibuatkan zona sendiri; rel kanan
  + tab atas menutup area hindari utamanya.
- Narasi kecil di preview masih tampil; di render tidak ada narasi visual.

## File push parent
Baru: PREVIEW-FIX-NOTES.md.
Berubah: src/pages/AffiliateWorkflowPage.tsx, src/App.css,
src/types/affiliate.ts, src-tauri/src/lib.rs, src-tauri/src/render-demo.html,
crates/caption-core/src/text_animation.rs,
crates/caption-core/tests/text_animation_tests.rs,
src/components/TextAnimationGallery.tsx, src/components/textAnimation.css,
src/lib/productAnimation.ts, src/lib/customVideoModes.ts,
src/components/VideoModeGallery.tsx, src/components/videoModeGallery.css,
CHANGELOG.md.
