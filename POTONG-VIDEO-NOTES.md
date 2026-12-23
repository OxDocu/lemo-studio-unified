# Potong Video + Transkrip + Caption

Visualisasi 80 disetujui user (bertahap bersih multi timeline, lanjutan
76/78/79). Halaman tidak lagi rame: langkah 1 Potong saja, langkah 2
Transkrip & Caption, langkah 3 Render — panel langkah lain tersembunyi,
tab langkah bisa diklik, ada tombol Lanjut/Kembali.

## Multi timeline (visualisasi 80)

- Garis waktu berjalur: **Video utama** (filmstrip thumbnail frame asli
  + waveform amplitudo asli per bagian), **Teks / Caption** (blok
  transkrip sejajar waktu + klip teks manual), **Musik / Suara**
  (waveform asli, volume bawaan 18%). Tombol **+ Garis waktu** menambah
  jalur Video/Teks/Musik-Suara baru; tiap jalur diisi klip sendiri
  (+ Video / + Teks di playhead / + Musik), klip bisa dipilih lalu
  diatur posisi mulai, trim/durasi, teks, volume, hapus.
- **Zoom presisi**: zoom in/out 1–8× + slider, Pas layar, geser
  (scroll) garis waktu, penggaris waktu klik-untuk-lompat, tombol
  frame ◀/▶ (1/30 dtk), timecode mm:ss.cs, playhead oranye menembus
  semua jalur sinkron pratinjau.
- Filmstrip/waveform: perintah `potong_clip_assets` — backend FFmpeg
  mengambil 4–24 frame tersebar + 240 puncak amplitudo PCM asli,
  di-cache per file (path+ukuran+mtime) di temp; gagal ambil aset =
  garis waktu tetap jalan tanpa thumbnail. Waveform panel transkrip
  kini juga dari peaks asli, bukan penanda kepadatan.
- Render multi jalur (`render_timeline_mp4_extras`): overlay video
  tambahan full-frame pada rentang waktunya (+ audionya dicampur),
  teks drawtext kotak di atas, musik `adelay` + `amix normalize=0`,
  kanvas diperpanjang (tpad/apad) bila jalur tambahan melewati akhir
  utama; caption terbakar tetap langkah render yang sama, hasil masuk
  Hasil Produksi. Pratinjau: teks jalur tampil overlay; video overlay
  dan musik baru tampil/terdengar saat render (dilabeli di UI).

## Bukti tes multi timeline

- Unit Rust harness modul persis: **8/8** (2 baru: graph overlay+
  drawtext escape+musik amix, peaks PCM). Unit frontend
  `test:animation` **60/60** (1 baru multi timeline).
- Render dummy nyata: utama teal 6 dtk + overlay oranye 2–5 dtk +
  teks "Promo hari ini" 1–3 dtk + musik 0–7 dtk vol 18% → MP4
  **1080×1920 30fps h264+aac 7,03 dtk** (ffprobe); frame 1,5 dtk
  teks di atas teal, frame 3 dtk overlay oranye + teks, keduanya
  dilihat sendiri. Aset dummy: 4 frame filmstrip + 240 peaks,
  panggilan kedua dari cache.
- Screenshot final `81-multi-final.png` build asli + mock Tauri:
  langkah 1 bersih (transkrip/render tersembunyi terverifikasi),
  3 jalur, 24 thumbnail filmstrip, 136 bar waveform, overflow X 0;
  klik langkah 2/3 menampilkan panelnya. Sudah dilihat sendiri.

 Halaman `/potong-video` (menu sederhana +
lanjutan): editor potong dasar pengganti CapCut untuk kebutuhan user,
sekalian caption sebelum render, hasil masuk Hasil Produksi.

## Alur

1. **Potong** — Masukkan Video (picker multi-file) atau seret & letakkan
   file dari Explorer (event drag-drop Tauri, path asli). Tambah klip,
   garis waktu bagian, **Potong di sini** di playhead, hapus bagian,
   duplikat, urungkan (riwayat 50 langkah), geser urutan, trim
   mulai/selesai, kecepatan 0,25–4×, volume 0–200%, transisi antar
   bagian (potong langsung/fade/slide/zoom/whip/glitch/blur + durasi).
   Pratinjau 9:16 memutar bagian demi bagian mengikuti trim/kecepatan;
   transisi baru tampil saat render (dilabeli di UI). File pilihan
   pengguna dibuka izin asset-protocol-nya per file supaya pratinjau
   bisa diputar (`allow_preview_file`).
