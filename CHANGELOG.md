# Changelog

Semua perubahan penting Lemo Studio dicatat di sini.
Format mengikuti Keep a Changelog, versi mengikuti Semantic Versioning.

## [Belum rilis]

### Diubah
- Potong Video bertahap bersih + multi timeline (visualisasi 80
  disetujui user): langkah 1 Potong / 2 Transkrip & Caption / 3 Render
  dengan panel langkah lain tersembunyi. Garis waktu berjalur Video
  utama (filmstrip frame asli + waveform amplitudo asli per bagian,
  cache backend), Teks/Caption, Musik/Suara; tombol + Garis waktu
  menambah jalur Video/Teks/Musik-Suara, klip per jalur diatur
  posisi/trim/teks/volume. Zoom in/out + Pas layar + geser, penggaris
  klik-lompat, langkah per frame, timecode presisi, playhead menembus
  semua jalur. Render multi jalur: overlay video + teks + musik
  dicampur + caption terbakar, masuk Hasil Produksi.

### Ditambah
- Potong Video + Transkrip + Caption (visualisasi 76 disetujui user):
  halaman editor potong dasar — Masukkan Video picker multi-file +
  seret & letakkan, tambah klip, garis waktu bagian, potong di
  playhead, hapus/duplikat/urungkan/geser urutan, trim, kecepatan
  0,25–4×, volume, transisi antar bagian, pratinjau 9:16. Langkah 2A
  Transkrip otomatis: Whisper lokal mendengar audio gabungan garis
  waktu hasil potongan (bukan file asli), progress jujur, baris edit
  sambil dengar + Perbaiki dengan AI, transkrip basi ditandai bila
  garis waktu berubah. Langkah 2B model caption + animasi teks +
  animasi kotak + posisi aman. Render sekali jadi MP4 caption
  terbakar (atau tanpa caption) langsung masuk Hasil Produksi folder
  pilihan dengan nama file otomatis judul-potong-video-durasi-
  tanggal-jam.mp4, manifest, thumbnail, deskripsi cuplikan transkrip.

### Ditambah
- Hasil Produksi (visualisasi 70 disetujui user, tanpa akun/antrean):
  pengaturan folder hasil produksi (mis. F:\Lemo Hasil Produksi) dengan
  pindah hasil lama tanpa menimpa, nama file otomatis
  produk-platform-durasi-tanggal-jam.mp4, halaman Hasil Produksi grup
  per proyek dengan waktu dibuat, thumbnail frame, status
  sudah/belum diposting, deskripsi + hashtag dari brief & script AI
  awal tersimpan per video/platform (salin deskripsi/hashtag/semua,
  edit simpan), Bersihkan sisa render yang aman vs Hapus video dengan
  konfirmasi nama file persis. Render lama tetap terbaca.

### Ditambah
- Multi API key Gemini + Groq cadangan teks (visualisasi 65 disetujui
  user): daftar key tambah/hapus/tes, status aktif/siaga/habis
  kuota/bermasalah, rotasi otomatis dengan cooldown, migrasi key lama
  jadi Key 1, key tersamar tersimpan lokal. Batas Gemini per project:
  key dalam project yang sama berbagi kuota, multi-key cadangan key
  bermasalah, bukan penambah kuota. Groq JSON mode + validasi lokal,
  default openai/gpt-oss-120b. Urutan Gemini rotasi -> Groq ->
  generator lokal; suara AI ikut rotasi Gemini, baca foto tetap Gemini.

### Diubah
- Batas durasi mode motion diperluas 15–25 menjadi 10–60 detik
  (frontend + Rust konsisten, renderer tidak mengunci durasi): sinkron
  suara 27 detik tidak lagi ditolak render. Peringatan storyboard kini
  memakai durasi efektif sinkron suara dan pesan error Bahasa Indonesia
  menyebut durasi sekarang. Mode Klasik dan proyek lama tidak berubah.
- Panel segmen video afiliasi dirapatkan (visualisasi 62/63 disetujui
  user): kartu segmen/platform 40px satu baris nama, gap/padding 8px,
  baris profil Shopee 36px, kartu dimensi berikutnya 36px. Teks
  pendukung disembunyikan di ikon ? dengan tooltip hover/fokus yang
  diratakan kiri/tengah/kanan agar tidak kepotong tepi panel; keadaan
  terpilih tetap border oranye + centang. Fungsi segmen, custom profil,
  dan render tidak berubah.
