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
