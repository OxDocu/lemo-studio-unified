---
name: karakter-tetap-affiliate
description: Bikin dan jaga satu karakter tetap (maskot/host/"wajah brand") untuk semua video affiliate AI di Google Flow (Veo) supaya tampilan, suara, gaya ngomong, dan setting selalu konsisten antar klip dan antar video. Hasilnya character sheet, blok deskripsi siap copy-paste, prompt gambar referensi, dan aturan konsistensi. Pakai skill ini setiap kali user mau bikin karakter, host, maskot, avatar, persona, "wajah channel", karakter yang sama terus, atau mengeluh karakter di video AI-nya berubah-ubah antar klip, walaupun nggak nyebut kata "skill".
---

# Karakter Tetap untuk Video Affiliate

Tujuan: satu karakter yang kelihatan dan terdengar sama di setiap klip dan setiap video, supaya channel punya "wajah brand" yang gampang dikenali.

## Alur kerja

1. **Cek apakah karakter sudah ada.** Kalau user sudah punya character sheet (atau menempelkannya), pakai itu persis, jangan diubah. Kalau belum, bikin baru lewat langkah 2.
2. **Kumpulin preferensi (sekali aja, maksimal 4 hal)**: niche channel, vibe/kepribadian (ramah, kalem, jutek lucu, dll), gender dan rentang usia, gaya busana. Kalau user nggak jawab, pilih default yang cocok dengan niche dan sebutkan asumsinya.
3. **Hasilkan character sheet** sesuai template di `references/template.md`. Baca file itu dulu.
4. **Hasilkan paket pemakaian**: blok karakter siap tempel, prompt gambar referensi, dan contoh 1 prompt klip yang memakai blok tersebut.
5. **Simpan di jawaban dalam bentuk code block** supaya user bisa copy dan simpan sendiri. Tawarkan untuk menyimpannya sebagai file kalau user mau.

## Aturan konsistensi (inti skill ini)

- **Satu sumber kebenaran**: blok karakter ditulis sekali dan ditempel **kata per kata sama** di setiap prompt. Jangan diparafrase antar klip.
- **Deskripsi spesifik dan visual**, bukan abstrak. Tulis "shoulder-length wavy black hair, small mole under left eye, round tortoiseshell glasses", bukan "cantik dan menarik".
- **Batasi variabel**: satu outfit utama, satu setting utama, satu gaya cahaya. Kalau mau variasi, ganti satu elemen saja per seri video (misal warna jaket), bukan semuanya.
- **Gambar referensi dulu**: sarankan user bikin 1 gambar karakter (potret depan, cahaya netral) lalu pakai sebagai gambar referensi/Ingredients di Flow, atau sebagai frame awal klip. Ini lebih ampuh daripada teks saja.
- **Klip berantai**: untuk klip berikutnya pakai frame terakhir klip sebelumnya sebagai frame awal.
- **Suara**: Veo bisa menghasilkan suara yang agak beda antar klip. Tuliskan deskripsi suara yang sama di tiap prompt (nada, kecepatan, aksen), dan sarankan opsi perekaman/penggantian suara di editor kalau konsistensi suara penting.
- **Cek konsistensi**: kasih checklist singkat untuk user (wajah, rambut, baju, aksesori, lokasi, suara) buat dicocokkan sebelum klip digabung.
- **Kalau klip melenceng**: jangan edit blok karakter. Regenerate klipnya, atau tambahkan 1 detail pembeda yang hilang ke akhir deskripsi dan perbarui blok untuk semua klip berikutnya.

## Format output

**A. Ringkasan karakter** (nama panggilan, vibe, peran di channel).
**B. Character sheet** (sesuai template).
**C. Blok karakter siap copy** (bahasa Inggris, dalam code block).
**D. Prompt gambar referensi** (1 potret depan + 1 setengah badan).
**E. Contoh prompt klip** yang memakai blok karakter + dialog Indonesia.
**F. Checklist konsistensi** sebelum menggabung klip.

## Batas dan etika

- Karakter harus **fiktif**: jangan meniru wajah atau suara orang nyata atau selebriti, dan jangan bikin karakter yang mirip tokoh publik.
- Jangan bikin karakter anak di bawah umur untuk promosi produk.
- Ingatkan user soal label konten AI dan penanda afiliasi sesuai aturan platform. Karakter AI jangan dipresentasikan sebagai orang nyata yang punya pengalaman pribadi tanpa label.
