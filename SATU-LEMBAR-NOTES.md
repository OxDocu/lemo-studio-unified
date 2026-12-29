# Kerja Satu Lembar — catatan branch

Branch `kerja-satu-lembar`, halaman lama tetap ada sampai alur baru
terbukti di Windows pengguna. Audit: `audit-satu-lembar.md` di
workspace Muse.

## Tahap pertama: pemetaan waktu caption (27 Desember 2026)

`src/lib/captionTiming.ts` — logika murni, belum mengubah UI:

- `TimePiece`: rentang sumber → posisi timeline hasil (+speed).
- Pembuat potongan: `piecesFromKeepSegments` (buang hening/trim),
  `piecesFromManualClips` (hapus/tempel/duplikat/trim/hening buatan,
  urutan persis), `piecesFromEditorSegments` (trim/speed/transisi
  overlap video).
- `mapSourceRangeToTimeline` / `mapSourceTimeToTimeline`: rentang
  terhapus → kosong/null, duplikat → banyak rentang.
- `remapTranscriptThroughPieces`: kata-per-kata, kata terpotong
  dipotong ke sisa terdengar, kata terhapus hilang, segmen pecah bila
  urutan melompat atau jeda hasil jauh lebih panjang (sisipan), id
  pecahan `#2` dst.
- `transcriptMappingIsSafe`: tanpa potongan = transkrip ulang, jangan
  tebak posisi caption.

Tes: `tests/captionTiming.test.mjs` 11 kasus (hening, hapus, potong
sebagian, tempel, duplikat, trim, hening buatan, offset+speed,
segmen video+transisi, tanpa kata, keamanan).

Tahap berikutnya: state proyek satu lembar memakai pemetaan ini,
transkrip mengikuti hasil edit, render final satu encode.

## Tahap 2-4: satu lembar utuh (27 Desember 2026 malam)

- `src/lib/oneSheetProject.ts`: state proyek gabungan (segmen video,
  suara bawaan, voice over source/manualClips/committed/hening/bersih/
  penempatan, musik, transkrip, gaya caption, playhead, seleksi,
  zoom), signature + signature VO untuk cache WAV, durasi =
  max(video, VO hasil edit, musik), muat VO/video urutan bebas tanpa
  kehilangan state lain, transkrip dipetakan ulang lewat
  captionTiming sesudah edit atau ditandai basi.
- Halaman `Kerja Satu Lembar` (route `kerja-satu-lembar`, menu baru,
  halaman lama tetap): muat video/VO/musik urutan bebas, preview,
  satu playhead + transport simbol untuk preview/waveform/caption,
  lanes Video/Suara bawaan/Voice Over/Musik/Caption, panel Audio +
  Caption + Transkrip bisa dilipat tanpa menghilangkan state, edit
  di memori tanpa render per operasi.
- Transkrip dari garis waktu gabungan (`one_sheet_prepare_transcript_audio`):
  VO hasil edit pada posisinya, atau suara bawaan hasil potongan.
- Render final satu encode (`one_sheet_render`): WAV VO bersih/
  mastering di-cache per signature, ASS sementara, satu FFmpeg
  timeline + mix + bakar caption (`render_timeline_mp4_captioned`),
  hasil masuk Hasil Produksi dengan manifest existing.
- Tes: unit model 8 kasus, build + lint (0 error), video_editor.rs
  compile + 10 tes standalone, mock screenshot
  `124-satu-lembar-asli.png`, e2e Kemei proxy + kemei.aac:
  VO 44,536 -> 38,92 dtk (hening terbuang 5,616 dtk), MP4
  1080x1920 38,93 dtk, loudness terukur -15,19 LUFS (target
  mastering -14), caption contoh terbakar terbukti di frame.
  Transkrip e2e memakai baris contoh, bukan Whisper (tidak ada di
  komputer Muse); compile Tauri penuh + bukti Windows belum ada.

## Timeline zoom (27 Des 2026 malam)
- Zoom 1–40x benar-benar memperlebar timeline (inner width = zoom x viewport),
  scrollbar horizontal geser, Ctrl+scroll zoom berjangkar di kursor,
  tombol -/+/slider, Pas layar (0), label zoom + durasi terlihat.
