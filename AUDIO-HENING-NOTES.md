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

## Mode Manual (27 Desember 2026)

Pengguna sudah mulai memakai Lemo dan menemukan Bersihkan Audio hanya
serba otomatis; kadang masih ada sedikit yang perlu sentuhan manual.
Mockup `110-audio-manual.png` disetujui, diterapkan:

- Tab Otomatis / Manual di atas waveform. Otomatis tidak berubah.
- Manual: seret di waveform memilih bagian (pegangan oranye di kedua
  tepi pilihan, klik biasa memindah garis merah), penggaris waktu,
  label bagian terpilih, Dengar hasil / Dengar bagian ini (berhenti di
  akhir pilihan) / Urungkan, kartu Hapus bagian ini, Potong di sini
  (bagi dua di garis merah, titik potong terlihat), Fade masuk/keluar
  0,5 dtk, slider Volume bagian terpilih 0–150%.
- Model potongan murni di `src/lib/audioEdit.ts`
  (`ManualSegment {start,end,gain,fadeInSeconds,fadeOutSeconds}`,
  delete/split/touch): sentuhan volume/fade membelah potongan di tepi
  pilihan dulu, bagian di luar pilihan tidak berubah; bagian terhapus
  tampil bergaris gelap; riwayat Urungkan 50 langkah.
- `keepSegments` kini membawa gain/fade per bagian: frontend
  (`src/lib/audio.ts`), Rust `KeepSegment` (field opsional, validasi
  gain 0–2, fade 0–10, derive tunggal, clone-sebelum-closure tidak
  disentuh), sidecar `apply_keep_segments` menerapkan gain + fade
  sebelum fade sambungan 5 ms. Preset bersih/mastering tetap berlaku
  sesudah edit manual; kirim ke Edit Video tetap jalan.

Tes: unit manual 3 baru (hapus, potong+volume, fade), suite frontend
73/73, build hijau, oxlint bersih. Audio nyata dummy nada 10 dtk:
hapus 2 dtk + bagian gain 50% + fade 0,5 dtk menghasilkan 8,0 dtk,
RMS bagian gain persis separuh (0,1768 vs 0,3536), RMS tepi fade
~0,02. Screenshot app asli mock Tauri
(`111-audio-manual-asli.png`): seret memilih persis 00:08,2–00:11,4,
Hapus → hasil 22 dtk + 1 arsiran terhapus, Urungkan → 25 dtk,
volume 70% → 3 potongan, balik Otomatis utuh, overflow X 0, nol
page error.

Batasan: compile crate Tauri penuh tetap menunggu Windows pengguna
(gdk-3.0 absen di komputer Muse); rasa seret pilihan dan dengar
bagian di mesinnya belum terbukti. Fade tetap 0,5 dtk (klik lagi
untuk membatalkan), belum ada atur durasi fade.

## Hapus blok merah sekarang (27 Desember 2026)

Keluhan pengguna sesudah mode Manual: blok merah hening masih
dipertahankan di waveform, padahal memang mau dihapus; minta menu
menghapusnya dulu. Mockup `112-hapus-blok-merah.png` disetujui.

- Tombol merah **Hapus blok merah sekarang (X dtk)** di bawah
  waveform, di samping kotak Hasil. Klik menerapkan rencana buang
  hening (trim/bagi dua/kepekaan saat itu, sisa jeda kecil tetap)
  permanen ke garis waktu kerja: blok merah hilang, waveform rapat
  (peak/level hanya dari potongan simpan), durasi berubah, tombol
  jadi "Blok merah sudah dihapus" nonaktif. Klik tetap menghapus
  walau saklar buang hening otomatis sedang mati.
- Model garis waktu rapat di `src/lib/audioEdit.ts`:
  `committedSegments` = potongan file asli pembentuk garis waktu
  kerja; semua edit otomatis/manual sesudahnya bekerja di koordinat
  rapat, proses memetakan segmen rapat kembali ke file asli sekali
  saja (`mapSegmentsThrough`, gain dikalikan, fade hanya di tepi
  yang memang tepinya) jadi hening yang sama tidak dibuang dua kali.
  Sentuhan manual yang sudah ada sebelum klik dipertahankan lewat
  `intersectManualSegments`. Deteksi hening berikutnya memakai
  level rapat (`compactLevels`), jadi kepekaan dinaikkan bisa
  menemukan blok merah baru di hasil rapat dan dihapus lagi.
- Urungkan kini riwayat keadaan edit utuh (komit blok merah + edit
  manual, 50 langkah): Urungkan sesudah klik mengembalikan blok
  merah dan durasi asli; tombol Urungkan juga ada di baris dengar
  mode Otomatis. Dengar asli melompati celah terhapus mengikuti
  garis rapat; dengar bagian manual sesudah komit dari file hasil
  supaya sambungannya rapat; preset/dengar hasil/kirim ke Edit
  Video bekerja di hasil rapat.