2. **2A Transkrip** — tombol Transkrip otomatis: backend merender
   **audio gabungan garis waktu hasil potongan** (WAV 16 kHz mono
   sementara, termasuk trim/kecepatan/volume/transisi), lalu Whisper
   lokal sidecar yang sama (`clipper_transcribe`) mendengar file itu.
   Timing kata mengikuti potongan, bukan file asli. Progress jujur:
   persen nyata saat menyiapkan audio, fase Whisper tanpa persen palsu
   (indeterminate + detik berjalan). Status Whisper dari
   `clipper_probe`. Baris transkrip: klik = lompat + putar suara hasil
   potongan, kata aktif disorot, edit sambil dengar, kecepatan dengar,
   ulangi baris, **Perbaiki dengan AI** pola yang sama (usulan diff,
   terima/tolak per baris/semua, timestamp tidak bergerak). Garis
   waktu berubah setelah transkrip = transkrip ditandai basi dan
   render caption ditolak sampai transkrip ulang.
3. **2B Model caption** — chip model caption (18 preset backend),
   chip animasi teks bergerak, animasi kotak, saklar pakai
   model/animasi, posisi X/Y aman (bawaan 45/58, peringatan bila
   Y > 65 zona keranjang), skala, perataan. Overlay pratinjau
   mengikuti model + kata aktif.
4. **Render** — sekali render: garis waktu → MP4 vertikal 1080×1920
   30fps (`video_editor.rs`, crop-fill, xfade/acrossfade), lalu caption
   dibakar ke file final (`captions::render_caption_video_inner`,
   model+animasi+kotak+posisi). Ada juga Render tanpa caption.
   Hasil langsung masuk **Hasil Produksi** folder pilihan pengguna:
   nama `judul-potong-video-durasi-tanggal-jam.mp4`, manifest
   `render-result.json`, thumbnail frame, deskripsi dari cuplikan
   transkrip, hashtag dari judul, status belum diposting. Folder
   render pola `root/<id-negatif-unik>/render-<ts>-potong-video/`
   supaya dikenali pemindai Hasil Produksi dan grupnya per judul.
   Render gagal = folder hasil setengah jadi dibersihkan.

## Backend

- `src-tauri/src/video_editor.rs` — modul murni tanpa Tauri:
  `EditorSegment`, validasi, filtergraph trim/setpts/atempo/volume +
  xfade/concat, `render_timeline_mp4`, `render_timeline_audio`
  (graph audio-only, tanpa filter video tak terhubung), progress dari
  `time=` FFmpeg. FFmpeg/ffprobe env `LEMO_FFMPEG`/`LEMO_FFPROBE` lalu
  PATH, error Bahasa Indonesia.
- Perintah di `lib.rs`: `potong_probe_video`,
  `potong_prepare_transcript_audio`, `potong_render_video`; progress
  event `potong-render-progress` {phase, percent}.
- Frontend: `src/pages/VideoEditorPage.tsx` + `videoEditor.css`
  (kontrol 38px, teks 13,5–14px), `src/lib/videoEditor.ts`,
  `src/lib/videoEditorTimeline.ts` (helper murni + unit test),
  `pickFiles` multi-file di `filePicker.ts`.

## Bukti tes (komputer Muse)

- Unit Rust modul (harness cargo, modul persis yang sama): **6/6**
  (durasi efektif/overlap, graph trim/speed/volume/offset, satu
  bagian + concat, atempo rantai, validasi, graph audio-only).
  Tes graph audio-only lahir dari bug nyata: graph WAV awal ikut
  membawa filter video tak terhubung dan FFmpeg menolaknya.
- Render dummy nyata: 2 klip (720×1280 + 1280×720 landscape),
  bagian 1 trim 1–5 dtk @2× volume 50% fade 0,5 → bagian 2 0–4 dtk.
  MP4 hasil **1080×1920 30fps h264+aac 5,500 dtk** (ffprobe), WAV
  transkrip **16 kHz mono pcm_s16le 5,499 dtk**. Caption Stabilo Lime
  + Pop + Sorotan Berjalan dibakar (ASS caption-core + libass +
  font bundel): MP4 final 5,500 dtk, frame dilihat sendiri — caption
  di atas garis 65%, kotak sorotan di kata aktif, timestamp sumber
  membuktikan trim+kecepatan bekerja.
