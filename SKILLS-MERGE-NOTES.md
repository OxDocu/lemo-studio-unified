# Skills/Rules Merge Notes

Modul Skills/Rules dari repo `affiliate-video-skills` sudah digabung ke
Lemo Studio (salinan lokal; belum di-commit/push — parent agent yang push
ke `OxDocu/lemo-studio-unified`, repo private sehingga catatan produksi
pribadi di skill aman di sana). Repo sumber tidak diubah.

## Inventaris sumber

- 41 folder skill + `README.md` akar; tiap skill punya `SKILL.md` dengan
  frontmatter `name`/`description`, sebagian punya file pendukung
  (Markdown tambahan, starter HTML, skrip render `.sh`/`.mjs`/`.py`).
- Total sumber ±17 MB, tetapi 7,4 MB di antaranya binary gambar.

## Yang disalin

- `resources/skills/` — 174 file teks (1,2 MB isi): semua file teks dari
  41 skill (`.md`, `.html`, `.json`, `.svg`, `.sh`, `.mjs`, `.cjs`,
  `.py`, `LICENSE`) + `README.md` akar. Skrip pendukung ikut sebagai
  teks referensi; tidak dijalankan oleh app.
- `resources/skills/aturan-global.md` — entri khusus berisi bagian
  "Aturan yang berlaku di semua skill" dari README sumber (CTA TikTok
  "keranjang kiri bawah", klaim aman, foto produk asli wajib, deskripsi
  tanpa emoticon).
- `resources/skills/skills.json` — indeks hasil generate: 41 skill +
  entri `aturan-global`, masing-masing id, judul (heading H1 file
  utama), deskripsi (frontmatter), `mainFile`, dan daftar file teks.
- `src-tauri/src/skills.rs` — command `list_skills` dan
  `read_skill(id, file?)`. Indeks ditanam via `include_str!` sehingga
  listing tidak memindai filesystem; isi file dibaca dari folder skills
  saat runtime (`LEMO_SKILLS_DIR` → resource dir Tauri → cwd/exe
  ancestors → `CARGO_MANIFEST_DIR/../resources/skills` untuk dev/test).
  Validasi: id hanya alfanumerik/`-`/`_`, dan file yang diminta harus
  terdaftar di indeks untuk skill itu (path traversal ditolak).
- `src/lib/skills.ts` — wrapper `invoke` + tipe.
- `src/pages/SkillsPage.tsx` — halaman Skills: pencarian, daftar skill
  (aturan global ditandai ★ dan dibuka pertama), pemilih file bila
  skill punya banyak file, pembaca Markdown `pre-wrap` (tanpa
  dependensi parser baru).

## Yang diubah

- `src-tauri/src/lib.rs` — `pub mod skills;` + dua command terdaftar.
- `src/App.tsx` — route `/skills`.
- `src/components/AppLayout.tsx` — menu "Skills" di grup Production.
- `src/App.css` — styling halaman Skills di akhir file.
- `src-tauri/tauri.conf.json` — `bundle.resources` memetakan
  `../resources/skills` → `skills` agar ikut installer.

## Yang ditinggalkan (binary, 26 file, 7,4 MB)

- `bang-motion/docs/gallery/*.jpg` (13) + `bang-motion/icon.png` —
  galeri contoh visual, bukan kebutuhan runtime app.
- `karakter-keluarga-andi-dona-jodi/*.webp` (12) — gambar referensi
  karakter; teks skill-nya tetap disalin. Bila nanti dibutuhkan di app,
  tambahkan manual seperti font caption (push Muse hanya file teks).

## Verifikasi persis

- `skills.json` valid: `skillCount` 41, 42 entri termasuk
  `aturan-global`, semua file terdaftar ada di disk (0 hilang), semua
  174 file UTF-8.
- 3 tes unit `skills.rs` lulus via harness sementara (indeks 41+1,
  baca `hook-naskah-video` + aturan global, tolak `../etc`, id tak
  dikenal, dan file di luar indeks). Catatan: harness di `/tmp` sempat
  gagal karena tmpfs 512 MB penuh; dijalankan ulang dari workspace.
  `cargo check` penuh `src-tauri` di Linux tetap berhenti di `gdk-3.0`
  (sudah diketahui dari modul sebelumnya) — perlu `cargo test` di
  Windows pemilik repo.
- Regresi Captions: 112 tes `caption-core` lulus, 0 gagal.
- `npm run build` lulus termasuk halaman Skills.
- Artefak build dibersihkan; font `.ttf`/`icon.ico` lokal tak disentuh.

## Batasan

- Markdown ditampilkan mentah (`pre-wrap`), belum dirender jadi HTML.
- Gambar referensi karakter/galeri belum ikut (binary di atas).
- Indeks di-generate sekali saat merge; menambah skill baru berarti
  menyalin file + memperbarui `skills.json` (belum ada generator di app).

## Untuk push parent (semua teks UTF-8)

Baru: `resources/skills/**` (174 file), `src-tauri/src/skills.rs`,
`src/lib/skills.ts`, `src/pages/SkillsPage.tsx`, `SKILLS-MERGE-NOTES.md`.
Berubah sejak commit Clipper: `src-tauri/src/lib.rs`, `src/App.tsx`,
`src/components/AppLayout.tsx`, `src/App.css`, `src-tauri/tauri.conf.json`.