- Penggaris waktu mengikuti zoom; playhead satu garis melintasi semua lane
  dan timeline mengikuti playhead saat memutar.
- Lane lebih tinggi: Video 64px filmstrip thumbnail asli, Suara bawaan 44px
  waveform, Voice Over 72px waveform (batang bertambah saat zoom),
  Musik 44px, Caption 40px.
- Toolbar simbol: Potong, Hapus, Duplikat, Urungkan, Ulangi
  (Ctrl+Z/Y, Delete, Ctrl+D). Klip terpilih berbingkai oranye.

## Pola CapCut (mockup 126, disetujui pengguna)
- Bahan kiri (tab Bahan/Audio/Teks/Caption/Efek, Impor/Voice Over/Musik, kartu bahan Terpasang), preview tengah + transport simbol, pengaturan kanan tab Video/Audio/Caption/Transkrip, timeline lebar bawah toolbar simbol + zoom + filmstrip + waveform + blok caption, playhead merah.
- Semua fungsi existing dipertahankan; kontrol suara bawaan pindah tab Video, slider Ukuran teks caption ditambah.

## Tab Video standar CapCut (27 Des 2026 malam)
- Penyesuaian per klip terpilih: skala seragam/bebas X-Y, posisi X/Y + rata, rotasi + 90°, cermin/balik, potong gambar kiri/kanan/atas/bawah, kecepatan 0,25–4×, kecerahan/kontras/saturasi/ketajaman, reset per bagian dan reset semua.
- Preview langsung memakai transform/clip-path/filter CSS; render final FFmpeg memakai nilai yang sama (crop/hflip/vflip/rotate/eq/unsharp + skala/posisi canvas hitam 1080x1920) dalam satu encode existing.
- Tes: unit signature/normalisasi, build hijau, lint 0 error (2 warning lama), screenshot mock Kemei `128-tab-video-capcut-asli.png`, render FFmpeg Kemei 1080x1920 30fps 4,0 dtk dengan crop/cermin/rotasi/warna/tajam/skala/posisi/kecepatan 1,5×. Cargo tidak ada di mesin Muse; compile Tauri + bukti Windows menunggu pengguna.

## Semua suara di tab Audio (27 Des 2026 malam)
- Permintaan pengguna: suara dimasukkan/diatur di tab Audio saja; tab Video
  hanya gambar/transform/kecepatan/sesuaikan.
- Tab Audio kanan kini satu-satunya tempat kontrol suara: Muat Voice Over,
  Muat Musik, bisu + volume suara bawaan, mode Otomatis/Manual voice over,
  waveform edit (blok merah hening di Otomatis; seret pilih bagian + Hapus
  bagian terpilih di Manual), buang hening + kepekaan, preset bersih,
  volume voice over, dan volume musik per klip.
- Panel Bahan kiri tinggal Impor Video; kartu bahan audio hanya tampil di
  tab bahan Audio dan kliknya membuka tab Audio kanan.
- Lane timeline tetap tampil semua (Video, Suara bawaan, Voice Over,
  Caption, Musik) sebagai tampilan; kontrol volume terpusat di tab Audio.
- Tes: build hijau, oxlint 0 error (2 warning lama), unit oneSheet+audioEdit
  30/30, screenshot mock metadata Kemei asli + musik contoh
  `129-satu-lembar-tab-audio.png`, `130-satu-lembar-waveform-manual.png`
  (seret 20–45% waveform -> pilihan tampil, Hapus -> hasil 00:45 jadi 00:33),
  `131-satu-lembar-tab-video-tanpa-audio.png` (tab Video tanpa kontrol
  suara). Nol page error. Compile Tauri + bukti Windows menunggu pengguna.

## Model caption bergambar (27 Des 2026 malam)
- Tab Caption: dropdown nama model diganti grid kartu contoh visual
  18 model (gaya dari `captionPresetStyles`, cermin preset caption-core):
  contoh teks "Cukur gampang" dengan font/warna/kotak/outline/glow/
  penekanan kata tiap model di atas latar mirip frame video, nama di bawah,
  terpilih berbingkai teal + centang. Daftar cadangan 18 model lengkap
  dipakai sebelum daftar Tauri termuat.
