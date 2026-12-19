---
name: flow-broll-produk
description: Rancang daftar shot B-roll produk (close-up tekstur, kemasan, tangan memakai, detail fitur, suasana pemakaian) dan prompt-nya untuk Google Flow (Veo / Gemini Omni), untuk dipakai sebagai cutaway yang menutup sambungan klip, mengisi visual saat voice over, dan memperkaya video affiliate. Pakai skill ini setiap kali user menyebut B-roll, cutaway, shot produk, close-up produk, visual tambahan, penutup sambungan, video terasa monoton, atau produk berubah bentuk di video AI, walaupun nggak bilang "skill".
---

# B-roll Produk untuk Video Affiliate

B-roll = klip pendek tanpa dialog yang menampilkan produk dan detailnya. Fungsi utamanya: menutup sambungan klip yang kurang mulus, menjaga video tetap hidup, dan menunjukkan produk dengan jelas.

## Alur kerja

1. **Ambil info produk**: nama, jenis, bentuk dan warna kemasan, 2-3 fitur/manfaat nyata dari info resmi, cara pakai resmi, platform, dan apakah ada foto produk asli.
2. **Pilih paket shot** dari `references/daftar-shot.md` sesuai jenis produk (3 sampai 6 shot).
3. **Tulis prompt tiap shot** dengan aturan di bawah.
4. **Tentukan peta penempatan**: shot mana dipasang di sambungan klip mana atau di bagian dialog mana.
5. **Tulis output** sesuai format.

## Aturan prompt B-roll untuk Veo

- Prompt dalam **bahasa Inggris**, tanpa dialog. Tambahkan: `No speech, no text overlays, no subtitles, no watermark.`
- Durasi pendek: **4 detik** (atau 6 jika tersedia dan perlu). Satu shot = satu aksi.
- **Pakai foto produk asli sebagai gambar referensi** (Ingredients/References atau frame awal) kalau tersedia. Ini cara terbaik menjaga bentuk dan warna kemasan.
- **Hindari close-up tulisan, logo, dan label** karena sering berubah bentuk. Fokus ke bentuk, tekstur, gerakan, dan tangan.
- Gerak kamera **sederhana dan pelan**: statis, slow push-in, atau slight pan. Hindari gerakan rumit.
- Deskripsikan **pencahayaan dan permukaan** yang sama dengan setting karakter (meja, cahaya jendela) supaya serasi saat dipotong.
- Deskripsikan **tangan** secara sederhana (`a hand with natural skin tone, short clean nails`) dan konsisten. Jari sering bermasalah di video AI, jadi pilih aksi tangan yang sederhana (memegang, menekan, menuang).
- Kalau hasil jari/produk aneh, buat shot tanpa tangan (produk diam di permukaan dengan kamera bergerak pelan).

## Format output

**A. Ringkasan**: produk, jumlah shot, tujuan (cutaway / isi visual voice over).
**B. Daftar shot**: tabel `No | Nama shot | Durasi | Fungsi | Dipasang di`.
**C. Prompt per shot** (code block per shot).
**D. Peta penempatan**: contoh urutan akhir klip dialog dan B-roll (misal `K1 dialog (8 dtk) -> B-roll tekstur (3 dtk) -> K2 dialog ...`).
**E. Tips editor**: potong B-roll jadi 1-3 detik, biarkan audio dialog jalan di bawah B-roll, beri transisi pendek.

## Aturan

- Tampilkan hanya fitur/manfaat yang ada di info resmi produk. B-roll tidak boleh menyiratkan klaim yang tidak ada (misal efek sebelum-sesudah, kulit berubah, hasil instan).
- Untuk kategori sensitif (kesehatan, skincare dengan klaim, suplemen), hindari visual yang menyiratkan efek medis, dan jangan pakai sosok dokter atau lab coat.
- Jangan menampilkan merek lain atau logo pihak ketiga yang bukan bagian produk.
- Ingatkan user: beri label konten AI dan penanda afiliasi sesuai aturan platform.
