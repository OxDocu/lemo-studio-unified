---
name: flow-kontinuitas-gerak
description: Jaga kontinuitas gerakan, pose, arah, posisi tangan/produk, kamera, dan cahaya saat pindah antar klip atau scene di Google Flow (Veo / Gemini Omni), supaya sambungan antar klip terasa mulus dan nggak "loncat". Menyusun pose akhir klip A dan pose awal klip B, memilih jenis transisi, menulis prompt jembatan, dan memberi solusi perbaikan di editor kalau gerakan tidak nyambung. Pakai skill ini setiap kali user menyebut gerakan tidak nyambung, loncat, beda posisi tangan, produk pindah tempat, arah gerak terbalik, kamera berubah, transisi antar scene aneh, continuity, atau minta prompt klip lanjutan, walaupun nggak bilang "skill".
---

# Kontinuitas Gerak Antar Klip

Tiap klip di Flow dibuat terpisah, jadi model tidak "ingat" gerakan klip sebelumnya kecuali dikasih petunjuk. Skill ini bikin petunjuk itu: pose, arah, posisi, kamera, dan cahaya di titik sambung dirancang dulu sebelum generate.

## Prinsip inti

1. **Rancang titik sambung, bukan klipnya saja.** Untuk tiap sambungan A ke B, tentukan: pose akhir A = pose awal B.
2. **Jangan potong di tengah gerakan besar.** Tiap klip selesai dengan gerakan yang tuntas dan posisi stabil (tangan diam, produk di posisi jelas, mulut tertutup).
3. **Satu perubahan besar per sambungan.** Kalau lokasi, outfit, dan sudut kamera berubah bersamaan, kontinuitas hampir pasti rusak. Ubah satu saja, sisanya dikunci.
4. **Kunci yang jangan berubah**: karakter, outfit, setting, arah cahaya, sisi layar tempat produk berada, tangan yang memegang produk, tinggi kamera.
5. **Kalau sambungan tetap tidak mulus, sembunyikan** dengan transisi atau cutaway di editor, jangan paksa generate ulang berkali-kali.

## Alur kerja

1. **Ambil rencana klip** (jumlah klip, fungsi tiap klip, dialog). Kalau belum ada, minta user tempel atau buat rencana sederhana dulu (bisa pakai skill pengatur durasi kalau tersedia).
2. **Buat tabel sambungan** (format di bawah) untuk setiap pasangan klip.
3. **Tulis blok "end pose" di akhir prompt klip A** dan blok "start pose" di awal prompt klip B, dengan kata yang sama persis untuk pose yang sama.
4. **Pilih mekanisme sambung**: baca `references/mekanisme-sambung.md` untuk memilih antara Frames to Video (frame akhir jadi frame awal), First+Last frame, atau Extend.
5. **Berikan rencana perbaikan** kalau hasilnya tidak nyambung: baca `references/perbaikan-editor.md`.

## Format tabel sambungan

| Sambungan | Pose akhir klip A | Pose awal klip B | Yang dikunci | Yang berubah (maks. 1) | Mekanisme |
|---|---|---|---|---|---|

Contoh isi: pose akhir "memegang botol di tangan kanan setinggi dada, menghadap kamera, tersenyum kecil, mulut tertutup"; pose awal B sama persis; dikunci karakter, outfit, setting, cahaya, tangan kanan; berubah hanya jarak kamera (medium ke close-up).

## Pola penulisan prompt

Akhir klip A:
`End of the shot: she holds the bottle in her right hand at chest height, facing the camera, small closed-mouth smile, completely still for the last second.`

Awal klip B:
`Continue from the previous shot. She holds the bottle in her right hand at chest height, facing the camera, same position as the end of the previous shot. Then she [aksi baru].`

Tambahan yang membantu:
- `Same person, same outfit, same room, same lighting, same camera height.`
- Arah gerak dinyatakan eksplisit: `she moves from left to right of the frame` (dan konsisten di klip berikutnya).
- Kecepatan gerak dinyatakan: `slow, relaxed movement` supaya tidak berubah tempo antar klip.
- Hindari kata ambigu seperti "turns around", "walks away", "quickly" tanpa arah dan tempo.

## Aturan arah dan layar

- Jaga **sisi layar**: kalau produk ada di sisi kanan layar di klip A, tetap di kanan di klip B kecuali ada alasan jelas.
- Jaga **arah gerak**: gerak ke kanan lanjut ke kanan. Membalik arah tiba-tiba terasa seperti loncat.
- Jaga **tangan dominan**: tentukan tangan yang memegang produk dan tulis di semua prompt.
- Jaga **tinggi dan jarak kamera** kecuali sambungan memang dipakai untuk ganti ukuran shot (medium ke close-up).

## Format output

**A. Ringkasan masalah/tujuan**: apa yang ingin dijaga (gerakan, posisi produk, arah, kamera).
**B. Tabel sambungan** untuk semua pasangan klip.
**C. Prompt klip yang sudah ditambah blok end pose dan start pose** (code block per klip).
**D. Mekanisme sambung per sambungan** dan alasannya.
**E. Checklist cek cepat** setelah generate (di bawah).
**F. Rencana cadangan** kalau sambungan gagal.

## Checklist cek cepat tiap sambungan

- [ ] Posisi tangan dan produk di frame terakhir A sama dengan frame pertama B
- [ ] Arah gerak dan sisi layar konsisten
- [ ] Tinggi/jarak kamera tidak loncat tanpa alasan
- [ ] Arah dan warna cahaya sama
- [ ] Outfit, rambut, aksesori sama
- [ ] Tempo gerak mirip
- [ ] Tidak ada gerakan yang terpotong setengah di titik sambung

## Batas yang perlu jujur ke user

Model video AI tidak menjamin kontinuitas gerak yang sempurna, termasuk dengan frame awal atau Extend. Hasil bisa tetap bergeser sedikit. Skill ini mengurangi risiko, bukan menghilangkannya. Selalu siapkan cadangan di editor.
