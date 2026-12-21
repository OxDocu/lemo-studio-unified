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
