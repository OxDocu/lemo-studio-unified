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
