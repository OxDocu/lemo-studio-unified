# Visual Caption Gallery Notes

Halaman Captions sekarang punya galeri visual model caption ala CapCut:
preset dipilih dari kartu pratinjau, bukan lagi dropdown teks.

## Yang diubah

- `src/pages/CaptionsPage.tsx` — dropdown preset diganti galeri kartu:
  - Tiap kartu: panggung mini rasio 4:5 menyerupai video vertikal
    (gradien hangat + vignette bawah), caption di posisi ~17% dari bawah
    (preset memakai margin_v 450 pada kanvas 1920 ≈ 23%).
  - Teks contoh bisa diedit (default "sepatu kotor jadi bersih") dan
    dipakai semua kartu + pratinjau besar.
  - Animasi karaoke: kata aktif berganti tiap 600 ms; potongan yang
    tampil mengikuti words_per_line preset (1 kata untuk kata_per_kata,
    2–3 kata untuk kategori lain), persis cara renderer mengelompokkan.
  - Perlakuan kata aktif mengikuti emphasis asli preset: `fill`
    (kata terucap berubah warna highlight, baris-isi-kuning),
    `color_active`, `underline_active`, `scale_active` (×1,18),
    `none` (baris statis / kata tunggal berganti), plus animasi pop
    untuk preset ber-`"animation": "pop"`.
  - Klik kartu memilih preset (border aksen + ikon centang +
    aria-pressed); pilihan itu yang dipakai tombol Render .ass lama.
  - Filter kategori: Semua / Kata per kata / Baris bergaya /
    Penekanan kata.
  - Pratinjau besar 9:16 untuk preset terpilih di bawah galeri.
  - Menghormati `prefers-reduced-motion`: animasi karaoke dan pop mati.
- `src/lib/captionPresetStyles.ts` (baru) — pemetaan gaya preview per
  preset, ditranskrip dari `crates/caption-core/presets/*.json`:
  keluarga font, berat, uppercase, letter-spacing, skala ukuran
  (size/96), warna teks/highlight/outline, lebar outline (outline/4),
  offset shadow, warna box, glow neon, emphasis, skala emphasis, pop.
  Command `list_caption_presets` hanya mengembalikan
  id/nama/kategori/font/wordsPerLine, jadi mapping ini sumber warna
  preview-nya. Tidak ada warna yang dikarang; diverifikasi skrip:
  semua id dan warna teks/highlight 12 preset cocok dengan JSON asli.
- `src/App.css` — section "Visual caption gallery" di akhir file:
  grid responsif auto-fill, kartu, chip filter, panggung, keyframes pop,
  media query reduced-motion. Mengikuti palet app (aksen #e9ad7e).
- `src/App.tsx` — perbaikan sisa pembersihan katalog: route skills
  kelebihan `} />` yang membuat `tsc` gagal; sekarang bersih.

## Batasan

- File font (.ttf) tidak dibundel ke frontend: preview memakai keluarga
  font bernama (Poppins/Anton/Bangers) bila terpasang di sistem, selain
  itu fallback Arial/Impact. Hasil render .ass tetap memakai font asli
  lewat caption-core.
- Outline ditiru dengan text-shadow 8 arah, bukan stroke font sejati;
  cukup akurat untuk memilih model, bukan pixel-perfect.
- Latar panggung gradien generik, bukan frame video user.

## Tes

- `npm run build` (tsc + vite): lulus, termasuk galeri.
- Regresi caption-core: 112 tes lulus, 0 gagal.
- Skrip verifikasi mapping preset→gaya: lengkap, 0 warna/id hilang.
- Artefak build (dist/, target/) dibersihkan.
- cargo check penuh src-tauri tetap berhenti di gdk-3.0 di Linux
  (diketahui); perubahan ini murni frontend.

## Untuk push parent (semua teks UTF-8)

Baru: `src/lib/captionPresetStyles.ts`, `VISUAL-CAPTION-GALLERY-NOTES.md`.
Berubah: `src/pages/CaptionsPage.tsx`, `src/App.css`, `src/App.tsx`.
