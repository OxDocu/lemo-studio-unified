---
name: flow-affiliate-skincare
description: Bikin video affiliate niche skincare dan kecantikan (serum, sunscreen, moisturizer, cleanser, toner, masker, body care, makeup ringan) untuk Google Flow (Veo) dengan karakter yang ngomong, prompt per klip, caption ber-timing, dan caption posting, dengan bahasa klaim yang aman dan tidak berlebihan. Pakai skill ini setiap kali produknya skincare, kecantikan, perawatan wajah/rambut/badan, atau user menyebut serum, sunscreen, jerawat, glowing, kulit kusam, rutinitas skincare, ingredient, BPOM, atau minta konten affiliate kecantikan, walaupun nggak bilang "niche skincare".
---

# Flow Affiliate: Niche Skincare

Skincare itu niche yang paling gampang kena masalah klaim. Skill ini bikin video yang tetap menarik, tapi klaimnya aman, jujur, dan sesuai info produk.

## Alur kerja

1. **Ambil info produk dari user** (wajib sebelum nulis klaim): nama produk, jenis, bahan utama yang tertulis di kemasan/deskripsi resmi, manfaat yang diklaim resmi oleh brand, cara pakai resmi, cocok untuk tipe kulit apa, ukuran/harga/promo, dan apakah sudah ada nomor notifikasi BPOM. Kalau data kurang, minta user tempel deskripsi dari halaman produk. Jangan menebak kandungan atau manfaat.
2. **Baca `references/klaim-aman.md`** sebelum menulis dialog. Itu aturan kata yang boleh dan tidak boleh.
3. **Pilih angle** (lihat `references/angle-skincare.md`). Kalau user nggak menyebut, pilih yang paling pas dengan produk dan sebut alasannya satu baris.
4. **Kalau user punya karakter tetap**, pakai blok karakternya persis. Kalau belum, bikin karakter default (perempuan atau laki-laki usia 20-an, tampilan segar natural, setting kamar/meja rias dengan cahaya jendela) dan tawarkan untuk dijadikan karakter tetap.
5. **Tulis output** sesuai format di bawah.

## Aturan prompt Flow

- Prompt klip dalam **bahasa Inggris**, dialog dalam kutip **bahasa Indonesia**: `The woman says in Indonesian: "..."`.
- Satu klip sekitar 8 detik, dialog maksimal 20-25 kata, satu aksi per klip. Total 20-30 detik (3-4 klip).
- Blok karakter dan setting identik di semua klip. Vertikal 9:16, gaya selfie natural, audio ambient ringan.
- Akhiri prompt dengan: `No text overlays, no subtitles, no watermark, no medical imagery.`
- **Kulit & tekstur**: minta kulit tampak natural dengan pori dan tekstur wajar, hindari "flawless/airbrushed skin". Jangan minta perubahan kulit yang dramatis antar klip.
- **Aksi produk yang aman buat Veo**: menuang/meneteskan ke tangan, menepuk lembut ke pipi, menunjukkan tekstur di jari, memegang produk. Hindari close-up tulisan kemasan karena sering berubah bentuk. Sarankan gambar referensi produk asli.
- **Dilarang di visual**: before-after, simulasi jerawat/flek menghilang, tampilan "dokter/lab coat" yang menyiratkan rekomendasi medis.
- Selalu kasih 1 alternatif hook.

## Format output

**A. Konsep**: produk, angle, karakter, durasi, asumsi.
**B. Cek klaim**: daftar klaim yang dipakai di dialog beserta sumbernya (dari info user), dan klaim yang sengaja dihindari.
**C. Blok karakter & setting** (code block).
**D. Prompt per klip** (code block per klip) + terjemah dialog.
**E. Caption ber-timing**: `00:00-00:03 | teks`, maksimal 2 baris, 6-8 kata.
**F. Caption posting**: hook + CTA, 5-8 hashtag, plus penanda afiliasi.
**G. Tips gabung** dan 2 angle lain yang bisa dicoba.

## Aturan wajib

- Jangan menyebut produk "menyembuhkan", "mengobati", "menghilangkan" jerawat/flek/keriput/eksim/penyakit kulit apa pun, dan jangan menjanjikan hasil dalam waktu tertentu.
- Jangan bikin testimoni pribadi palsu ("kulit gue yang tadinya parah jadi mulus dalam 3 hari"). Karakter AI bukan pengguna nyata, jadi pakai bahasa seperti "dari deskripsi produknya", "teksturnya ringan di tangan", "cocok buat yang cari...".
- Jangan bandingkan menjelekkan merek lain.
- Ingatkan user: beri label konten AI dan penanda afiliasi sesuai aturan platform, dan cek kebijakan iklan/konten kecantikan di platform yang dipakai karena aturannya bisa berubah.
- Jangan gunakan sosok dokter, apoteker, atau profesi medis untuk karakter.
- Kalau info produk menyebut kondisi kulit sensitif/medis (rosacea, dermatitis, hamil/menyusui), tambahkan saran singkat untuk konsultasi ke dokter dan jangan beri klaim terapeutik.
- Kalau user minta klaim yang melanggar aturan di atas, jelaskan singkat kenapa dan tawarkan versi aman yang tetap menjual.