- Saklar kecil Pakai model caption / Pakai animasi teks (visualisasi 49
  disetujui user): saklar 34x19 sebaris judul MODEL CAPTION dan ANIMASI
  TEKS, ringkasan kombinasi satu baris (Model saja · Animasi saja ·
  Keduanya · Polos), galeri terkait meredup/nonaktif saat saklar mati,
  pratinjau frame mengikuti kombinasi. Render MP4 mengikuti saklar:
  model saja = gaya preset, animasi saja = gerakan dengan gaya polos
  (Poppins ExtraBold putih outline hitam, 3 kata/baris), keduanya =
  gaya + gerakan terbakar jadi satu (animasi teks kini ikut render,
  mis. Kata Kotak Merah + Mesin Tik diketik per kata mengikuti timing
  kata), polos = caption polos. Ekspor .ass mengikuti kombinasi yang
  sama; posisi manual/safe zone tetap.
- Panel Posisi caption dibagi dua baris (permintaan user): baris 1
  judul Posisi + tombol Aman + perataan lega, baris 2 Geser X/Y/Skala
  dengan slider panjang dan kotak angka besar. Tidak lagi dijejalkan
  satu baris kecil.
- Halaman Caption mini (visualisasi disetujui user): kartu model
  caption jadi strip chip 56px, 12 preset dalam 2 baris padat (gaya
  warna tetap kebaca, detail di tooltip), posisi caption satu baris
  ringkas, dan chip animasi teks 64px tepat di bawahnya menampilkan
  demo animasi bergerak masing-masing (15 preset, fase digeser per
  chip, hormati prefers-reduced-motion). Pengaturan render .ass
  dilipat di bawah galeri; alur video/transkrip/render/ekspor tidak
  berubah. Model + posisi + animasi muat satu layar.

### Ditambah
- Segmen Facebook Reels (visualisasi 59, revisi zona bawah 60 disetujui
  user): platform Sosmed keempat 9:16 1080x1920, zona bawah diperluas
  32% (caption + nama halaman), rel kanan reaksi 14%, teks/CTA selesai
  di atas garis 68%, CTA "Klik link-nya ya!" (link/kirim pesan). Ikut
  pilihan segmen, tab pratinjau storyboard, prompt CTA Gemini, dan
  render Keduanya (Shopee + Facebook Reels) sesuai arsitektur segmen.
- Editor Custom profil Shopee (visualisasi 57 disetujui user): profil
  bawaan tetap terkunci dan tidak tertimpa; tombol Custom profil
  membuka editor Profil Shopee saya (safe zone bawah/rel kanan/tab
  atas, foto posisi X/mulai atas/lebar, garis akhir teks, posisi blok
  teks, teks CTA) dengan pratinjau 9:16, peringatan bila garis teks
  melewati zona keranjang, Kembalikan ke bawaan, Batal, dan Simpan
  sebagai profil saya. Profil tersimpan persisten di perangkat +
  snapshot workflow proyek; render Shopee/Keduanya mengikuti profil
  saya bila dipilih, validasi rentang di frontend, Rust, dan renderer.
- Segmen afiliasi tahap 1 (visualisasi 54/55 disetujui user): pilihan
  awal proyek Shopee Video / Sosial Media / Keduanya. Profil Shopee
  terkunci (1080x1920, zona bawah 35%, rel kanan 14%, tab atas 8%, teks
  di atas 65%, foto varian C, CTA keranjang kiri bawah) dan tidak bisa
  digeser slider/mode custom. Sosmed 9:16 untuk TikTok, Instagram Reels,
  YouTube Shorts dengan zona aman + CTA per platform; Keduanya me-render
  dua versi berurutan dari proyek yang sama. Dimensi Feed 4:5/1:1 dan
  YouTube 16:9 tampil nonaktif berlabel tahap berikutnya. Prompt AI
  sadar segmen agar CTA tidak bocor antar platform.
- 6 model caption baru (total 18 chip mini): Stiker Putih, Kotak Kaca
  transparan, Stabilo Lime, Neon Pink, Bayangan Pop, Outline Komik —
  semua font bundel yang sudah ada. Animasi Kotak hidup di belakang
  teks (chip Sorotan Berjalan lompat per kata + jejak memudar, Kotak
  Berdenyut, Sapuan Masuk, Kotak Memanjang, Kotak Diam) dengan demo
  bergerak dan pratinjau frame mengikuti; kombinasi bawaan sorotan
  untuk model berkotak kata, sapuan untuk model baris, berdenyut
  untuk neon/hook, memanjang otomatis saat Mesin Tik. Render MP4 dan
  ekspor .ass mengikuti pilihan kotak.
