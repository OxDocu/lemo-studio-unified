# Galeri Visual Mode Video — catatan

Belum commit/push; parent yang push.

## Yang dibuat
- Dropdown "Video mode" di storyboard afiliasi diganti galeri kartu visual
  (`src/components/VideoModeGallery.tsx` + `videoModeGallery.css`):
  21 kartu mini stage 9:16 (Klasik foto layar penuh + 20 motion graphic),
  siluet produk, badge PROMO, teks contoh "Stand Holder Lipat", CTA
  "Keranjang kiri bawah", label mode, klik memilih, terpilih = border
  aksen + centang. Radiogroup untuk aksesibilitas.
- Pratinjau besar mode terpilih di kanan galeri + keterangan pola/masuk/
  teks/transisi/confetti dari data renderer.
- Warna/pola ditranskripsikan dari `MOTION_MODES` di
  `src-tauri/src/render-demo.html` ke `src/lib/motionModeStyles.ts`
  (bg gradien, ink, accent, accent2, pattern, enter, textFx, transition).
  Pola CSS adalah pendekatan visual pola canvas renderer (dots, grid,
  waves, rays, stripes, blobs, halftone), bukan render persis.
- Nilai tersimpan tetap id mode yang sama persis (`workflow.motionMode`).
- Hover lift hanya bila `prefers-reduced-motion: no-preference`.

## Tes
- Script verifikasi: 21 id di `motionModes.ts`; 20 mode motion di
  `motionModeStyles.ts` cocok token-per-token (warna + pattern/enter/
  textFx/transition) dengan `render-demo.html`, 0 mismatch.
- `npm run build` lulus, dist dibersihkan.
- Screenshot storyboard mock Tauri (proyek dummy status storyboard,
  mode pastel-pop): 21 kartu terhitung di DOM, galeri + pratinjau tampil
  penuh, dilihat sendiri:
  `~/workspace/lemo-ui-screenshots/17-video-mode-galeri.png`.

## Batasan jujur
- Contoh visual adalah pendekatan CSS dari palet/pola asli, bukan frame
  hasil render; foto produk asli pengguna belum dipakai di kartu contoh.
- Grid kartu scroll internal (max-height) supaya storyboard tidak terdorong
  terlalu jauh.

## File untuk push parent
Baru: `src/lib/motionModeStyles.ts`, `src/components/VideoModeGallery.tsx`,
`src/components/videoModeGallery.css`, `VIDEO-MODE-GALLERY-NOTES.md`.
Berubah: `src/pages/AffiliateWorkflowPage.tsx`, `CHANGELOG.md`.
