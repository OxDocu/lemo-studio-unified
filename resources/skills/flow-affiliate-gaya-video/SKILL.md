---
name: flow-affiliate-gaya-video
description: Bikin video affiliate pendek untuk Google Flow (Veo) dengan memilih satu dari beberapa GAYA konten - unboxing, racun belanja, review jujur, tutorial singkat, atau perbandingan dua produk - lengkap dengan karakter yang ngomong, prompt per klip, caption ber-timing, dan caption posting. Pakai skill ini setiap kali user minta variasi gaya video affiliate, minta "gaya lain", sebut unboxing, racun belanja, review jujur, tutorial pakai produk, vs/perbandingan produk, atau bingung mau bikin angle video apa untuk sebuah produk, walaupun nggak nyebut nama gayanya.
---

# Flow Affiliate: Pilih Gaya Video

Skill ini menentukan GAYA/ANGLE video, lalu menghasilkan paket siap pakai untuk Flow (Veo). Detail tiap gaya ada di `references/styles.md`. Baca file itu setelah gaya dipilih.

## Alur kerja

1. **Ambil info produk** dari user: nama, kategori, 2-3 manfaat/fitur nyata, harga/promo, platform (default TikTok/Reels 9:16), durasi (default 20-30 detik), bahasa (default Indonesia santai). Kalau info kurang, pakai asumsi wajar dan sebutkan, jangan interogasi.
2. **Pilih gaya**:
   - Kalau user sebut gayanya, pakai itu.
   - Kalau nggak, tawarkan 3 gaya paling cocok untuk produk tersebut (1 baris alasan tiap gaya) lalu langsung kerjakan yang paling kuat, jangan nunggu balasan.
   - Kalau user minta "gaya lain/variasi", kasih gaya yang beda dari sebelumnya.
3. **Baca `references/styles.md`** bagian gaya terpilih untuk struktur klip, tipe hook, dan gaya dialog.
4. **Tulis output** sesuai format di bawah.

## Aturan prompt Flow (berlaku untuk semua gaya)

- Prompt klip ditulis **bahasa Inggris**, dialog dalam tanda kutip **bahasa Indonesia**: `The woman says in Indonesian: "..."`.
- Satu klip sekitar 8 detik, dialog maksimal 20-25 kata, satu aksi utama per klip.
- Blok karakter dan setting ditulis **identik** di setiap klip (umur, rambut, baju, lokasi, cahaya) supaya konsisten. Untuk klip lanjutan, sarankan pakai frame terakhir klip sebelumnya sebagai gambar awal.
- Framing vertikal 9:16, gaya selfie/handheld natural, audio ambient ringan tanpa musik.
- Akhiri tiap prompt dengan: `No text overlays, no subtitles, no watermark.`
- Jangan minta Veo menulis teks di dalam video. Caption ditambah di editor.
- Logo/kemasan sering berubah bentuk. Sarankan gambar referensi produk asli dan aksi yang fokus ke penggunaan, bukan close-up tulisan kemasan.
- Selalu kasih 1 alternatif hook.

## Format output

**A. Konsep**: gaya yang dipilih, alasan singkat, karakter, vibe, durasi, asumsi.
**B. Blok karakter & setting** (code block, dipakai ulang).
**C. Prompt per klip** (code block per klip, label `Klip N - fungsi (8 dtk)`), plus terjemah dialog di bawahnya.
**D. Caption ber-timing**: `00:00-00:03 | teks`, maksimal 2 baris, 6-8 kata, tandai kata kunci yang di-highlight. Tawarkan `.srt` kalau diminta.
**E. Caption posting**: hook + CTA, 5-8 hashtag.
**F. Tips gabung**: urutan klip, potong jeda, musik pelan, caption di area aman.
**G. Variasi lanjutan**: sebutkan 2 gaya lain yang bisa dicoba untuk produk yang sama.

## Aturan konten affiliate (wajib)

- Klaim harus sesuai info produk dari user. Jangan karang klaim medis, hasil instan, angka testimoni, atau before-after palsu.
- Karakter AI jangan dipresentasikan sebagai pembeli nyata dengan testimoni pribadi tanpa label. Ingatkan user soal label konten AI dan penanda afiliasi (#affiliate/#ad atau "konten promosi") sesuai aturan platform.
- Jangan tiru wajah/suara orang nyata atau selebriti.
- Untuk "review jujur", kekurangan yang disebut harus nyata dan ringan (misal ukuran, waktu kirim, butuh dicuci dulu), bukan dikarang demi terlihat jujur, dan jangan menjatuhkan produk lain.
- Kategori sensitif (kesehatan, suplemen, klaim kecantikan medis): tahan klaim, pakai deskripsi aman.