- Tes: screenshot `132-satu-lembar-model-caption.png` (18 kartu, 0 dropdown,
  klik Neon Pink terpilih), build hijau, oxlint 0 error, unit 30/30.

## Cover klip pertama (27 Des 2026 malam)
- Tombol Cover di klip video pertama timeline (pola CapCut) membuka
  panel Cover di tab Video: Pakai frame saat ini (playhead, menunggu
  seek selesai sebelum tangkap pratinjau), Unggah gambar, teks cover
  maks 80 karakter, pratinjau panel + overlay preview tengah, hapus cover.
- State cover di model proyek + signature hasil; dikirim ke
  `one_sheet_render` sebagai `cover`.
- Backend `CoverSettings` + `append_cover_filter`: input cover terakhir,
  overlay frame/gambar crop-fill 1080x1920 + drawtext hanya frame 0
  (`enable='eq(n,0)'`), sesudah caption, tetap satu encode.
- Tes: unit model 10/10 (cover signature), gabungan oneSheet+audioEdit
  31/31, build hijau, oxlint 0 error (1 warning lama), screenshot mock
  Kemei `133-satu-lembar-cover.png` (tombol Cover, frame 01:17,1, teks
  tampil di pratinjau + overlay, overflow 0, nol page error), render
  FFmpeg Kemei frame cover + teks 1080x1920 30fps 4,03 dtk (frame 0
  terbukti cover+teks), render gambar cover 2,03 dtk. Cargo tidak ada
  di mesin Muse; compile Tauri + bukti Windows menunggu pengguna.

## Impor bahan dari panel kiri + audit dari nol (28 Des 2026)
- Panel Bahan kiri: Impor Video, Impor Audio / Voice Over, Impor Musik
  semua dari kiri; kartu bahan video+VO+musik tampil di tab Bahan,
  kartu audio di tab Audio; volume tetap terpusat tab Audio kanan.
  Lane Musik timeline tidak lagi tergantung tab bahan Audio.
- Transkrip bisa dari voice over saja (alur VO dulu): tombol aktif
  tanpa video; backend `one_sheet_prepare_transcript_audio` memakai
  WAV VO hasil edit + adelay posisi, tanpa memaksa timeline video.
- Tab bahan Teks/Caption/Efek memberi petunjuk tab kanan yang relevan.
- Audit dari proyek kosong (mock Tauri, file Kemei): impor VO ->
  transkrip tanpa video -> impor musik -> impor video -> semua tab
  Video/Audio/Caption/Transkrip -> volume native/VO/musik -> potong
  di 00:44 (1->2 klip) -> klik klip -> hapus (2->1) -> undo (2) ->
  18 model caption -> 2 baris transkrip -> cover gambar+teks ->
  play -> render final. Nol page error, overflow X 0.
  Screenshot `136-bahan-impor-audio.png`.

## Panel Cover khusus (28 Des 2026)
- Panel Cover tidak lagi permanen di tab Video; tab Video mulai dari
  Transform. Cover hanya muncul sebagai panel khusus saat tombol Cover
  di klip video pertama timeline diklik, bisa ditutup tombol X / klik
  latar.

## Audit memori 28 Des 2026
- Anggaran node filmstrip/waveform suara bawaan kini global (maks 96 gambar + 560 batang dibagi antar klip, di-memo), bukan per klip.
- Cache aset timeline hanya file yang masih dipakai; permintaan aset sama tidak ditembak berulang.
- Pratinjau cover dibatasi 540px, media preload metadata, riwayat urungkan 30, listener progres tidak bocor saat halaman ditutup cepat.
- Bersihkan Audio: cache AudioBuffer dibatasi 2 (sumber + hasil final), halaman ditutup = sumber bunyi berhenti, cache dibuang, AudioContext ditutup.
- Belum: proxy preview video asli, pembersihan cache disk temp filmstrip, pemecahan komponen OneSheetPage.

