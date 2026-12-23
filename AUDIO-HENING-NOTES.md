# Audio: buang hening + kirim jadi voice over

Halaman Audio tidak lagi mentok di WAV tanpa pratinjau. Mockup disetujui
pengguna 23 Desember 2026 (`96-audio-buang-hening.png`).

## Yang berubah

- Terima WAV/MP3/M4A/AAC. WAV dibaca soundfile; MP3/M4A/AAC didekode
  FFmpeg ke WAV sementara di sidecar (soundfile tidak selalu bisa
  AAC/M4A). Hasil selalu WAV `-bersih.wav`, file asli tidak ditimpa.
- Command Tauri baru `analyze_audio`: sidecar mengembalikan durasi,
  kanal, peaks waveform, dan level RMS dB per frame 50 ms.
- Tanda hening dihitung di frontend (`src/lib/audioEdit.ts`, murni +
  dites): slider kepekaan mengatur ambang dB dan durasi hening minimum;
  jeda napas pendek dipertahankan, hening tengah menyisakan jeda kecil
  di kedua sisi, hening tepi dibuang habis.
- Trim awal/akhir pegangan oranye yang diseret, klik waveform lompat,
  Potong di sini (bagi dua) dengan pilihan simpan
  keduanya/sebelum/sesudah, kotak durasi sebelum → sesudah.
- Dengar asli vs Dengar hasil (hasil diproses dulu bila pengaturan
  berubah). Preset satu klik Bersihkan / Keras standar posting −14 LUFS
  / Lembut; centang dengung/noise/napas/mastering dan preset
  EQ/kompresor/target LUFS lama dipertahankan.
- Urutan proses: `keepSegments` (trim/bagi dua/buang hening) diterapkan
  sidecar paling dulu dengan fade 5 ms di sambungan, baru bersih +
  mastering. Frontend mengirim rentang persis seperti tanda di waveform.
- Kirim ke Potong Video sbg Voice Over: navigasi dengan
  `state.voiceOverPath`; editor memasukkannya ke jalur Voice Over di
  awal garis waktu sekali saja.
- Rust: `analyze_audio`/`process_audio` async `spawn_blocking` dengan
  clone sebelum closure (input_path dipinjam ke JSON, output_path
  di-clone) supaya pola moved value tidak terulang; file asli dan hasil
  dibuka izin pratinjau asset protocol.

## Tes

- `tests/audioEdit.test.mjs` 5/5 (deteksi hening, kepekaan, sisa jeda,
  trim/bagi dua); suite frontend 67/67; `npm run build` hijau; oxlint
  bersih untuk file baru.
- Dummy nyata: nada + hening 11,3 dtk (hening 3 dtk tengah, jeda 0,3
  dtk, hening akhir 2 dtk) dalam WAV/MP3/M4A/AAC semua terbaca analyze;
  proses M4A dengan keepSegments + bersih + mastering menghasilkan WAV
  6,76 dtk, terukur −13,98 LUFS, langkah `potong_durasi` paling dulu.
- Screenshot app asli + mock Tauri: 2 tanda hening, 226 bar waveform,
  kotak 11 → 7 dtk, overflow X 0
  (`97-audio-hening-asli.png` di folder screenshot Muse).

## Batasan

- Compile crate Tauri penuh tidak bisa di komputer Muse (gdk-3.0
  absen); bukti compile Rust + rasa seret pegangan + dengar asli/hasil
  di Windows pengguna. Unit Rust `keep_segments_validated` ditambah tapi
  belum dijalankan di sini.
- MP3/M4A/AAC butuh FFmpeg di PATH (atau `LEMO_FFMPEG`); tanpa FFmpeg
  error-nya jelas, WAV tetap jalan.
- Dengar hasil memproses ke file hasil dulu (bukan pratinjau sementara),
  jadi file hasil tertimpa tiap pengaturan berubah dan didengar lagi.


## Perbaikan hening pendek di tengah (23 Desember 2026)

Keluhan pengguna: hening pendek-pendek di tengah kalimat tidak ikut
terhapus pada posisi slider yang ia pakai. Penyebabnya durasi minimum
di kepekaan bawaan 55 masih 0,74 dtk.

- Kurva kepekaan baru: posisi 0 hanya membuang diam >= 1,20 dtk,
  bawaan 55 sudah menangkap hening >= 0,15 dtk, agresif 100 >= 0,12
  dtk. Ambang level -52 dB (pelan) sampai -34 dB (agresif), bawaan
  -40 dB.
- Hening tengah menyisakan jeda total sekitar 0,08 dtk di bawaan
  (0,04 dtk tiap sisi) supaya sambungan tidak patah; agresif 0,06 dtk.
- Klik/napas 50 ms (100 ms di agresif) di tengah diam dijembatani
  supaya tidak memecah satu hening pendek jadi dua potongan kecil.
- Pita merah muda hening pendek (< 0,8 dtk) lebih pekat dengan label
  angka kecil di tengahnya, jadi tanda di waveform sama dengan yang
  dibuang.
- Tes: `tests/audioEdit.test.mjs` 8/8. Dummy nyata 7,2 dtk berisi
  tiga hening tengah 0,4 dtk: kepekaan 10 tidak membuang apa pun,
  bawaan 55 membuang 0,96 dtk dan hasil sidecar terukur 6,24 dtk,
  agresif 100 hasil 6,18 dtk. Screenshot app asli + mock Tauri
  `98-audio-hening-pendek-asli.png` memakai analisa file pengguna:
  enam pita hening pendek tengah terlihat, 25 -> 24 dtk, overflow X 0.
- Uji file hasil pengguna `oli_seiken-bersih-lemo.wav` (25,06 dtk,
  -15,93 LUFS): jeda tengah tersisa di 5,20 / 5,50 / 11,05 / 14,75 /
  21,00 / 21,35 dtk berdurasi 0,15-0,25 dtk pada level frame sekitar
  -40 dB. Di bawaan 55 keenamnya tertandai, 0,57 dtk dibuang, hasil
  sidecar terukur 24,49 dtk; kepekaan 10 tidak membuang apa pun,
  agresif 100 membuang 1,76 dtk jadi 23,30 dtk. Perbandingan durasi
  minimum diberi epsilon float supaya jeda persis 3 frame 50 ms
  (0,15 dtk) tidak hilang karena 0,149999... .
