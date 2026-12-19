# Mode Sederhana — catatan

User pusing melihat UI hasil gabungan; mode gampang jadi default.

## Perubahan

- `src/lib/uiMode.ts` (baru): mode `simple` (default) / `advanced`,
  tersimpan di localStorage `lemo-ui-mode`, hook `useUiMode` sinkron
  antar komponen lewat custom event.
- `src/components/AppLayout.tsx`: sidebar mode sederhana hanya Beranda,
  Bikin Video Afiliasi, Potong Jadi Shorts, Caption, Audio, Proyek Saya,
  Pengaturan. Toggle "Mode sederhana / Mode lanjutan" di sidebar bawah.
  Mode lanjutan menampilkan semua menu semula persis.
- `src/pages/DashboardPage.tsx`: beranda mode sederhana bahasa Indonesia,
  3 kartu alur besar (Bikin Video Afiliasi, Potong Video Jadi Shorts,
  Caption & Audio) + proyek terakhir. Dashboard lama utuh di mode lanjutan.
- `src/pages/AffiliateWorkflowPage.tsx`: 11 teks literal `\u2014`
  diganti karakter — yang benar.
- `src/App.css`: gaya toggle, kartu alur, dan tombol di kartu.

Tidak ada fitur/route yang dihapus.

## Tes

- `npm run build` lulus.
- Screenshot mode sederhana (vite preview + Chromium headless, mock
  `list_projects` kosong): `~/workspace/lemo-ui-screenshots/07-mode-sederhana.png`
  — sidebar ringkas, 3 kartu tampil, toggle terlihat, tidak blank.
  Catatan: screenshot diambil sebelum perbaikan warna tombol Audio
  (biru -> krem); build sesudahnya lulus.

## Batasan

- Halaman tujuan (Affiliate/Clipper/Captions/Audio) masih bahasa Inggris
  dan form path manual; terjemahan menyeluruh + file picker langkah berikut.
- Mode tersimpan per perangkat (localStorage), belum per proyek.

## File untuk push

Baru: `src/lib/uiMode.ts`, `SIMPLE-MODE-NOTES.md`.
Berubah: `src/components/AppLayout.tsx`, `src/pages/DashboardPage.tsx`,
`src/pages/AffiliateWorkflowPage.tsx`, `src/App.css`.