- Frontend: `test:animation` **59/59** (4 baru timeline), build lulus,
  oxlint file baru 0. Screenshot final
  `77-potong-final.png` dari build asli + mock Tauri (2 bagian,
  3 baris transkrip, 18 chip, overflow X 0), sudah dilihat sendiri.
- `lib.rs` + `video_editor.rs` parse OK (syn, 248 + 41 item);
  tabrakan nama `default_true` ditemukan dan dibuang saat audit.

## Batasan jujur

- Crate Tauri penuh tidak bisa compile di VM ini (gdk-3.0 absen):
  compile Rust + drag-drop + pratinjau asset-protocol + render ke
  folder F: menunggu CI/Windows user. Whisper asli juga menunggu
  Windows user (model base ter-cache di sana; di sini sidecar tidak
  terpasang).
- Pratinjau tidak menampilkan transisi antar bagian, video overlay,
  dan musik jalur tambahan (tampil/terdengar saat render); teks jalur
  tampil overlay. Crop-fill pratinjau memakai object-fit cover.
- Overlay video tambahan selalu full-frame (belum ada posisi/ukuran/
  transparansi), teks jalur satu gaya kotak di atas (belum ada pilihan
  font/posisi), klip jalur belum bisa diseret langsung (atur posisi
  lewat kolom detik), jalur belum bisa dihapus/diganti nama.
- Garis waktu tidak tersimpan persisten; tutup halaman = mulai lagi.
  Hasil render tersimpan di Hasil Produksi.
- Output selalu vertikal 1080×1920; dimensi lain belum ada.
- FFmpeg/ffprobe eksternal belum dibundel (sama seperti fitur lain).

## Editor simpel pola CapCut (23 Des 2026)
Keluhan user: tombol/menu kebanyakan, potong ribet. Layar langkah 1 sekarang: header ringkas langkah 1 Potong 2 Caption 3 Render, preview 9:16 atas tengah, timeline filmstrip+waveform lebar penuh dengan ruler/playhead merah, klip terpilih bingkai oranye + pegangan trim geser di kedua ujung, toolbar bawah hanya Potong/Hapus/Duplikat/Urungkan/Lainnya + zoom slider. Transisi/kecepatan/volume/trim angka/geser klip/frame-step/jalur teks-musik-video masuk panel Lainnya. Fungsi transkrip caption dan render Hasil Produksi tidak diubah.

## Transport standar (23 Des 2026, visualisasi 87 disetujui)
Di bawah preview/di atas timeline: panel waktu berjalan/total + empat tombol berlabel Ke awal, Putar/Jeda (oranye), Berhenti, Ke akhir. Tanpa klip sebelumnya/berikutnya (ditolak user). Ke awal = playhead 0 + pilih klip pertama; Berhenti = jeda + balik awal; Ke akhir = jeda + playhead di akhir + pilih klip terakhir (frame terakhir ditahan, tidak melewati akhir sumber); Putar dari akhir mulai lagi dari awal. Spasi = putar/jeda di langkah Potong (tidak saat mengetik di kolom).

