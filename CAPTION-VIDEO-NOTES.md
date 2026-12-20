# Caption alur video — catatan

Alur: video ready → transkrip Whisper + perbaiki (AI betulkan review
sebelum–sesudah, segmen manual fallback) → pilih model caption 12
preset → render MP4 caption terbakar (FFmpeg libass, audio asli
dipertahankan, progress event `caption-render-progress`) + ekspor
.ass/.srt sampingan.

Penempatan manual: drag di pratinjau + slider X/Y, perataan
kiri/tengah/kanan (ASS an4/an5/an6), skala 50–250%. Default aman
X45/Y58 (di atas garis 65% zona kartu produk); peringatan bila Y>65.
`xPercent` = titik jangkar sesuai perataan, `yPercent` = tengah
vertikal teks; render ASS menghormati posisi bebas persis.

Bukti: caption-core 137 tes; burn-in nyata dummy 540x960 posisi
x25/y70/kiri/skala150 terverifikasi ffprobe + frame; build frontend
lulus; unit ekspor SRT/words-json 5/5 (total test:animation 37/37).

Batasan: compile Tauri asli menunggu CI/Windows; FFmpeg/ffprobe
eksternal; hanya stream audio pertama dipertahankan; animasi teks
galeri belum ikut terbakar ke MP4 (interface render tanpa field itu);
segmen/penempatan tidak dipersist; transkrip Whisper asli bukti di
Windows user (model base ter-cache).

Caption mini (visualisasi 44-animasi-bergerak disetujui user): kartu
model strip chip 56px 6 kolom x 2 baris (nama 8,5px, detail kategori/
font/kata-per-baris di tooltip), posisi caption satu baris (Posisi ·
Aman · Geser X/Y · Skala · perataan ikon), galeri animasi teks pindah
ke panel langkah 3 sebagai chip 64px 5 kolom x 3 baris yang memutar
demo gerakannya sendiri (CSS loop + tick JS untuk mesin tik/sorot/per
kata/kinetik, fase digeser -0,37 dtk per chip, jarak gerak diperkecil
untuk chip, prefers-reduced-motion dihormati). Kontrol render .ass
(teks/waktu/kanvas) dilipat dalam <details>; panggung besar animasi
dihapus, ringkasan terpilih tetap tampil. Teks demo chip = 2 kata
pertama teks animasi; default teks animasi diselaraskan ke contoh
caption "pegal pegangin HP terus?".

Bukti: build lulus, oxlint 2 file berubah 0; screenshot mock Tauri
1400x900 terukur DOM 12 kartu 56px/2 baris, 15 chip 64px/3 baris,
panel langkah 3 setinggi 701px (< viewport 900), baris posisi 55px
tanpa overflow horizontal; dua frame 0,9 dtk berselang md5 berbeda
(animasi benar-benar jalan).

Saklar model/animasi (visualisasi 49-saklar-kecil disetujui user):
saklar kecil 34x19 sebaris judul MODEL CAPTION dan ANIMASI TEKS,
ringkasan kombinasi satu baris, galeri terkait meredup + nonaktif saat
saklar mati, pratinjau frame mengikuti kombinasi (termasuk teks
bertahap mesin tik/per kata/kinetik/sorot mengikuti progres segmen
atau siklus contoh). Render MP4 + ekspor .ass mengikuti kombinasi:
model saja, animasi saja (gaya polos plain_caption_preset: Poppins
ExtraBold putih outline hitam 3 kata/baris), keduanya (animasi teks
dibakar per grup caption di atas gaya model; preset kata-per-kata +
Mesin Tik = diketik per kata mengikuti timing kata, kotak model ikut
memanjang), polos. Animasi gerak diterapkan pada kemunculan grup;
animasi bertahap (mesin tik, muncul per kata, kinetik, sorot kata)
dirender per grup utuh sehingga penekanan kata aktif model tidak ikut
pada animasi itu (sorot kata memakai warna highlight model sebagai
warna karaoke). Glow model ikut bergerak untuk animasi gerak, tidak
ikut pada animasi bertahap selain mesin tik/per kata. Lebar garis
bawah tumbuh perkiraan karakter, bukan pengukuran libass.

Bukti: caption-core 142 tes (5 tes saklar baru: keduanya kotak merah
+ mesin tik per kata posisi X45/Y58, model saja, animasi saja polos,
polos, 15 animasi ASS valid); burn-in nyata dummy 540x960 posisi user
X45,3/Y62,2/skala67: keduanya frame PEG| -> PEGANGI| kotak merah di
atas garis 65%, animasi saja polos+Pop, polos; semua ffprobe
540x960 3,0 dtk audio masuk. Build frontend lulus; screenshot mock
Tauri 1400x900 saklar terukur 34x19, klik saklar model mati terbukti
galeri disabled + kombinasi aktif berubah Animasi saja, tanpa overflow
horizontal.


6 model baru + kotak hidup (visualisasi 51/52 disetujui user):
preset stiker-putih, kotak-kaca (box alpha #00000099), stabilo-lime,
neon-pink, bayangan-pop (shadow magenta), outline-komik; total 18,
kategori kata 6 / baris 7 / penekanan 5. PresetOptions.box_animation
di caption-core: layer persegi p1 di belakang teks, kotak BorderStyle
model dimatikan saat kotak hidup aktif (kecuali Kotak Memanjang +
Mesin Tik model berkotak yang memanjang sendiri). Sorotan Berjalan
lompat per kata mengikuti timing kata + jejak alpha memudar;
Sapuan/Memanjang clip tumbuh dari kiri; Berdenyut skala berpusat org,
kotak glow tembus 40%. Lebar kotak perkiraan karakter per keluarga
font (bukan pengukuran libass), teks membungkus dua baris belum
ditangani kotak. UI chip Animasi Kotak 5 pilihan demo bergerak,
kombinasi bawaan di selectPreset/selectAnimation, pratinjau frame
mengikuti, boxAnimationId diteruskan ke render MP4 + ekspor .ass
(validasi id di Tauri).

Bukti: caption-core 146 tes (4 baru kotak/model); burn-in nyata dummy
540x960 sorotan Stabilo Lime (kotak lime di kata aktif pegangin),
sapuan Kotak Kaca, berdenyut Neon Pink, stiker sorotan; ffprobe
h264+aac 2,8 dtk. Build frontend lulus; screenshot mock Tauri
1400x900 18 chip mini + chip Animasi Kotak, Sapuan Masuk terpilih
otomatis untuk Stabilo Lime.