- Batas preview dipertegas: panggung 9:16 selalu berbingkai 2px + sudut teal walau kosong, panduan zona aman tipis (tab atas 8%, rel kanan 14%, zona keranjang dari 65%) pointer-events none; caption/cover kini di dalam panggung jadi persennya terhadap frame hasil render.
- Area preview diperbesar: panel bahan 224-248px dan pengaturan 308-340px
  (sebelumnya 300/380px), tinggi area kerja mengikuti viewport dikurangi
  toolbar+timeline, panggung 9:16 memakai seluruh ruang frame lewat
  container query (bukan lagi batas 56vh/640px), transport melayang di bawah preview, lane
  timeline dirapatkan (video 48, suara bawaan/musik/caption 28, voice
  over 50) supaya tetap muat satu layar 1080p tanpa scroll.

## Keyboard timeline lengkap (28 Des 2026)
- Spasi/K putar-jeda, J/L mundur-maju 5 dtk, panah kiri/kanan satu
  frame (1/30 dtk), Shift+panah 1 dtk, Home/End ke awal/akhir,
  S/C potong di playhead, Delete hapus klip terpilih, Ctrl+D
  duplikat, Ctrl+Z urungkan, Ctrl+Y/Ctrl+Shift+Z ulangi, +/- zoom
  timeline (berpusat playhead), 0 pas layar. Pemetaan murni di
  `src/lib/oneSheetKeyboard.ts` + tes `tests/oneSheetKeyboard.test.mjs`.
- Mengetik di input/textarea/select/contentEditable tidak diganggu;
  Spasi di tombol terfokus putar-jeda (bukan mengklik tombol);
  menahan Spasi/S/Delete tidak beruntun; panel Cover terbuka =
  shortcut timeline diam, Esc menutup panel.

## Drag playhead ringan (28 Des 2026)
- Garis merah bisa diseret dari pegangan wajar 22x16 di penggaris
  atau klik penggaris lalu terus seret (pointer capture), tooltip
  waktu mengikuti. Area seret tidak diperbesar.
- Selama seret posisi garis + tooltip digeser langsung lewat DOM
  (rAF) tanpa setProject/render ulang halaman dan tanpa seek media
  tiap gerakan; sinkron pratinjau media maks tiap 150ms, state +
  media di-commit sekali pas pointer dilepas.

## Timeline pola Premiere Pro (28 Des 2026 malam)
- Header jalur V2 Caption, V1 Video, A1 Suara bawaan (audio
  terhubung video), A2 Voice Over, A3 Musik, lengkap kunci,
  mata (jalur video), M bisu + S solo (jalur audio). Bisu/solo
  dan mata caption ikut render final; mata V1 hanya preview.
  Kunci V1 menolak potong/razor/hapus/duplikat/trim.
- Alat kiri: Selection (V), Razor (C, potong di titik klik),
  Trim (T, seret tepi klip), Hand (H, seret geser timeline),
  Zoom (Z, klik perbesar Alt+klik perkecil). S tetap potong di
  playhead. Snapping magnet: playhead/tepi klip nempel ke tepi
  klip/caption/voice over/musik dalam ~8px.
- Sequence + timecode HH:MM:SS:FF 30fps, ruler timecode,
  playhead biru, badge fx di klip berefek/kecepatan (klik buka
  tab Video), meter audio kanan dari peaks asli voice over +
  suara bawaan (musik belum punya peaks, tidak ikut meter).
- Beda dari Premiere asli: tidak ada patch panel/source monitor,
  jalur tetap lima (tidak bisa tambah jalur), klip tidak bisa
  digeser bebas/bertumpuk (model berurutan tanpa celah, trim
  bersifat ripple), trim hanya klip video, mata V1 tidak ikut
  render, meter bukan level output asli melainkan peaks bahan.
- Waveform akurat: peaks voice over per frame 50 ms sejajar
  levelsDb (kemei.aac 891 puncak, beda maks 0,0001 vs ffmpeg),
  peaks video/musik 10/detik maks 3600 (cache peaks-v2), tiap
  batang puncak maks rentangnya (src/lib/waveform.ts), waveform
  VO dari segmen hasil edit, musik kini berwaveform + ikut meter.

