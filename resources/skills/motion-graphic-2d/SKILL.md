---
name: motion-graphic-2d
description: Resep membuat video motion graphic 2D yang digambar pakai kode (HTML/Canvas) dan dirender lokal frame demi frame: explainer 2D, tipografi kinetik, animasi angka/data, logo sting, dan overlay grafis di atas footage. Pakai skill ini saat user minta video motion graphic / explainer bergambar datar / animasi teks, BUKAN video host bicara (itu skill video-afiliasi-lokal). Teknik directing dan animasi diadaptasi dengan kata sendiri dari skill motion-video-director (repo Motion-graphics-skill, Miftahul Islam Efaz) — hanya teknik kerajinannya yang diambil, bukan perangkat/instalasi/API-nya.
---

# Motion Graphic 2D (Digambar Kode, Render Lokal)

Video dirakit dari adegan yang digambar terprogram (HTML/Canvas), di-screenshot frame demi frame secara deterministik, lalu dijahit ffmpeg jadi MP4. Cocok untuk: explainer 2D (pola video "Sejarah Korek Api"), tipografi kinetik, hitung-naik angka/statistik, animasi diagram/grafik, logo sting, end card, dan overlay teks/fitur di atas footage yang sudah ada.

## Alur kerja

1. **Brief singkat**: pesan utama satu kalimat, penonton, platform & rasio (9:16 default), durasi target, gaya warna, CTA. Tanya hanya yang belum jelas.
2. **Naskah narasi** (kalau ada suara): Bahasa Indonesia santai. Timing video mengikuti audio final, bukan sebaliknya — kunci dulu audionya, transkrip pakai faster-whisper (`~/workspace/whisper-venv`) untuk timing kata, baru susun adegan mengikuti timing itu. JANGAN voice-over gTTS (ditolak user, suara robot).
3. **Storyboard per adegan**: waktu, baris narasi, visual, gerakan, transisi, bunyi. Satu adegan = satu ide.
4. **Bangun adegan sebagai fungsi gambar deterministik** `drawFrame(t)`: frame hanya bergantung pada `t` (tanpa jam real-time, tanpa acak tanpa seed), supaya frame pratinjau identik dengan frame final.
5. **Pratinjau dulu, render penuh belakangan**: render rentang yang diubah pada skala kecil & fps rendah, susun semua frame jadi satu lembar kontak (contact sheet) bertanda waktu, periksa: framing & zona aman, tumpang-tindih, keterbacaan teks, lompatan easing, kedip. Perbaiki dan ulangi rentangnya sampai bersih; jangan menilai perubahan hanya dari beberapa foto diam.
6. **Render final**: resolusi penuh, campur suara, loudnorm I=-14 (standar kita), lalu cek QA. Versi vertikal disusun ulang natif per adegan (pindah teks ke zona aman) — jangan sekadar memotong render 16:9.

## Aturan directing

- Struktur: Hook (0–3 detik) → Masalah → Solusi → Bukti → CTA. Tanpa intro logo.
- Alat hook: klaim berani, interupsi pola, pertanyaan, hasil duluan, kejutan visual di frame pertama.
- Satu ide per shot; teks di layar maksimal 6–8 kata; beri waktu baca ≈ 0,3 detik/kata + 0,5 detik.
- Pacing: reel potong tiap 0,5–2 detik; explainer 2–5 detik per ide; variasirama (cepat–cepat–tahan). Potong mengikuti ketukan/kata.
- Editing: potong saat aksi berlangsung, potongan J/L (suara mendahului/menyusul gambar), match cut (bentuk/warna/gerak yang sama), B-roll menutup sambungan.
- CTA: satu aksi yang jelas, ditampilkan DAN diucapkan, di layar minimal 2 detik. Untuk kanal kita CTA tetap "keranjang kiri bawah".

## Level intensitas editing (pilih sebelum membangun)

