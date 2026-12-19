---
name: lemo-opuscar-film
description: Membuat film pendek yang digambar seluruhnya pakai kode (HTML/JS dirender frame demi frame jadi MP4) dalam salah satu dari 99 gaya visual pustaka Lemo-Opuscar (lemomo-ai/lemo-opuscar): promo produk, explainer, teardown produk, hitung mundur, papan briefing, gaya lukis/komik/cetak, dll. Pakai skill ini saat user minta video/film/animasi bergaya tertentu yang dibuat dari kode — bukan untuk video host bicara (itu video-afiliasi-lokal) dan bukan motion graphic 2D bebas tanpa gaya pustaka (itu motion-graphic-2d). Metode directing dan produksi diringkas dengan kata sendiri dari DIRECTOR.md, TECHNIQUE.md, dan AGENTS.md pustaka tersebut.
---

# Film Kode Gaya Lemo-Opuscar

Satu gaya visual dipilih dari pustaka, lalu film dibangun sebagai halaman HTML/JS di mana **gambar adalah fungsi dari waktu**: satu timeline menggerakkan gambar, suara, dan subtitle sekaligus, dirender deterministik frame demi frame (Playwright) lalu dijahit ffmpeg. Tanpa model video, tanpa footage — semua digambar kode.

## Pustaka

- Clone lokal: `~/workspace/lemo-opuscar` (upstream: https://github.com/lemomo-ai/lemo-opuscar). Update: `git -C ~/workspace/lemo-opuscar pull`.
- Indeks gaya: `styles/README.md` (15 kategori, 99 gaya). Tiap gaya = folder `styles/<slug>/` berisi `STYLE.md` (grammar visual lengkap: esensi, material, logika warna, tipografi, kualitas gerak, grammar kamera), `style.json`, `DEMO.md`, poster, dan demo.
- Panduan induk: `DIRECTOR.md` (cara menyutradarai), `TECHNIQUE.md` (cara membangun), `AGENTS.md` (alur kerja resmi), toolkit bersama di `core/` (render, tts, post, lib.js).
- Lisensi: dokumen pustaka (termasuk semua STYLE.md) berlisensi **CC BY-NC 4.0** — atribusi ke Lemomo/LemoLab (SecondFirst Pty Ltd), non-komersial untuk dokumennya. Jangan menyalin STYLE.md mentah-mentah ke repo lain; skill ini merujuk clone lokal. Film hasil produksi sendiri bebas dipakai sesuai kebutuhan user.

## Alur kerja

1. **Brief — maksimal satu ronde pertanyaan.** Gaya (atau bantu pilih dari indeks), topik, durasi, bahasa, suara atau tanpa suara, bahan milik user (foto produk, logo, rekaman suara). Default: 30–60 dtk (untuk promo affiliate persingkat 15–30 dtk), vertikal 1080×1920 untuk Shopee/TikTok, 24 fps kecuali STYLE.md menentukan lain, subtitle dibakar + diekspor `.srt`, loudness −14 LUFS.
2. **Benchmark dulu.** Pilih 1–2 karya acuan (film, title sequence, iklan) yang menaikkan standar gaya + topik ini. Catat apa yang dipelajari (komposisi, ritme, grammar kamera, logika warna) dan apa yang TIDAK diambil (karakter, desain, logo, font, melodi spesifik).
3. **Treatment sebelum menggambar.** Tulis `TREATMENT.md` di folder proyek: tiga struktur kandidat (mis. perjalanan tunggal, before/after, hitung mundur, daftar yang berbalik), pilih satu + alasannya; logline satu kalimat; arc setup → putaran → akhir; gambar pembuka dan penutup. Aturan cerita: satu subjek, satu tujuan, satu putaran; hook dalam 3 detik pertama; akhir menggemakan awal; satu "native move" (gerakan yang hanya bisa dilakukan medium kode ini, sesuai STYLE.md) ditaruh di puncak emosi. Baca `DEMO.md` gaya hanya SETELAH treatment ditulis — demo untuk teknik, bukan untuk ditiru isinya.
4. **Baca STYLE.md utuh** untuk gaya terpilih dan patuhi grammar-nya: esensi (dan "bukan apa"), material & rendering, logika warna (termasuk palet contoh), tipografi (font OFL yang disebut), kualitas gerak (easing, fps karakter vs kamera), grammar kamera. Bahasa di layar = bahasa film user, bukan bahasa demo.
5. **Bangun filmnya** sebagai proyek halaman memakai `core/lib.js` dan pola dari `TECHNIQUE.md`: gambar = fungsi waktu `t`, satu timeline untuk semua elemen. Pakai font dan aset dari `core/` bila gaya membutuhkannya.
6. **Cek still dulu, baru render.** Ambil still di beberapa timestamp (`core/render/still.mjs`) dan periksa komposisi/keterbacaan sebelum render penuh (`core/render/video.mjs`, `--size 1080x1920` untuk vertikal, `--fps` sesuai gaya), lalu mux audio dengan `core/render/mux.sh`.
7. **Suara.** Musik dan SFX mengikuti bagian score di treatment; mixing ke −14 LUFS. Narasi: Kokoro offline atau edge-tts online (perlu koneksi) dari `core/tts/`. KHUSUS jalur affiliate Bos Alto: voice-over robot tetap dilarang untuk video karakter (itu ranah video-afiliasi-lokal); untuk film kode ini utamakan tanpa narasi (teks yang bercerita) atau rekaman suara user sendiri yang ditranskrip faster-whisper untuk timing kata (offline: `HF_HUB_OFFLINE=1`, `local_files_only=True`).
8. **Review loop.** Tonton hasil render, nilai urut: suara, ritme, kamera, directing, baru kerapian frame. Perbaiki di kode, render ulang bagian yang berubah.
9. **Serah terima.** Di folder proyek: MP4 final, `.srt`, satu poster/still, `TREATMENT.md`. Laporkan durasi, gaya yang dipakai, dan lokasi file; lampirkan MP4-nya ke chat.

## Folder proyek

`~/workspace/opuscar-films/<slug>-<topik-singkat>/` — semua artefak proyek tinggal di sana.

## Gaya yang paling relevan untuk kebutuhan Bos Alto

- `teardown` — produk dibongkar meledak per komponen; kuat untuk demo fitur produk.
- `glass-product` — produk kaca/transparan bergaya iklan.
- `assembly-line-diagram` & `blueprint` — diagram proses/skema teknis, cocok explainer cara kerja.
- `briefing-board` & `caption-news` — papan info dan paket berita; cocok pengumuman/promo.
- `countdown` — hitung mundur untuk launching/flash sale.
- `art-deco` — peluncuran bernuansa mewah (emas di atas hitam).
- Sisanya (lukis, komik, cetak, 3D miniatur, data & peta, dll.) ada di indeks `styles/README.md` — tawarkan ke user bila topiknya cocok.

## Yang bisa dipinjam ke Lemo Studio

Grammar STYLE.md (esensi → material → warna → tipografi → kualitas gerak → grammar kamera) adalah format spesifikasi yang bagus untuk mode motion graphic Lemo Studio; sistem kartu judul/subtitle yang membuka dari tengah, garis draw-on, easing mekanis dengan settle, dan match-cut bentuk adalah teknik konkret yang bisa diimplementasikan di renderer Lemo (render-demo.html).
