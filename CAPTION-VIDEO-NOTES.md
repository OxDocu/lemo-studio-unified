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
