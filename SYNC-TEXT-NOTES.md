# Catatan Teks Kinetik Sinkron Suara

## Alur pengguna

1. Di tab Render storyboard afiliasi, pilih voice-over dari file atau buat
   suara narasi AI seperti biasa.
2. Klik **Sinkronkan teks dengan suara**. App menyimpan proyek dulu, lalu
   mentranskripsikan file voice-over yang terdaftar di proyek secara lokal.
3. Panel menampilkan status (model Whisper, kata layar yang cocok, total
   durasi sinkron) dan linimasa per scene. Ada tombol pakai/tidak dan
   hapus sinkron; render tanpa sinkron tetap seperti sebelumnya.
4. Preview menyalakan kata yang sedang "diucapkan" mengikuti jam scene
   (visual saja, tanpa audio). Renderer MP4 melakukan hal yang sama pada
   waktu kata sebenarnya.

## Jalur teknis

- Sidecar `sidecars/clip-pro/cli.py` mendapat perintah `transcribe`:
  faster-whisper `word_timestamps=True`, bahasa Indonesia, beam 5,
  `vad_filter=False` agar jeda ucapan utuh untuk batas scene. Model dari
  `config.yaml` yang sama dengan Potong Jadi Shorts (`base`).
- **Tidak ada unduhan diam-diam**: bila faster-whisper belum terpasang
  (`WHISPER_NOT_INSTALLED`) atau model belum ada di cache
  (`WHISPER_MODEL_NOT_CACHED`), sidecar gagal dengan pesan Indonesia yang
  jelas. Di mesin pengguna model `base` sudah ter-cache dari Potong Jadi
  Shorts. Transkripsi pertama per voice-over butuh beberapa detik
  (CPU int8); hasilnya disimpan, tidak diulang saat render.
- Rust: perintah `transcribe_affiliate_voice_over(projectId)` hanya
  membaca file audio yang terdaftar di database proyek (path tidak pernah
  datang dari frontend), initial prompt diisi nama produk + narasi script
  agar brand lebih mudah terdengar. Lock database dilepas sebelum
  transkripsi berjalan (`spawn_blocking`).
- Pencocokan di `src/lib/textSync.ts`: normalisasi kata (aksen, huruf
  ganda, ph→f, sy→s, kh→k, y→i, q→k) + alignment global
  Needleman-Wunsch dengan skor kemiripan Levenshtein. Kata brand yang
  terdengar mirip (ZEEGY→"ziggy") tetap dapat timing; kata yang tidak
  cocok diinterpolasi di antara tetangganya, tidak pernah hilang. Kata
  layar dipetakan ke timing kata narasi scene-nya.
- Data tersimpan di workflow proyek (`textSync`): sumber
  `whisper|estimate`, id voice-over, model/bahasa, hitungan cocok, dan
  per scene rentang ucapan + kata layar bertiming (detik dari awal file
  voice-over). Validasi Rust membatasi ukuran/rentang dan scene harus ada.
- Batas scene render/preview: scene pertama mulai 0, batas antar scene di
  tengah jeda ucapan (maks 0,35 dtk setelah ucapan selesai), scene
  terakhir berakhir 0,45 dtk setelah kata terakhir, semua digeser offset
  voice-over. Durasi scene storyboard tetap detik bulat untuk editing;
  sinkron menimpanya dengan pecahan detik saat preview/render.
- Renderer (`render-demo.html`, klasik + motion): kata belum diucapkan
  redup, kata aktif kuning + membesar, kata lewat normal; CTA endcard
  juga per kata. Tanpa `syncWords`, perilaku lama persis.
- Sinkron otomatis batal bila voice-over diganti/dihapus/dibuat ulang,
  script/storyboard digenerate ulang, atau narasi/teks layar/durasi scene
  diedit, scene ditambah/dipindah/dihapus. Sinkron basi (id voice-over
  atau urutan scene tidak cocok) diabaikan preview/render.

## Fallback estimasi

Bila Whisper belum siap/gagal, panel menawarkan **Pakai estimasi
proporsional**: kata narasi disebar ke durasi scene storyboard sebanding
panjang kata. Dilabeli "estimasi" di panel, preview, dan data
(`source: "estimate"`, cocok 0) — app tidak mengklaim mendengar suara.

## Tes yang dijalankan (komputer Muse)

- `node --test tests/textSync.test.mjs` — 6 tes lulus: brand ZEEGY
  sejajar ke "ziggy" terdengar, batas scene di jeda, offset voice-over
  menggeser kata, kata tak cocok diinterpolasi, estimasi terlabel,
  sinkron basi diabaikan. Ikut `npm run test:animation`.
- VO dummy sintesis kata dibuat dengan FFmpeg flite (3 kalimat + jeda
  0,7 dtk, total 9,67 dtk). Sidecar `transcribe` di komputer Muse
  menjawab jujur `WHISPER_NOT_INSTALLED` (faster-whisper tidak terpasang
  di sini) dengan JSON + exit 1 — transkripsi Whisper asli **belum**
  terbukti di komputer Muse; buktinya di Windows pengguna yang modelnya
  sudah ter-cache.
- Harness renderer Chromium: frame pada t=1,1 (kata hook aktif),
  t=4,85 (ZEEGY kuning, kata berikutnya redup), t=8,0 (CTA "keranjang"
  aktif) — dilihat sendiri, zona aman bawah tetap kosong.
- Screenshot UI mock Tauri (workflow ZEEGY + sinkron contoh):
  `~/workspace/lemo-ui-screenshots/29-sinkron-final.png` — preview kata
  aktif "Pegal" kuning + panel tab Render dengan linimasa scene.
- `npm run build` lulus; oxlint file baru 0; `py_compile` sidecar lulus.
- Tes Rust `text_sync_moves_scene_boundaries_to_speech_pauses` ditanam
  untuk CI (crate Tauri tidak ter-compile di Linux Muse karena gdk-3.0).

## Batasan jujur

- Perlu faster-whisper + model ter-cache di mesin pengguna (sudah siap
  dari Potong Jadi Shorts; bila belum, jalankan Potong Jadi Shorts sekali
  untuk mengunduh model, atau pakai estimasi).
- Kualitas timing mengikuti model `base`: kata asing/brand bisa meleset,
  pencocokan ke script memperbaikinya sebisa mungkin; hitungan "cocok"
  ditampilkan apa adanya.
- Mode motion mensyaratkan total durasi 10–60 detik (diperluas dari
  15–25 detik setelah sinkron suara 27 detik pengguna ditolak); bila
  voice-over membuat total sinkron di luar rentang itu, render motion
  ditolak dengan pesan Bahasa Indonesia — sesuaikan kecepatan/panjang
  narasi.
- Preview sinkron hanya visual (jam scene berputar), belum memutar audio.
- Compile Rust + render MP4 sinkron di Windows pengguna/CI belum terbukti
  saat catatan ini ditulis.