## Audio bisa dipotong di timeline (28 Des 2026 malam)
- Razor (C) memotong klip pada lane yang diklik: V1 video, A1
  suara bawaan, A2 voice over, A3 musik, V2 caption. S memotong
  klip terpilih di playhead (tanpa pilihan = video).
- Voice over: hasil buang hening otomatis dimaterialkan jadi klip
  manual berkelompok id (ManualClip.id; potongan se-id = satu klip
  timeline) tanpa mengubah suara; razor membelah kelompok, trim
  tepi menggeser sisanya rapat, hapus membuang klip, duplikat
  menyisipkan salinan sesudah asalnya. Caption mengikuti lewat
  pemetaan potongan: kata terhapus hilang, sesudahnya bergeser,
  duplikat kata ikut dua kali. Razor saja tidak membatalkan cache
  WAV (signature menggabung segmen bersebelahan).
- Musik: klip ExtraClip dibelah/di-trim/diduplikat sendiri;
  preview memutar klip yang kena playhead, bukan cuma klip pertama.
- Suara bawaan nempel video: razor/trim linked membelah/menggeser
  klip videonya juga, hapus membisukan per klip saja (volume segmen
  0, video tetap), duplikat menjadi klip suara lepas di A1
  (project.nativeClips, garis putus) yang bisa dibelah/di-trim/
  dihapus sendiri dan ikut render sebagai klip audio tambahan.
- Caption: razor membelah baris + kata, trim membuang kata di luar
  rentang, duplikat menggeser salinan sesudah asalnya.
- Kunci jalur menolak potong/hapus/duplikat/trim di jalurnya.
- Operasi murni di src/lib/oneSheetProject.ts + tes
  tests/oneSheetProject.test.mjs (16/16).

## Waveform isi penuh + pilihan gaya (28 Des 2026 malam)

- Waveform lane suara bawaan/voice over/musik, panel Audio, dan kartu
  bahan tidak lagi batang garis-garis: bentuk gelombang isi penuh
  gaya Audacity/Premiere (satu SVG per klip dari puncak asli yang
  sama, amplop mengikuti puncak persis tanpa penghalusan).
- Pilihan gaya di toolbar timeline (tersimpan localStorage
  `lemo-one-sheet-wave-style`, default Isi penuh): Isi penuh, Garis
  cermin, Batang, RMS+peak. RMS adalah perkiraan amplop energi dari
  ember puncak (rata-rata bergerak x0,62), bukan RMS sampel asli,
  karena data peaks tersimpan hanya puncak maks.
- Resolusi ember dinaikkan (voice over/suara bawaan maks 1200,
  musik 900, panel Audio 320) karena satu node SVG per klip.

## Waveform gaya Audacity (28 Des 2026 malam)
- Pilihan Waveform baru **Audacity** dan jadi default (pilihan tersimpan
  default lama `isi` otomatis naik ke Audacity; pilihan lain dihormati):
  latar gelap mengikuti tema app, peak biru terang `#8ec9f5`, RMS biru
  tua `#2456a6` di tengah, garis nol, skala dB kiri (0/-6/-12 di posisi
  amplitudo linear benar, cermin atas-bawah). Berlaku semua lane audio,
  panel Audio, kartu bahan (tanpa skala dB). Peaks tetap puncak asli yang
  sama; RMS masih perkiraan amplop energi dari ember puncak.

## Waveform Audacity tanpa angka skala dB (30 Des 2026)
- Angka skala dB (0/-6/-12) dihapus dari semua lane audio, panel
  Audio, dan kartu bahan; komponen LaneDbScale, prop showDbScale,
  AUDACITY_DB_TICKS, dan CSS skala dibuang sekalian biar tidak
  muncul lagi. Gelombang biru dua lapis (peak terang + RMS tua)
  dan garis nol tetap; tepi kiri lane rata bersih, gelombang
  selebar klip.
