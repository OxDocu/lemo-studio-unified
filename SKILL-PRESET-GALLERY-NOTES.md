# Skill Preset Gallery Notes

Halaman Skills diubah dari daftar teks menjadi galeri preset visual
ala galeri caption (CapCut-style): klik kartu untuk memilih, enak
dipilih-pilih. Salinan lokal, belum di-commit/push.

## Yang dibuat

- Grid kartu preset: panggung mini bergradasi warna kategori, ikon
  lucide per kategori, cuplikan deskripsi skill di panggung, judul,
  label kategori + jumlah file. Kartu terpilih berborder aksen +
  centang (pola `caption-card`).
- Aturan global tetap menonjol: kartu lebar ★ di atas galeri,
  terbuka pertama seperti sebelumnya.
- Filter chip per kategori (dengan jumlah) + pencarian yang sudah
  ada (sekarang juga mencari nama kategori).
- Panel detail di kanan (sticky di layar lebar, menumpuk di bawah
  980px): pembaca SKILL.md yang sudah ada + pemilih file, plus
  tombol **Pakai preset ini**. Pilihan tersimpan di localStorage
  (`lemo.selectedSkillPreset`), kartu aktif berlabel "Preset aktif",
  dan banner ringkasan tampil di atas galeri. Jujur: ini menandai
  preset untuk workflow berikutnya, belum menjalankan skill
  otomatis (belum ada eksekutornya).

## Kategori (mapping eksplisit di src/lib/skillCategories.ts)

Berdasarkan id asli di `resources/skills/skills.json`; skill baru
yang belum dipetakan jatuh ke "Lainnya" agar tetap tampil.

| Kategori | Jumlah |
|---|---|
| Workflow / Flow | 13 |
| Motion & Animasi | 12 |
| Hook & Naskah | 5 |
| Audio & Suara | 3 |
| Karakter | 3 |
| Produk & B-Roll | 3 |
| Caption & Teks | 1 |
| Thumbnail | 1 |
| **Total** | **41** (+ aturan global) |

## File

Baru:
- `src/lib/skillCategories.ts` — mapping kategori + warna aksen.
- `SKILL-PRESET-GALLERY-NOTES.md` — catatan ini.

Berubah:
- `src/pages/SkillsPage.tsx` — galeri kartu, filter, panel detail,
  tombol pakai preset.
- `src/App.css` — blok CSS galeri preset skill di akhir file
  (kelas lama `.skills-layout`/`.skills-list` tidak dipakai lagi
  oleh halaman ini, dibiarkan).

## Tes persis

- Cek skrip mapping: 41 skill terpetakan, 0 hilang, 0 id asing;
  jumlah per kategori sesuai tabel di atas.
- `npm run build` (tsc + vite): lulus.
- Regresi caption-core: 112 tes lulus, 0 gagal.
- Artefak build (`dist/`, `target/`) dibersihkan.

## Batasan

- Cuplikan kartu diambil dari deskripsi indeks; skill tanpa
  deskripsi (mis. karakter keluarga) menampilkan judulnya.
- "Pakai preset ini" baru menyimpan pilihan; menghubungkannya ke
  workflow produksi (mis. mengisi brief/script) adalah langkah
  berikutnya.
- Pilihan preset tersimpan per perangkat (localStorage), belum
  masuk database proyek.

## Untuk push parent (semua teks UTF-8)

Baru: `src/lib/skillCategories.ts`, `SKILL-PRESET-GALLERY-NOTES.md`.
Berubah: `src/pages/SkillsPage.tsx`, `src/App.css`.
