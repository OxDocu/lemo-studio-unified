# Affiliate Video Skills

Kumpulan skill produksi video affiliate (TikTok / Shopee Video / Shorts) untuk kanal Rianticare (Kak Rara) dan kanal Bos Alto (Bang Dika). Repo privat — berisi catatan khas setup produksi sendiri.

## Isi

| Skill | Fungsi |
|---|---|
| `video-afiliasi-lokal` | Resep baku produksi lokal Muse: karakter bicara Bahasa Indonesia langsung di klip, caption karaoke dari Whisper, tanpa voice-over gTTS. Termasuk teknik yang diadaptasi dari repo luar (lihat atribusi di dalam file). |
| `flow-affiliate-video` | Format paket video affiliate untuk Google Flow. |
| `flow-affiliate-skincare` | Angle konten skincare + daftar klaim aman/terlarang. |
| `flow-affiliate-gaya-video` | 5 gaya video (review, demo, unboxing, dll). |
| `karakter-tetap-affiliate` | Sistem karakter tetap yang konsisten antar video. |
| `flow-durasi-klip` | Pembagian durasi klip + anggaran kata dialog. |
| `flow-kontinuitas-gerak` | Menyambung gerak antar klip (pose akhir = pose awal). |
| `flow-suara-konsisten` | Strategi menjaga suara karakter konsisten antar klip. |
| `flow-broll-produk` | Paket shot B-roll produk. |
| `hook-naskah-video` | Hook & naskah video pendek: uji senyap 3 detik, kerangka STOP–STAKES–RUN–LAND, gaya hook, loop terbuka. |
| `motion-graphic-2d` | Motion graphic 2D digambar kode & render lokal: directing, level intensitas editing, prinsip gerak, QA lembar kontak. |
| `edit-footage-asli` | Edit rekaman talking-head asli: rencana potong beralasan, buang jeda/filler/retake, punch-in, audio -14 LUFS, caption. |
| `thumbnail-cover` | Thumbnail YouTube & cover TikTok/Shopee: wajah 30–50%, teks 3–5 kata, dua warna dominan, uji ukuran kecil, varian A/B. |

## Aturan yang berlaku di semua skill

- CTA TikTok selalu "keranjang kiri bawah" (bukan "keranjang kuning").
- Klaim produk: tanpa klaim absolut/medis; klaim produsen diatribusikan; anjuran patch test & konsultasi dokter bila relevan.
- Foto produk asli wajib jadi referensi generate — jangan mengarang kemasan.
- Deskripsi posting: tanpa emoticon/simbol; video AI memakai hook tebak-tebakan.

## Atribusi

Sebagian teknik di `video-afiliasi-lokal` ditulis ulang dengan kata sendiri dari sumber terbuka: ai-ad-prompt-guide (Creatify AI, MIT), palmier-skills/ugc-video-prompts (Apache-2.0), dan aplikasi veo3-prompter (ssushant0011).

File karakter (Kak Rara, Bang Dika) tersimpan terpisah di folder `video-affiliate` milik Muse, tidak ikut repo ini.