- Tes: unit 4 baru (rapat + tidak dobel buang, pemetaan melewati
  sambungan gain/fade, irisan sentuhan manual, level/peak rapat),
  `tests/audioEdit.test.mjs` 15/15, suite frontend 77/77, build
  hijau, oxlint bersih. Audio dummy nada+hening 12 dtk lewat
  `apply_keep_segments` sidecar: segmen rapat 8,16 dtk, manual hapus
  1 dtk rapat jadi 7,16 dtk, nol frame hening panjang tersisa.
  Screenshot app asli mock Tauri `113-hapus-blok-merah-asli.png`:
  file 45 dtk 6 blok merah, tombol "(6,3 dtk)", klik -> 0 blok
  merah, bar 360 -> 310, durasi 00:39, segmen proses total 38,75
  dtk persis segmen sumber rapat, manual seret+hapus di hasil rapat
  39 -> 33 dtk, Urungkan dua kali mengembalikan 6 blok merah 00:45,
  overflow X 0, nol page error.

Batasan: tidak ada perubahan Rust di batch ini; compile Tauri dan
rasa klik/dengar di Windows pengguna menunggu `git pull`.

## Transport gaya Audacity (27 Desember 2026)

- Di bawah waveform ada transport Ke awal / Putar / Jeda / Berhenti /
  Ke akhir, waktu berjalan persepuluh detik (`00:18,4 / 00:39,0`),
  dan label sumber yang sedang diputar (suara asli / hasil / bagian
  terpilih). Penggaris waktu tampil di mode Otomatis dan Manual.
- Playhead merah bergerak halus (requestAnimationFrame) dan bagian
  waveform yang sudah dilewati lebih terang. Klik waveform lompat ke
  situ juga saat sedang memutar/dijeda; Spasi = Putar/Jeda (tidak
  berlaku saat mengetik di kolom). Berhenti mengembalikan garis ke
  titik mulai putar seperti Audacity; Putar di ujung mulai lagi dari
  awal. Di mode Manual dengan pilihan aktif, Putar/Spasi memutar
  bagian terpilih.
- Satu playhead garis waktu kerja untuk semua sumber: Dengar asli
  memetakan garis rapat ke file asli dan melompati celah terhapus;
  Dengar hasil/bagian diputar dari file hasil proses dan posisinya
  dipetakan balik lewat segmen rencana (`workingTimeToResult` /
  `resultTimeToWorking` di `audioEdit.ts`), jadi garisnya tetap
  menunjuk tempat yang sama di waveform rapat sesudah blok merah
  dihapus atau edit manual. Edit/preset berubah saat hasil diputar
  menghentikan putaran supaya garis tidak menunjuk salah.
- Tes: unit transport baru (format persepuluh + pemetaan hasil),
  `tests/audioEdit.test.mjs` 16/16, suite frontend 78/78, build
  hijau, oxlint bersih. Playback app asli mock Tauri + WAV nada 39
  dtk: klik waveform 00:18,3, Putar bergerak, Jeda membeku, Spasi
  melanjutkan, Berhenti balik 00:18,3, Ke awal 00:00,0, Ke akhir
  00:39,0, Dengar hasil bergerak dengan label "Memutar: hasil",
  seret pilihan manual 8–11 dtk + Spasi memutar bagian terpilih,
  overflow X 0, nol page error. Screenshot
  `115-audio-play-audacity-asli.png`. Tidak ada perubahan Rust;
  rasa putar di Windows pengguna menunggu `git pull`.

## Paket lengkap waveform toolbar simbol (27 Desember 2026)

Pengguna menegaskan fitur edit waveform wajib lengkap sekalian, bukan
diminta satu-satu, dan toolbar memakai simbol saja supaya tidak pusing;
sidebar tetap ada nama menu. Mockup `121-waveform-simbol.png` disetujui
dengan pilihan toolbar simbol, sidebar tetap nama.

- Model manual kini urutan klip hasil edit (`ManualClip` di
  `audioEdit.ts`): sumber klip menunjuk garis waktu kerja/rapat,
  posisi hasil adalah urutan klip. Hapus menggeser sisanya rapat
  (ripple), hasil bisa lebih panjang dari file dan urutan bisa
  berubah lewat tempel/duplikat. Proses memetakan tiap klip ke file
  asli mempertahankan urutan persis; klip hening jadi gain 0
  (sidecar diperbaiki: gain 0 tidak lagi dianggap 1).