| Level | Jenis video | Ciri |
|---|---|---|
| 5 – hiper | reel hook, personal brand | teks 3D, glitch, whip, zoom pukul, bunyi di tiap ketukan; jangan ada frame diam > 1,5 detik |
| 4 – tinggi | iklan sosial / UGC | caption kinetik, zoom pukul, stiker, potongan cepat; hindari intro lambat |
| 3 – sedang | edukasi / tutorial | sorotan, panah, penghitung langkah, diagram; efek tidak menutupi isi |
| 2 – kejelasan dulu | explainer produk/SaaS | animasi UI bersih, zoom fokus, easing halus, bunyi tipis; gerak mendukung pesan |
| 1 – kalem | korporat / kesehatan / keuangan | lower third, fade, push-in pelan, banyak ruang kosong; tanpa glitch/neon/kedip keras |

Aturan: makin besar kebutuhan percaya & kejelasan, makin sedikit gerak dekoratif. Setiap efek harus melayani perhatian, penekanan, atau transisi.

## Prinsip gerak (wajib)

- Tidak ada gerak linear: semua gerakan pakai easing (masuk melambat, keluar mempercepat), elemen masuk menggerakkan 2–3 properti sekaligus (posisi + skala + opasitas), bukan fade tunggal.
- Antisipasi: tarikan kecil mundur sebelum gerakan utama.
- Susulan & tumpang: elemen tidak berhenti bersamaan — kedatangan dibuat bertingkat (stagger 3–6 frame antar elemen).
- Overshoot ringan pada elemen memantul; keluar lebih cepat daripada masuk.
- Staging: mata dipandu ke titik fokus; elemen sekunder diredupkan/diburamkan.
- Setiap gambar diam yang ditampilkan diberi gerak kamera halus (zoom/pan sangat pelan) supaya tidak terasa mati.

## Katalog elemen (digambar kode)

- Teks: caption kinetik (kata meletup, sorot karaoke), teks ketik, reveal topeng, teks acak-terurai, pasangan font script + bold.
- UI: kotak seleksi + gagang ala aplikasi desain, kursor mengklik, sakelar, gelembung chat, kartu notifikasi, tombol ikuti, bilah progres, penghitung angka, grafik yang tergambar sendiri.
- Tekstur/rasa: halftone, hitam-putih + satu warna sorot, kertas sobek, tinta/kuas, grain, garis pindai, kebocoran cahaya, glow neon, duotone.
- Objek: stiker mengelupas, polaroid, selotip, panah gambar tangan, hujan partikel/konfeti, ikon animasi ringan.
- Warna & tata letak: aturan 60-30-10 (dominan–pendukung–aksen), kontras teks terjaga, hormati zona aman platform 9:16 (jangan taruh teks penting di area tombol/keterangan aplikasi).

## Suara

- Efek bunyi disinkronkan ke frame (whoosh saat elemen melintas, impact saat elemen mendarat, riser sebelum reveal); suara diturunkan (ducking) di bawah narasi.
- Campuran akhir dinormalkan loudnorm I=-14, true peak ≤ -1,5 dB.
- Musik latar hanya yang bebas pakai; catat sumbernya di folder proyek.

## Berkas proyek

- Semua file kerja di `~/workspace/motion-graphic/<nama-proyek>/`: naskah, storyboard, kode adegan, aset, pratinjau, render final bernama versi (`_v1`, `_v2` — jangan menimpa render yang sudah disetujui).
- Catat progres singkat di `PROGRESS.md` proyek (fase, versi terakhir, langkah berikutnya, keputusan user) supaya sesi berikutnya bisa melanjutkan tanpa mengulang.

## QA sebelum kirim

- [ ] Hook terasa di 3 detik pertama, tanpa intro kosong
- [ ] Teks terbaca (ukuran, kontras, waktu baca cukup) dan di zona aman
- [ ] Tidak ada elemen bertabrakan/terpotong di lembar kontak seluruh video
- [ ] Gerakan halus tanpa easing linear dan tanpa frame diam mati
- [ ] Bunyi sinkron frame, narasi jelas di atas musik, loudnorm -14
- [ ] CTA tampil + terucap ≥ 2 detik; klaim sesuai aturan klaim aman bila menyebut produk
