# Segmen Afiliasi Tahap 1

Visualisasi 54/55 disetujui user: kunci setting Shopee Video dulu, baru
kembangkan Sosmed/Instagram bertahap.

## Yang diterapkan

- Pilihan awal proyek di tahap Product: **Shopee Video**, **Sosial Media**,
  atau **Keduanya**. Tersimpan di workflow (`segmentSelection`,
  `socialPlatform`); proyek lama tanpa field ini dianggap Shopee.
- **Profil Shopee Video terkunci** sebagai konstanta frontend + Rust +
  renderer: 1080×1920 9:16, zona bawah 35%, rel kanan 14%, tab atas 8%,
  teks/CTA/progress selesai di atas garis 65%, foto varian C (mulai 8,5%
  dari atas, lebar 78% frame, slider foto dipaksa 100% saat render Shopee),
  CTA endcard selalu "Cek keranjang kiri bawah!". Mode custom tidak bisa
  menggesernya: posisi bebas judul dimatikan, badge/CTA/arrow/progress
  mengikuti profil, ukuran/posisi/bob foto dikunci.
- **Sosmed tahap 1, semuanya 9:16 1080×1920:**
  - TikTok: zona bawah 22%, teks di atas 78%, CTA "Klik keranjang kuning!".
  - Instagram Reels: zona bawah 20%, atas 12%, teks di atas 80%,
    foto mulai 12,5%, CTA "Klik link di bio!".
  - YouTube Shorts: zona bawah 18%, teks di atas 82%,
    CTA "Cek link di deskripsi!".
  - Facebook Reels (visualisasi 59, revisi 60 disetujui user): zona
    bawah diperluas 32% untuk caption + nama halaman, rel kanan reaksi
    14%, teks/CTA selesai di atas garis 68%, CTA "Klik link-nya ya!"
    (link/kirim pesan). Grid platform jadi 4 kolom.
- Pilihan **Keduanya** me-render dua job berurutan dari proyek yang sama
  (Shopee dulu, lalu platform Sosmed terpilih), hasil menyimpan daftar
  `variants` berisi path tiap versi; pratinjau hasil menampilkan versi
  terakhir + daftar path keduanya. Folder render dibedakan suffix profil.
- Pratinjau storyboard punya tab profil bila Keduanya; panduan zona aman,
  posisi foto, dan slider mengikuti profil yang sedang dilihat. Slider
  foto nonaktif saat melihat profil Shopee terkunci.
- Prompt Gemini (brief/script/storyboard) sadar segmen: CTA Shopee tidak
  bocor ke Reels/Shorts dan sebaliknya; mode Keduanya memakai narasi
  penutup netral karena teks CTA endcard diganti otomatis per versi.
  Sinkron kata endcard dibuang saat CTA diganti profil (timing kata lama
  tidak cocok dengan wording baru); scene lain tetap sinkron.
- Dimensi **Instagram Feed 4:5, Feed 1:1, YouTube 16:9** tampil sebagai
  kartu nonaktif berlabel "tahap berikutnya, belum aktif" — belum bisa
  dipilih/dirender.

## Custom profil Shopee

- Visualisasi 57 disetujui user. **Bawaan Shopee tetap konstanta
  terkunci** dan tidak pernah ditimpa editor.
- Tombol **Custom profil** membuka editor **Profil Shopee saya**:
  safe zone bawah 20-45%, rel kanan 0-25%, tab atas 0-18%, foto
  posisi X 30-60%, mulai atas 4-25%, lebar 50-95%, garis akhir teks
  45-80%, posisi blok teks 35-75%, teks CTA maks 80 karakter.
- Pratinjau 9:16 mengikuti draft (tab/rel/zona keranjang/garis teks,
  foto, blok teks, CTA). Peringatan tampil bila garis teks melewati
  zona keranjang atau blok teks terlalu dekat garis akhir.
- **Kembalikan ke bawaan** mengisi draft dari profil terkunci,
  **Batal** membuang draft, **Simpan sebagai profil saya** menyimpan
  persisten di localStorage perangkat dan snapshot workflow proyek,
  lalu memilihnya untuk proyek itu. Tombol Pakai bawaan/Pakai profil
  saya berpindah tanpa menghapus custom.