- Toolbar simbol saja di atas waveform mode Manual, tooltip
  nama+shortcut saat hover/fokus: Potong, Salin, Tempel, Duplikat,
  Hapus, Buang jadi hening, Bagi dua, Trim ke pilihan, Fade
  masuk/keluar, Normalkan -1 dB, Urungkan, Ulangi, Penanda, Ulang
  pilihan, Dengar hasil, Dengar bagian ini, slider volume simbol
  speaker + persen. Transport juga simbol saja + Ulang pilihan.
  Sidebar tidak diubah.
- Zoom waveform 1-20x: slider, tombol -/+, Pas layar, Ctrl+scroll di
  waveform, scrollbar geser bagian tampil, penggaris mengikuti
  jendela zoom, tampilan mengikuti playhead saat memutar. Berlaku di
  mode Otomatis dan Manual.
- Penanda di waveform (klik ikon/M menambah atau menghapus di
  playhead), ikut bergeser saat hapus/tempel/duplikat/trim.
  Putar pilihan berulang (ikon/L) mengulang bagian terpilih.
- Shortcut standar: Spasi, Ctrl+X/C/V/D/Z/Y, Ctrl+Shift+Z, Delete,
  Ctrl+I bagi dua, Ctrl+T trim, Ctrl+L hening, Ctrl+A pilih semua,
  Home/End, panah kiri/kanan (Shift 5 dtk), +/- zoom, 0 pas layar,
  M penanda, L ulang pilihan. Tidak berlaku saat mengetik.
- Otomatis/blok merah tidak berubah: Hapus blok merah memetakan
  sumber klip manual ke koordinat rapat baru
  (`remapClipsThroughKeep`), urutan/duplikat/sentuhan dipertahankan
  dan hening yang sama tidak dibuang dua kali. Urungkan/Ulangi
  riwayat keadaan edit utuh 50 langkah.
- Tes: unit klip 4 baru (potong/salin/tempel/duplikat, hening/trim/
  bagi dua/volume/fade, proses urutan+hening gain 0, remap blok
  merah/peak/normalkan/penanda), `tests/audioEdit.test.mjs` 20/20,
  suite frontend 82/82, build hijau, oxlint bersih. Audio dummy
  sidecar `apply_keep_segments`: urutan salin 440 Hz + hening 2 dtk
  (RMS 0) + duplikat gain 50% fade + normalkan 880 Hz menghasilkan
  tepat 8,0 dtk, peak normalkan 0,2. Screenshot app asli mock Tauri
  `122-waveform-lengkap-asli.png`: 17 tombol toolbar simbol (teks
  toolbar hanya persen volume + rentang pilihan), sidebar tetap
  nama, tooltip "Potong Ctrl+X", tempel 39 -> 42,1 dtk, urungkan
  39, ulangi 42,1, duplikat 42,2, hening 1 klip, hapus 35,7,
  penanda 1, zoom 3,1x + scrollbar, overflow X 0, nol page error.

Batasan: tidak ada perubahan Rust; compile Tauri, rasa Ctrl+scroll,
putar berulang, dan dengar hasil urutan edit di Windows pengguna
menunggu `git pull`. Clipboard potong/salin internal app, bukan
clipboard sistem. Fade tetap 0,5 dtk. Peak waveform zoom dibatasi
resolusi peak analisa (maks 360 batang sumber).

## Perbaikan play sesudah hapus + penanda kuning (27 Des 2026)

- Penyebab play tidak jalan sesudah hapus bagian: file hasil masih
  dimuat elemen audio WebView; di Windows file itu terkunci sehingga
  proses ulang (yang dipicu klik Play) gagal menimpa hasil, ditambah
  URL asset yang sama bisa diputar dari cache lama. Sekarang
  `unloadPlayback()` melepas file hasil sebelum proses menimpanya,
  URL putar hasil diberi penanda signature edit, dan seek+play
  menunggu metadata siap.
- Garis kuning = penanda (bendera kuning + garis vertikal), beda
  dari pilihan oranye (area terpilih + pegangan oranye). Penanda
  dulu `pointer-events:none` dan hanya bisa dihapus dengan M persis
  di playhead, jadi terasa tidak bisa hilang. Sekarang klik garis/
  bendera kuning menghapus penanda itu, tombol FlagOff menghapus
  penanda terdekat dari playhead, M tetap toggle di playhead.
  Klik di tempat lain / transport / Play tidak menghapus penanda
  maupun pilihan oranye; pilihan hanya berubah saat seret memilih
  bagian baru atau aksi edit (hapus/potong/trim).
- Tes mock Tauri: penanda tetap sesudah klik di tempat lain, hilang
  sesudah klik garisnya; pilihan tetap sesudah klik Play; hapus
  pilihan lalu Play dengan simulasi lock Windows: sebelum perbaikan
  proses gagal dan audio paused, sesudah perbaikan proses jalan,
  durasi hasil 8,0 dtk, audio playing dan playhead bergerak.