## Jalur audio terpisah (23 Des 2026, visualisasi 89 disetujui)
Timeline berlabel **Video** (filmstrip), **Suara bawaan** (waveform biru
terpisah, tombol Bisu + Volume di kiri jalur; klik jalur membuka panel
Bisu / Hapus suara / slider Volume 0–100%, pulihkan tersedia),
**Voice Over** (waveform hijau, muncul bila ada klip), **Musik**
(muncul bila ada klip, volume bawaan 18%). Toolbar tambah
**+ Voice Over** (rekam mic langsung via MediaRecorder sambil video
diputar, disimpan command `potong_save_voice_recording` ke file
sementara, atau pilih file WAV/MP3/M4A/AAC) dan **+ Musik**; klip
masuk di posisi playhead, klik klip membuka kontrol volume/trim/hapus
di Lainnya. Render mix: suara bawaan x gain jalur (bisu/hapus = 0)
+ voice over + musik (`adelay`+`amix normalize=0`). Transkrip:
bila ada voice over, Whisper mendengar VO saja pada posisinya
(musik/suara bawaan tidak ikut); tanpa VO, suara bawaan hasil
potongan dengan gain jalur. Tanda tangan transkrip ikut berubah saat
suara bawaan/VO berubah. Pratinjau transport memutar mix: video
(volume x gain) + elemen audio VO/musik sinkron playhead.
Bukti: unit frontend timeline 6/6, unit Rust modul 9/9, render dummy
nyata native 440Hz vol 35% + VO 880Hz + musik 220Hz (FFT ketiganya
ada; native dihapus 440Hz hilang; WAV transkrip hanya 880Hz dan
hening sebelum VO), build hijau, screenshot app asli mock Tauri
`90-potong-jalur-audio-asli.png` (4 jalur, panel volume 35%,
overflow X 0). Batasan: izin mic + compile Tauri penuh menunggu
Windows user (gdk-3.0 absen di VM ini).

## Volume nempel jalur (23 Des 2026, visualisasi 91 disetujui)
Panel melayang Suara bawaan kanan atas dihapus (keluhan user: menu
volume ngambang makan tempat). Kontrol nempel di kiri jalur Suara
bawaan: label + ikon tong sampah Hapus suara (jadi ikon pulihkan
setelah dihapus), tombol Bisu/Bunyikan, slider Volume kecil + persen.
Timeline lebih tinggi mengisi ruang bekas panel (jalur Video 112px,
Suara bawaan 92px, label jalur 150px). Fungsi bisu/hapus/pulihkan/
volume dan mix render tidak berubah.

## Playhead mudah diseret (23 Des 2026, visualisasi 93 disetujui)
Keluhan user: garis potong merah susah dikendalikan pakai mouse.
Sekarang pegangan pill oranye-merah besar (34x24px, titik grip +
segitiga penunjuk) di atas garis merah, area seret tak terlihat
lebar 28px sepanjang garis, tooltip waktu `00:12,0` saat diseret,
ruler bisa diklik lompat sekaligus diseret, panah kiri/kanan
geser 1 frame dan Shift+panah 1 detik (keterangan `← → 1 frame`
di panel transport; tidak jalan saat mengetik/slider). Seret saat
memutar: jeda selama seret lalu lanjut putar. Preview ikut seek
saat seret, termasuk pindah bagian; zoom besar dekat tepi area
gulir garis waktu ikut bergeser. Bukti: build hijau, unit timeline
7/7 (baru: playheadTimeFromX clamp + formatScrubTime), tes drag
otomatis app asli mock Tauri klip 27 dtk (klik ruler 00:12, seret
pegangan ke 00:20 tooltip 00:20,2, area seret 28px, panah +
Shift+panah jalan, overflow X 0), screenshot
`94-playhead-seret-asli.png`. Rasa seret di Windows user menunggu
git pull.

## Caption ringkas (23 Desember 2026)
Langkah Caption jadi satu panel: daftar baris transkrip edit, tombol Perbaiki teks,
model caption satu baris geser, animasi teks + posisi caption masuk Lainnya,
peringatan API key teks kecil. Panel instruksi 1-2-3 dan 2A/2B dihapus.

## Caption dikembalikan semula + edit lebar (23 Des 2026)
- Tampilan langkah Caption ringkas dibatalkan atas permintaan pengguna: panel 2A Transkrip (kartu alur 1-2-3, waveform, baris audio kecepatan/ulangi) dan 2B Model caption (grid model, saklar Pakai model/animasi, animasi teks, posisi/skala/perataan tampil) kembali seperti sebelum batch ringkas.
- Satu-satunya perubahan baru: edit baris transkrip memakai textarea selebar penuh panel di bawah baris, tombol Simpan/Batal di bawah kanan.
- Batch Audio buang hening pendek tidak diubah.

## Prev/next baris transkrip (23 Des 2026)
- Tombol Sebelumnya/Berikutnya mengapit tombol Putar di baris audio transkrip: klik lompat + putar baris sebelum/sesudah baris aktif, nonaktif di ujung. Tampilan lain tidak diubah.