- Caption alur baru 4 langkah: 1 Masukkan Video ready (info
  durasi/resolusi/FPS/audio), 2 Transkrip & Perbaiki (Whisper per
  segmen+kata, editor klik lompat, Perbaiki dengan AI review
  sebelum–sesudah, segmen manual untuk video tanpa suara), 3 Pilih
  Model Caption (galeri 12 preset, pratinjau nempel frame video,
  panduan safe zone), 4 Render MP4 caption terbakar (audio asli
  dipertahankan, progress, Buka Folder Output) plus ekspor .ass/.srt
  sampingan. Penempatan teks caption manual: seret di pratinjau ke
  mana saja + slider X/Y presisi, perataan kiri/tengah/kanan, skala
  50–250%; default aman X45/Y58 di atas garis 65%, peringatan bila
  masuk zona keranjang.
- Potong Jadi Shorts alur transkrip dulu: 1 Transkrip Audio (Whisper
  per segmen+kata, tersimpan bisa dilanjut), 2 Perbaiki Teks sambil
  mendengarkan (pemutar nempel, kecepatan 0,5–1,25×, ulang segmen,
  segmen/kata aktif menyala, klik lompat, edit sambil audio jalan,
  fallback audio ekstrak FFmpeg dilabeli) plus tombol Perbaiki dengan
  AI (Gemini batch segmen, diff merah/hijau, terima/tolak/urungkan,
  tidak pernah otomatis, timestamp tidak diubah), 3 Analisis Momen
  Menarik dari teks terkoreksi (skor+alasan kata kunci, centang
  pilihan) lalu Buat Klip memakai teks koreksi untuk subtitle/hook.
  Cara lama sekali-klik tetap ada.
- Pra-Produksi jadi hub persiapan: alur 1 Pilih gaya → 2 Siapkan bahan
  → 3 Brief & checklist → 4 Bikin Video Afiliasi, kartu Mode Video
  Saya, Unduh File, Konverter, Brief & Checklist Proyek, Skill Preset
  Aktif (dibaca dari preset tersimpan, jujur bila belum dipilih), Aset
  Terakhir, Target Posting, dan CTA besar Bikin Video Afiliasi. Kartu
  menaut ke halaman aslinya; formulir rencana lama tidak lagi jadi
  wajah utama tetapi tetap bisa dibuka dari kartu brief dan data
  localStorage lama tidak dihapus.
- Halaman **Mode Video Saya** terpisah dari alur produksi, di grup menu
  Pra-Produksi (route `/pra-produksi/mode-video`): galeri 21 mode bawaan
  plus mode custom (badge Custom, Edit/Duplikat/Hapus di kartu), tombol
  Buat Mode Sendiri, editor komponen lengkap dengan pratinjau besar
  sticky + panduan zona aman (tab atas 8%, rel kanan 14%, kartu produk
  bawah 35%), aksi Simpan Mode/Duplikat/Hapus. Storyboard sekarang
  galeri ringkas pilih mode saja plus tautan "Kelola mode di
  Pra-Produksi"; pustaka custom localStorage yang sama sehingga mode
  lama tidak hilang dan snapshot mode di proyek tetap render. Sidebar
  mode sederhana: grup PRA-PRODUKSI berisi Pra-Produksi, Mode Video
  Saya, Unduh File, dan Konverter (grup ALAT dihapus; route/fitur
  Unduh File dan Konverter tidak berubah).
- Teks kinetik sinkron suara di storyboard afiliasi: panel "Sinkronkan
  teks dengan suara" di tab Render mentranskripsikan voice-over word-level
  secara lokal memakai Whisper mesin Potong Jadi Shorts (faster-whisper,
  tanpa unduh model diam-diam), mencocokkan kata ke narasi scene/script
  (termasuk ejaan brand seperti ZEEGY yang terdengar "ziggy"), menyimpan
  timing kata di workflow proyek; preview + renderer menyalakan kata yang
  sedang diucapkan (kata berikutnya redup) dan batas scene mengikuti jeda
  ucapan dengan durasi pecahan detik. Bila Whisper belum siap/gagal, error
  bahasa Indonesia jelas dan tersedia fallback estimasi proporsional yang
  dilabeli jujur; render tanpa sinkron tidak berubah. Sinkron batal
  otomatis bila voice-over/script/storyboard diganti.
- Preview/render storyboard: teks pendukung kecil yang dobel dengan judul
  kinetik dihilangkan; foto produk diam (tanpa zoom/pan, termasuk nilai
  cameraMovement lama) dan transisi antar gambar/scene benar-benar jalan
  di preview (layer masuk/keluar) + renderer klasik/motion mengikuti
  pilihan transisi scene; slider Ukuran foto 55–110% (default 100%,
  pilihan user dari visualisasi perbandingan) di Preview, tersimpan di workflow proyek dan
  dihormati renderer, foto tampil sebagai kartu sudut membulat +
  bayangan lembut dengan napas ke teks kinetik di atas garis 65%.