## Audit menyeluruh standar Audacity + file asli (27 Des 2026 malam)

Pengguna: "lu pastiin lagi deh", lalu mengirim `kemei.aac` dan
`triliun_pvc.aac/.wav/-bersih.wav` untuk dites di mesin Muse.

Pengukuran file asli:
- `kemei.aac`: AAC mono 44,1 kHz, ter-decode 44,536 dtk, -22,1 LUFS,
  true peak -4,2 dBTP. Kepekaan 55: 15 blok merah, rencana hasil
  38,920 dtk (buang 5,616 dtk), persis label app 45 -> 39 dtk.
- `triliun_pvc.aac` dan `.wav` identik isinya: 32,067 dtk,
  -23,6 LUFS. Kepekaan 55: 12 blok merah, rencana 26,580 dtk.
  `triliun_pvc-bersih.wav` pengguna tepat 26,580 dtk: hasil buang
  hening kepekaan 55 saja, loudness tetap -23,5 LUFS (belum
  mastering), sisa jeda alami 0,10-0,14 dtk. Nilai: edit heningnya
  benar, tapi belum keras standar posting.

Lubang yang ketemu dan diperbaiki:
1. **Proses kemei preset Keras GAGAL total**: sesudah buang hening,
   hasil rapat tidak punya bagian senyap, noise reduction melempar
   error dan seluruh proses (termasuk Play sesudah edit) gagal.
   Sekarang langkah itu dilewati dan dicatat
   `noise_reduction_dilewati_tidak_ada_senyap`.
2. Mastering target -14 berhenti di -16,0 LUFS (kemei) / -15,2
   (triliun) karena limiter menurunkan loudness lagi; target -12
   malah error. Mastering kini iteratif kompensasi + fallback hasil
   terbaik/gain aman: kemei -15,18 LUFS, triliun -14,20 LUFS,
   true peak <= -1,0 dBTP, tidak ada lagi error target keras.
3. Klik waveform manual tidak membatalkan pilihan lama, jadi Play
   memutar pilihan lama bukan titik klik. Sekarang klik membatalkan
   pilihan (Audacity), Shift+klik memperpanjang, dobel klik pilih
   semua.
4. Transport Play/Spasi mode Otomatis memutar file asli termasuk
   hening merah; sekarang memutar hasil edit (Dengar asli tetap ada).
5. Urungkan tidak aktif sesudah trim/split/kepekaan/preset otomatis;
   riwayat kini mencakup semuanya termasuk preset dan opsi.
6. Ctrl+M ikut menambah penanda; shortcut polos kini mengabaikan
   Ctrl/Cmd. Ctrl+scroll wheel passive (console error + zoom
   halaman) kini non-passive.
7. Ulang pilihan di ujung file berhenti (onEnded memanggil playWhich
   yang malah pause); kini seek ke awal pilihan dan putar lagi.
8. Aksi manual tanpa perubahan (mis. bagi dua di batas) mengotori
   riwayat Urungkan; kini no-op. Play nonaktif bila hasil kosong.
   Hasil tidak boleh menimpa file asli (cek frontend + Rust + sidecar).

Tes: harness Playwright mock Tauri dengan analisa + audio kemei asli
82/82 PASS (transport, zoom/scroll, pilih, semua aksi manual,
Play sesudah TIAP aksi, blok merah, preset, shortcut keyboard,
penanda, ulang, hapus semua+undo, proses, kirim Edit Video, nol
page error). Sidecar nyata: semua preset x kemei/triliun jalan,
edit manual hapus 2 dtk kemei 44,536 -> 36,920 dtk -15,20 LUFS.
Unit frontend 82/82, build hijau, oxlint 0 error. Tidak ada
perubahan Rust; compile Tauri + rasa di Windows menunggu git pull.

## Pratinjau tanpa proses per operasi
- Penyebab lama: Play hasil/bagian memanggil sidecar setiap signature edit berubah, jadi banner memproses muncul berulang.
- File sumber kini di-decode sekali ke AudioBuffer dan di-cache; hapus/potong/tempel/duplikat/volume/fade hanya mengubah segmen di memori.
- Transport Play, Dengar hasil edit, dan Dengar bagian menjadwalkan potongan buffer lewat WebAudio (gain/fade ikut), tanpa render file.
- Sidecar hanya untuk Dengar hasil final, Proses audio, Kirim ke Edit Video, dan ekspor; signature final sama memakai cache hasil.
- Tes UI kemei.aac: hapus -> Play, potong -> Play, tempel -> Play; process_audio 0 kali, teks Memproses 0, playhead bergerak.
