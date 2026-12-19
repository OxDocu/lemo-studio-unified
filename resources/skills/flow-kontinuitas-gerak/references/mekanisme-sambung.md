# Memilih mekanisme sambung

Daftar isi: 1 Perbandingan, 2 Kapan pakai yang mana, 3 Cara ambil frame akhir, 4 Catatan ketersediaan.

## 1. Perbandingan

| Mekanisme | Kekuatan | Kelemahan |
|---|---|---|
| Frames to Video (frame awal = frame akhir klip sebelumnya) | Posisi dan tampilan awal klip B sama dengan akhir A. Bisa dipakai semua jenis klip. | Gerakan masuk (momentum) tidak terbawa, audio dibuat baru. |
| First + Last frame | Mengontrol awal dan akhir klip B, bagus untuk transisi terarah. | Aksi di tengah bisa aneh kalau dua frame terlalu berbeda. Butuh gambar akhir yang disiapkan. |
| Extend | Menyambung gerakan dan konteks klip sebelumnya. | Ketersediaan terbatas (model dan akun tertentu), hanya menyambung klip dari model yang didukung, dan sering ada batas pada fitur edit setelahnya. |
| Generate terpisah tanpa frame acuan | Cepat. | Kontinuitas paling lemah. Pakai hanya kalau sambungan akan ditutup cutaway. |

## 2. Kapan pakai yang mana
- Sambungan dengan pose sama dan aksi lanjutan: Frames to Video atau Extend.
- Sambungan dengan ganti ukuran shot (medium ke close-up produk): Frames to Video dengan prompt yang menyebut perubahan jarak kamera.
- Sambungan antar lokasi/ganti scene: First + Last frame, atau cutaway/transisi di editor.
- Sambungan yang gagal dua kali: berhenti generate ulang, pakai perbaikan editor.

## 3. Cara ambil frame akhir
- Di Flow, ambil frame terakhir klip (atau pilih frame yang paling bersih sedikit sebelum akhir, karena frame paling akhir kadang blur).
- Pilih frame dengan mulut tertutup, tangan diam, dan produk terlihat jelas.
- Simpan frame itu sebagai gambar acuan dan dipakai ulang di prompt B.

## 4. Catatan ketersediaan
Fitur dan pilihan model di Flow berbeda per akun dan sering berubah. Tanyakan ke user mana yang aktif di akunnya, dan susun rencana dengan fitur yang benar-benar ada. Kalau Extend tidak tersedia, rencana default adalah Frames to Video.
