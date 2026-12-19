---
name: thumbnail-cover
description: Resep merancang thumbnail YouTube dan cover TikTok/Shopee Video yang mengundang klik secara jujur: wajah 30–50%, teks hook 3–5 kata, dua warna dominan, satu elemen fokus, uji menyipit & uji ukuran kecil, brief sebelum generate, varian A/B. Pakai saat user minta thumbnail/cover untuk video yang akan diposting. Diadaptasi dengan kata sendiri dari youtube-thumbnail (jrpbone/Socmed-skill), youtube-thumbnail-design (DUT-MAKER, MIT), dan riset kemasan thumbnail (xbora/pbj).
---

# Thumbnail & Cover Video

Tugas thumbnail: cukup jelas dipahami sekilas di feed, cukup menarik untuk menghentikan scroll, dan cukup jujur supaya penonton tidak pergi setelah klik. Thumbnail dan judul adalah satu kemasan — keduanya saling menambah, bukan saling mengulang.

## Dua permukaan kita

- **Cover TikTok / Shopee Video / Reels**: vertikal 9:16. Frame 1 video adalah calon cover (lihat uji senyap di skill hook-naskah-video); cover khusus dibuat bila frame 1 kurang menjual.
- **Thumbnail YouTube**: 16:9, minimal 1280×720. Akan tampil kecil: sidebar ±168×94, feed mobile ±246×138 — harus terbaca di ukuran itu.

## Aturan inti

- **Wajah mengisi 30–50% frame**, ekspresi jelas dan tajam. Arah tatap disengaja: ke kamera, atau ke arah teks/produk.
- **Teks 3–5 kata maksimum** (6 hanya bila terpaksa), huruf besar dan tebal. Teks adalah frasa hook, bukan kalimat, dan bukan pengulangan judul.
- **Dua warna dominan**: warna utama kanal/brand + satu aksen kontras tinggi (kuning, merah, cyan bekerja baik). Kontras tinggi antara wajah, teks, dan latar — uji dengan menyipitkan mata: yang penting harus tetap terlihat.
- **Satu elemen fokus** selain wajah: produk, angka besar, panah, atau properti. Satu ide jelas per thumbnail; keramaian membunuh keterbacaan.
- **Tanpa teks kecil, tanpa logo di kanan bawah** (di sana duduk ikon durasi/UI platform).
- **Uji ukuran kecil sebelum selesai**: kecilkan hasil ke lebar ±320px (dan ±168px untuk YouTube) — teks dan fokus masih terbaca? Tidak → perbesar teks/wajah, kurangi elemen.
- **Jujur**: dilarang thumbnail menyesatkan (kebijakan platform, dan selaras aturan klaim aman kita — before/after skincare harus keadaan sebenarnya, bukan hasil rekayasa cahaya/sudut yang menipu).

## Menu gaya

| Gaya | Ciri | Cocok untuk |
|---|---|---|
| Facecam | Wajah besar bereaksi + teks hook | Review, opini, reaksi |
| Produk hero | Produk besar tajam, wajah kecil/ tanpa wajah | Demo, unboxing, rekomendasi barang |
| Before–after | Dua keadaan berdampingan, garis pemisah jelas | Transformasi yang jujur & terdokumentasi |
| Teks tebal | Teks raksasa dominan, visual minimal | Klaim/pertanyaan kuat, myth-bust |
| Misteri | Objek disembunyikan/diburamkan sebagian + tanda tanya visual | Penasaran, tebak-tebakan (termasuk hook "AI atau bukan") |
| Angka/list | Angka besar + wajah/produk | Peringkat, "3 kesalahan…", perbandingan harga |

## Alur kerja

1. **Gali hook terkuat video**: benda aneh, klaim berisiko (yang jujur), konflik langsung, angka mengejutkan, atau baris lucu. Pilih SATU janji penonton dan SATU emosi (penasaran, tak percaya, tegang, senang).
2. **Tulis brief dulu** (ditunjukkan ke user bila ia mau menilai dulu):
   ```
   BRIEF THUMBNAIL: [judul video]
   Komposisi: [posisi wajah, % frame, arah tatap]
   Teks: "[frasa hook, 3–5 kata]"
   Letak teks: [kiri/kanan/atas, membungkus wajah?]
   Palet: [utama], [aksen], [latar]
   Elemen pendukung: [produk / angka / panah / properti]
   Emosi: [nada]
   ```
3. **Generate** dengan foto referensi karakter (Kak Rara / Bang Dika dari folder video-affiliate) + foto produk asli bila produknya fokus. Teks dirender sekalian oleh generator gambar, atau ditempel saat komposit — periksa ejaan teks hasil generate huruf per huruf.
4. **Varian A/B**: buat 2–3 varian yang berbeda makna (bukan sekadar beda warna) — beda emosi/beda elemen fokus/beda frasa hook. YouTube punya alat uji A/B bawaan (pemenang dipilih dari porsi waktu tonton, bukan CTR semata); di TikTok/Shopee, bandingkan performa cover antar video sejenis.
5. **Uji ukuran kecil + uji menyipit** pada varian terpilih sebelum diserahkan.

## Kesalahan umum

- Mengulang seluruh judul di dalam gambar.
- Lebih dari satu ide/fokus; teks berupa kalimat penuh.
- Wajah kecil dan ekspresi datar; kontras rendah sehingga tenggelam di feed.
- Before/after yang tidak jujur (cahaya/sudut ditukar) — selain melanggar kepercayaan, berisiko kena kebijakan platform.
