# Potong Video + Transkrip + Caption

Visualisasi 76 disetujui user. Halaman `/potong-video` (menu sederhana +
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
- Pratinjau tidak menampilkan transisi antar bagian (tampil saat
  render) dan crop-fill pratinjau memakai object-fit cover.
- Gelombang suara adalah penanda posisi dengar dari kepadatan baris
  transkrip, bukan waveform amplitudo asli.
- Garis waktu tidak tersimpan persisten; tutup halaman = mulai lagi.
  Hasil render tersimpan di Hasil Produksi.
- Output selalu vertikal 1080×1920; dimensi lain belum ada.
- FFmpeg/ffprobe eksternal belum dibundel (sama seperti fitur lain).
