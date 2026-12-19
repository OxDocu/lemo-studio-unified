---
name: segment-selector-brief
description: Pilih segmen klip dari transkrip banyak sumber berdasarkan aturan brief campaign (Clippo) — bab semantik, penilaian kepatuhan brief, daftar kandidat untuk persetujuan operator, lalu serahkan ke renderer clip-pro.
---

# Pemilih Segmen Berbasis Brief

Memilih bagian mana dari bahan campaign yang layak jadi klip, berdasarkan
**aturan brief** (`aturan.json` hasil `brief_analyzer.py` di clip-pro),
bukan daftar kata kunci tetap. Pola bab semantik diadaptasi dari
op7418/Youtube-clipper-skill (MIT); penilaian kepatuhannya khas alur
Clippo kita.

## Masukan

- Folder project clip-pro: `project.yaml`, `aturan.json`, folder `bahan/`
  berisi semua sumber yang sudah diunduh.
- Transkrip per sumber: jalankan transkripsi faster-whisper yang sudah
  ada di clip-pro (offline, `HF_HUB_OFFLINE=1`, `local_files_only=True`)
  sampai level segmen berstempel waktu. Satu kolam transkrip untuk semua
  sumber, tiap segmen menyimpan: file asal, detik mulai, detik selesai, teks.

## Alur

### 1. Bab semantik per sumber
- Baca transkrip satu sumber penuh, pahami isinya, lalu bagi jadi bab
  berdasarkan **pergantian topik alami** — bukan potongan waktu mekanis.
- Granularitas: sumber panjang (podcast/livestream) 2–5 menit per bab;
  sumber pendek mengikuti batas kalimat/napas bicara.
- Tiap bab diberi: judul ringkas, rentang waktu, ringkasan 1–2 kalimat,
  3–5 kata kunci isi.

### 2. Penilaian terhadap brief
Skor tiap bab terhadap `aturan.json`:
- **Kecocokan angle**: bab membahas angle wajib/disukai brief? (bobot tertinggi)
- **Keyword persona**: memuat kata kunci persona/topik campaign?
- **Produk**: produk disebut/dibahas di dalam bab? Kapan pertama kali
  muncul (untuk aturan produk masuk maks detik ke-N di klip final).
- **Hook potensial**: ada kalimat pembuka yang kuat di awal bab atau
  yang bisa diangkat jadi hook 5 detik pertama?
- **Pelanggaran**: pindai teks bab untuk larangan brief — menyebutkan
  angka, overclaim, brand lain, topik di luar materi. Bab yang melanggar
  ditandai merah dan tidak diusulkan kecuali tidak ada pilihan lain.

### 3. Aturan gabung antar sumber
- Hormati `gabung` per sumber di manifest dan `gabung_antar_sumber`
  di aturan: brief "jangan digabung" = kandidat klip hanya dari satu
  sumber. Bila gabung boleh, satu klip boleh menyambung bab dari
  beberapa sumber asal topiknya nyambung dan total durasi dalam rentang.

### 4. Daftar kandidat -> persetujuan operator (WAJIB)
Sajikan daftar kandidat ke operator sebelum memotong apa pun:
| # | Sumber | Waktu | Judul bab | Alasan cocok brief | Bendera |
Tampilkan skor, alasan, dan bendera pelanggaran/peringatan (termasuk
peringatan kuning dari brief). Operator memilih kandidat mana yang
diproduksi. **Tidak ada pemotongan sebelum persetujuan ini.**

### 5. Serahkan ke renderer
Untuk kandidat terpilih, tulis `segmen.json` di folder project:
file asal, detik mulai/selesai per potongan, urutan, judul klip, hook
yang dipakai. Renderer clip-pro (`clipforge.py`) mengerjakan reframe
vertikal, subtitle karaoke, dan hook overlay dari file ini.

### 6. Cek kepatuhan hasil
Setelah klip jadi, verifikasi terhadap `aturan.json`:
- Durasi dalam rentang min–maks brief.
- Produk sudah dibahas sebelum batas detik yang ditentukan.
- Hook berada di detik-detik pertama.
- Transkrip klip final dipindai ulang: tidak ada angka/overclaim/brand
  lain yang lolos.
Klip yang gagal cek dilaporkan apa adanya, bukan diloloskan.

## Aturan main
- Jangan mengarang isi bab: ringkasan dan alasan hanya dari teks transkrip.
- Waktu selalu dari stempel transkrip, bukan perkiraan.
- Satu sumber gagal transkrip tidak menghentikan sumber lain; laporkan
  yang gagal.
- Keputusan akhir selalu di operator — skill ini mengusulkan, bukan
  memutuskan.