- Render Shopee dan versi Shopee pada Keduanya mengikuti profil
  tersimpan bila dipilih (termasuk CTA endcard, foto, blok teks,
  progress, panah). Validasi rentang ada di frontend, Rust
  (`validate_workflow` menolak di luar rentang; profil render
  di-clamp defensif), dan renderer HTML meng-clamp ulang. Profil
  custom tanpa snapshot valid jatuh ke bawaan terkunci.

## Bukti tes

- `tests/affiliateSegments.test.mjs` 5/5: profil Shopee terkunci persis,
  proyek lama default Shopee, tiga profil Sosmed 9:16, Keduanya berurutan
  Shopee→Sosmed, dimensi masa depan eksplisit.
- `npm run test:animation` 42/42, `npm run build` lulus, oxlint file
  berubah 0 error (2 warning lama di AffiliateWorkflowPage).
- Harness Chromium + FFmpeg memakai `render-demo.html` asli: profil Shopee
  dan Instagram Reels masing-masing 54 frame → MP4 H.264 1080×1920 24fps
  4,5 detik + AAC. Frame dilihat sendiri: CTA/progress Shopee berhenti di
  garis 65% dengan panah keranjang; CTA Reels "Klik link di bio!" di 74%
  dan progress di 80%, tanpa panah.
- Custom Shopee: unit frontend total segmen 7/7 (profil custom
  terpisah, bawaan tetap terkunci, clamp rentang, peringatan zona
  keranjang); harness Chromium + FFmpeg memakai `render-demo.html`
  asli dengan profil custom bawah 30/rel 10/tab 6/foto X48/atas
  12/lebar 68/garis teks 70/blok 62/CTA custom -> MP4 H.264
  1080x1920 24fps 4,5 detik + AAC, frame hook/CTA dilihat sendiri.
- Screenshot UI final custom `58-custom-shopee-final.png` dari build
  asli (mock Tauri): editor terbuka, draft custom tampil di slider +
  pratinjau, tanpa overflow horizontal.
- Facebook Reels: unit frontend segmen tetap 7/7 (profil FB
  bawah 32/rel 14/garis 68/CTA, Keduanya Shopee->Facebook Reels,
  instruksi prompt link/kirim pesan tanpa keranjang); harness Chromium
  + FFmpeg memakai `render-demo.html` asli profil Facebook Reels,
  72 frame -> MP4 H.264 1080x1920 24fps 3,0 detik + AAC (ffprobe),
  frame hook/endcard dilihat sendiri: teks, CTA "Klik link-nya ya!",
  dan progress selesai di atas garis 68%, zona bawah 32% kosong.
  Screenshot UI final `61-facebook-final.png` dari build asli (mock
  Tauri): Keduanya + Facebook Reels terpilih, 4 platform sebaris,
  tanpa overflow horizontal.
- Screenshot UI final `56-segmen-final.png` dari build asli (mock Tauri):
  3 kartu segmen, 3 platform Sosmed, 3 dimensi berikutnya nonaktif,
  label terkunci tampil, tanpa overflow horizontal.
- Tes Rust ditambah (`affiliate_segment_profiles_lock_shopee_and_resolve_social`
  + assert profil/CTA/photoScale terkunci di tes prepare render), tetapi
  **belum bisa dijalankan di VM ini**: `cargo test` berhenti di
  `gdk-sys` karena `gdk-3.0` tidak terpasang. Compile Rust menunggu
  CI/Windows user.

## Batasan jujur

- Angka zona aman Sosmed adalah usulan awal dari pola UI platform
  (visualisasi 55), bukan pengukuran resmi; sesuaikan bila screenshot
  platform asli menunjukkan beda.
- Render dua versi berjalan berurutan, jadi waktu render Keduanya kira-kira
  dua kali render tunggal. Bila versi kedua gagal, error menyebut
  platformnya; versi pertama yang sudah jadi tetap tersimpan di foldernya.
- Narasi/voice-over sama untuk dua versi; hanya teks CTA endcard dan
  komposisi/zona aman yang berbeda per versi.
- 4:5/1:1/16:9 belum diterapkan (tahap berikutnya, perlu profil layout
  per rasio, terutama komposisi menyamping 16:9).
