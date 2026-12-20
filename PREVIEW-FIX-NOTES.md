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

## Batch foto diam + transisi + ukuran foto (screenshot ZEEGY lanjutan)
- Teks pendukung kecil (narasi) di bawah judul kinetik dihilangkan dari
  preview; renderer memang tidak pernah menggambar narasi. Data narasi
  tetap ada di storyboard untuk VO/naskah.
- Foto produk diam: generator lokal + prompt Gemini selalu `static`,
  dropdown storyboard jadi "Diam — transisi saat ganti gambar", preview
  tidak lagi menganimasikan zoom/pan, renderer klasik mengabaikan
  cameraMovement lama (zoom/pan proyek lama tidak bergerak lagi), mode
  motion bawaan tanpa enter/bob (mode custom tetap menghormati
  enter/bob hasil edit user; default custom baru bob 0).
- Transisi antar gambar: preview Next/Previous/picker memainkan layer
  foto lama keluar + foto baru masuk sesuai transisi scene tujuan
  (fade/dissolve/slide/wipe/zoom/whip/glitch/spin/flash/iris/blur/drop;
  cut = potong langsung), 0,65 detik, hormati prefers-reduced-motion.
  Renderer klasik sudah memakai transisi scene; renderer motion
  sekarang juga mengikuti transisi scene (sebelumnya transisi bawaan
  mode), mode hanya jadi fallback bila nilai scene tidak dikenal.
- Slider Ukuran foto di Preview: 55–110%, default 75% dari kotak lama,
  tersimpan `photoScale` di workflow (Rust: 0 = belum diatur -> 75,
  validasi 55–110), diteruskan ke render.json, dihormati renderer
  klasik (kotak contain) + motion (stage produk, dikali productSize
  custom). Nonaktif saat foto mode crop (cover). Foto contain tampil
  sebagai kartu sudut membulat + bayangan lembut di preview + klasik.
- Teks kinetik tidak menabrak foto: terukur di preview dummy persegi
  foto 11,2–40,3% tinggi, teks 48,2–62,6%, celah 7,9%, di atas garis
  65% dan kiri rel kanan. Hook klasik font 0,082 + pusat 51,5%; hook
  motion teks kinetik dipindah ke bawah foto (mulai 48,5%, font 0,078,
  3 baris selesai ~63,4%). Badge nama produk klasik hanya tampil di
  mode cover (contain: tidak menutup header foto listing).

### Tes batch ini
- `npm run build` lulus; oxlint file berubah 0 error (2 warning lama
  exhaustive-deps/set-state di halaman yang sama).
- Screenshot mock Tauri proyek dummy ZEEGY (foto persegi, narasi ada,
  cameraMovement lama zoom/pan): teks kecil hilang, slider 75%,
  foto kartu membulat lebih kecil, celah foto-teks 7,9%:
  ~/workspace/lemo-ui-screenshots/22-foto-diam-transisi.png (dilihat).
- Transisi preview terbukti: klik Next scene -> layer entering
  `transition-slide` animation `affiliate-photo-in-slide` + layer
  leaving `affiliate-photo-out-slide` (computed style + screenshot
  tengah transisi). Slider 75->55 mengecilkan foto 51,7%->37,9% lebar
  frame (terukur DOM).
- Frame renderer nyata Chromium 540x960 (render.json dummy
  photoScale 75): klasik hook/feature foto kartu diam + teks di bawah
  celah jelas, frame tengah transisi slide; motion pastel-pop hook
  teks di bawah foto, transisi slide mengikuti scene (bukan zoom
  bawaan mode), feature bersih. Semua dilihat sendiri.

### Batasan batch ini
- Compile Tauri/Rust penuh + render MP4 menunggu CI/Windows user
  (perubahan Rust hanya field photo_scale + validasi + clamp).
- Mode custom lama dengan bob/enter tersimpan tetap bergerak sesuai
  editan user; judul bebas custom tetap bisa menabrak foto/zona aman.
- Slider ukuran tidak berlaku di mode crop (cover penuhi layar).
- Transisi preview menganimasikan layer foto+latar blur; teks kinetik
  restart per scene seperti sebelumnya.

### File push parent (batch ini)
Berubah: src/pages/AffiliateWorkflowPage.tsx, src/App.css,
src/types/affiliate.ts, src/lib/affiliateGenerator.ts,
src/lib/geminiDirector.ts, src/lib/customVideoModes.ts,
src-tauri/src/lib.rs, src-tauri/src/render-demo.html,
PREVIEW-FIX-NOTES.md, CHANGELOG.md.

## Batch final foto 100% (disetujui user dari visualisasi 24)
- Default ukuran foto 100%: `emptyAffiliateWorkflow` 100, preview
  `photoScale` 0/belum diatur -> 100, Rust 0 -> 100, renderer
  `photoScaleK` 0/belum diatur -> 100. Slider tetap 55–110%; nilai
  tersimpan proyek (mis. 75) tidak ditimpa.
- Nomor scene "02 / 05" dihapus dari preview; renderer tidak pernah
  menggambar nomor scene. Nomor di daftar editor storyboard tetap ada.
- Teks kinetik rata tengah area aman kiri 6% / kanan 16% (pusat 45%):
  preview `text-align:center`; renderer klasik hook/feature/standard/
  endcard dan motion hook/tengah/endcard berpusat 45%, lebar teks
  maks 78% (6–84%). Mode custom dengan perataan/posisi bebas hasil
  edit user tetap dihormati.
- Tes: `npm run build` lulus. Screenshot CSS preview asli + foto dummy
  persegi: ~/workspace/lemo-ui-screenshots/25-foto100-final.png
  (dilihat sendiri); terukur DOM foto bawah 50,0% tinggi, teks
  54,9–62,7% (di atas garis 65%), textAlign center, tanpa nomor scene.
- File push parent (batch ini): src/pages/AffiliateWorkflowPage.tsx,
  src/App.css, src/types/affiliate.ts, src-tauri/src/lib.rs,
  src-tauri/src/render-demo.html, PREVIEW-FIX-NOTES.md, CHANGELOG.md.

## Batch varian C foto lebih atas + lebih lebar (pilihan user)
- Kartu foto: atas 8,5%, lebar 78% frame pada slider 100% (persegi
  berakhir 52,4%), pusat area aman 45%. Preview CSS max-width 78% /
  max-height 43,9% x skala slider; renderer klasik box 0,78/0,439
  top-anchor 0,085; motion stage 0,78/0,439, cy dari atas 8,5%
  (mode bawaan), default productY mode custom baru 30 (lama tetap).
- Teks panjang auto-perkecil: preview font bertingkat menurut panjang
  teks; renderer klasik layoutSceneText memuat blok di pita
  53,5–63,5% (feature 8,2% tinggi), motion drawKineticText
  maxBottom 64,2% (judul bebas custom dikecualikan).
- Tes: npm run build lulus; screenshot CSS preview asli dua frame
  (teks normal + panjang) ~/workspace/lemo-ui-screenshots/31-foto-c-final.png
  dilihat sendiri; terukur DOM (termasuk border frame) foto bawah
  52,3%, teks 53,3/53,4–62,7% di atas garis 65%.
- File push parent: src/App.css, src/pages/AffiliateWorkflowPage.tsx,
  src/lib/customVideoModes.ts, src-tauri/src/lib.rs,
  src-tauri/src/render-demo.html, PREVIEW-FIX-NOTES.md, CHANGELOG.md.