- Preview storyboard: foto produk utuh di tengah-atas (contain + latar
  blur, opsi crop per scene), teks kinetik per kata beranimasi, panduan
  zona aman di preview + renderer (bawah 35% kartu produk Shopee/TikTok,
  rel tombol kanan 14% dari 45% ke bawah, tab atas 8%; teks penting
  selesai di atas garis 65%), preset animasi teks Kinetik (ke-15).
- Mode video custom: buat/edit/hapus mode sendiri di galeri Mode Video —
  semua komponen editable (gradien+arah, pola+opacity/ukuran/kecepatan,
  produk/bingkai/bayangan, badge teks+warna+posisi, judul warna/ukuran/
  ketebalan/perataan/rotasi, teks pendukung, CTA/panah/confetti/progress,
  gaya masuk/animasi teks/transisi + kecepatannya), pratinjau langsung,
  tersimpan di perangkat + snapshot definisi di proyek, renderer
  benar-benar memakainya (validasi frontend/Rust/renderer).
- Penempatan teks bebas: posisi X/Y % via drag pratinjau + slider/angka,
  perataan, skala, rotasi — di judul mode custom dan teks scene Animasi
  Produk (ASS \\pos), preset atas/tengah/bawah tetap ada.
- Galeri visual Mode Video di storyboard afiliasi: 21 mode (Klasik + 20
  motion graphic) sebagai kartu contoh 9:16 dengan warna/pola asli
  renderer + pratinjau besar mode terpilih, menggantikan dropdown nama.
- Animasi Produk: video vertikal 1080×1920 dari foto produk afiliasi —
  animasi foto 2D per scene (zoom Ken Burns, geser 4 arah, putar pelan,
  diam), transisi antar foto, teks animasi terbakar otomatis, audio
  musik/VO opsional, preset cepat Hook → Keunggulan → CTA.
- Animasi teks diperluas dari 6 ke 14 preset (Fade Halus, Geser dari
  Kiri/Kanan, Turun dari Atas, Goyang, Berdenyut, Muncul per Kata,
  Garis Bawah Tumbuh) + render linimasa banyak teks satu dokumen ASS.
- Hapus proyek: tombol hapus per proyek di daftar Affiliate dan Proyek
  Saya dengan konfirmasi; data terkait (workflow, foto, audio,
  spesifikasi, job generasi) dan folder aset proyek ikut terhapus.
- Dokumen proses pengembangan profesional (`docs/PROSES-PENGEMBANGAN.md`).
- Konverter: input aac/flac/opus/wma/aiff/avi dan output aac.
- Animasi teks 6 preset, Sambung Klip + transisi, Pra-Produksi,
  Unduh File multi-platform (yt-dlp) + cek/update yt-dlp, Konverter
  image/audio/video.
- Mode sederhana: beranda 3 alur, sidebar ringkas bahasa Indonesia.
- File picker + bahasa Indonesia untuk Clipper dan Audio.
- Modul gabungan: Captions (galeri model), Audio, Clipper, Skills/Rules
  sebagai preset visual, di atas fondasi Lemo Studio.

### Diperbaiki
- Preview/render storyboard sesuai visualisasi yang disetujui user:
  default ukuran foto 100% (slider tetap 55–110%; proyek yang sudah
  mengatur sendiri tidak ditimpa, 0/belum diatur -> 100, konsisten
  frontend/Rust/renderer), nomor scene ("02 / 05") dihapus dari
  preview (renderer memang tidak menggambarnya), teks kinetik rata
  tengah di area aman kiri 6% / kanan 16% (pusat 45%) di preview +
  renderer klasik/motion, selesai di atas garis 65% dan aman rel kanan.
- Zona aman afiliasi diterapkan ke semua jalur teks (bukan cuma
  storyboard): posisi "Bawah (aman)" Animasi Produk + bawaan animasi
  teks Caption pindah dari Y 78% ke 58% (teks selesai di atas garis
  65%, 35% terbawah kosong untuk kartu produk Shopee/TikTok), panduan
  zona samar di pratinjau Animasi Produk, lebar teks pratinjau dibatasi
  agar tidak menembus rel tombol kanan 14%, dan 12 preset caption
  kata-per-kata marginnya disesuaikan (margin_v 450→700, margin_lr
  80→160) supaya caption tidak ketutup kartu produk.
- Versi plugin dialog Tauri disinkronkan (Rust 2.8.4 = frontend 2.8.4).
- Sidecar Audio/Clipper ikut bundle installer, error audio rapi,
  pencarian Python di Windows diperbaiki.
- Teks literal `\u2014` di halaman Affiliate.
- Varian C foto produk (pilihan user): kartu foto mulai 8,5% dari atas,
  lebar 78% frame pada slider 100% (slider tetap relatif 55–110%),
  preview + renderer klasik/motion konsisten; teks kinetik panjang
  otomatis diperkecil agar selesai di atas garis 65%.
