---
name: flow-durasi-klip
description: Hitung dan atur pembagian durasi klip di Google Flow (Veo / Gemini Omni) supaya total durasi video pas dan dialog nyambung antar klip. Memecah target durasi (misal 16, 24, 30 detik) jadi klip 4/6/8/10 detik, membagi naskah per klip berdasarkan jumlah kata, menentukan titik sambung (Extend atau frame terakhir jadi frame awal), dan menyiapkan timing caption. Pakai skill ini setiap kali user menyebut durasi video, jumlah klip, generate berapa kali, 8 detik, 10 detik, durasi nggak pas, dialog kepotong, suara nggak nyambung antar klip, sinkron antar klip, atau minta rencana generate untuk video lebih dari satu klip, walaupun nggak bilang "skill".
---

# Atur Durasi Klip di Flow

Tujuan: dari target durasi dan naskah, hasilkan rencana generate yang jelas (berapa klip, tiap klip berapa detik, dialog tiap klip, cara menyambung) sehingga dialog tidak kepotong dan sambungan antar klip mulus.

## Fakta dasar yang dipakai (verifikasi dulu, bisa berubah)

- Durasi per klip di Flow ditentukan model. Veo 3.1 menawarkan **4, 6, atau 8 detik**. Model lebih baru seperti Gemini Omni Flash menawarkan **4, 6, 8, atau 10 detik**. Kalau user bilang di akunnya ada pilihan 8 dan 10, itu patokan utama, pakai angka dari user.
- Satu generate = satu klip. Video lebih panjang dari batas satu klip **selalu butuh beberapa generate** lalu disambung.
- Sambungan bisa lewat dua cara: **Extend** (menyambung klip yang sudah ada) atau **Frames to Video** (frame terakhir klip sebelumnya dijadikan frame awal klip berikutnya). Ketersediaan Extend tergantung model dan akun (misalnya hanya untuk klip buatan Veo dan model tertentu), jadi tanyakan atau minta user cek di akunnya, dan siapkan cara frame-ke-frame sebagai cadangan.
- Tiap klip hasil generate terpisah punya audio sendiri, jadi **anggap setiap sambungan sebagai titik potong (cut)**, bukan sambungan tak terlihat. Suara dan intonasi bisa sedikit beda antar klip.
- Klip dengan satu orang ngomong cenderung paling rapi di durasi menengah. Untuk adegan bicara, 6 detik sering lebih aman daripada 10 detik. Kalau user melihat bibir tidak sinkron di klip panjang, coba pecah jadi klip lebih pendek.

## Alur kerja

1. **Ambil input**: target total durasi, panjang klip yang tersedia di akun user (default anggap 8 dan 10 detik jika user menyebut keduanya, kalau tidak anggap 4/6/8), naskah atau ide dialog, dan jumlah karakter yang bicara.
2. **Pilih pembagian klip** dengan `references/rencana-durasi.md` (tabel kombinasi dan aturan memilih). Utamakan klip sama panjang dan sedikit sambungan.
3. **Hitung budget kata per klip** (aturan di bawah) dan bagi naskah di batas kalimat.
4. **Tentukan titik sambung** dan cara sambungnya per klip.
5. **Tulis rencana** sesuai format output.

## Budget dialog per klip

- Kecepatan bicara santai bahasa Indonesia sekitar **2,5 sampai 3 kata per detik**.
- Sisakan **sekitar 1 detik** di akhir klip sebagai jeda (supaya kalimat tidak terpotong) dan sekitar 0,5 detik di awal.
- Rumus: `kata maksimal = (durasi klip - 1,5 detik) x 2,5`

| Durasi klip | Kata maksimal (santai) |
|---|---|
| 4 dtk | 6 |
| 6 dtk | 11 |
| 8 dtk | 16 |
| 10 dtk | 21 |

Kalau naskah lebih panjang dari budget, pendekkan kalimat atau tambah klip. Jangan menaikkan kecepatan bicara.

## Aturan sinkron antar klip

- **Potong naskah di batas kalimat atau frasa**, jangan di tengah kalimat. Satu klip = satu pikiran utuh.
- Tiap klip diakhiri dengan **pose tenang** (senyum kecil, mulut menutup, tatapan ke kamera) supaya frame terakhir bersih dan cocok jadi frame awal klip berikutnya.
- Klip berikutnya diawali dengan **kalimat baru**, bukan melanjutkan kalimat yang terputus.
- Blok karakter dan setting **identik** di semua klip. Tambahkan di prompt klip lanjutan: `Continue from the previous shot, same person, same outfit, same room, same lighting.`
- Kalau memakai Extend, tulis dialog lanjutan di prompt Extend dalam tanda kutip dan pastikan kalimat klip sebelumnya selesai sebelum detik terakhir.
- Hindari gerakan kamera besar di sambungan. Pakai framing yang sama di akhir klip A dan awal klip B.
- Di editor, potong 0,2 sampai 0,4 detik di awal dan akhir tiap klip, dan beri audio ambient tipis atau musik pelan di bawahnya untuk menutupi perbedaan suara.

## Format output

**A. Ringkasan**: target durasi, pilihan klip, jumlah generate, estimasi total (jumlah klip x durasi) dan selisih setelah dipotong.
**B. Tabel rencana**:

| Klip | Durasi | Fungsi | Dialog (jumlah kata) | Cara sambung ke klip berikutnya |
|---|---|---|---|---|

**C. Timeline caption**: waktu mulai dan selesai tiap caption yang sudah dihitung dari durasi klip (dengan memperhitungkan potongan jeda), format `00:00-00:03 | teks`.
**D. Catatan eksekusi**: urutan generate, kapan pakai frame terakhir sebagai frame awal, apa yang dicek di tiap sambungan.
**E. Opsi cadangan**: kombinasi klip alternatif kalau hasil sambungan kurang mulus.

## Kalau user minta durasi yang tidak pas

Kalau target (misalnya 17 atau 22 detik) tidak bisa dicapai dengan pas oleh kombinasi klip, tawarkan dua opsi: bulatkan ke durasi terdekat yang bisa dicapai, atau generate sedikit lebih panjang lalu potong di editor. Jelaskan pilihannya singkat dan lanjutkan dengan yang paling masuk akal.
