# Potong Jadi Shorts — Alur Transkrip Dulu

Diterapkan dari visualisasi yang disetujui user (36/37/38), belum di-push
oleh subagent; parent yang push setelah screenshot final
`39-clipper-baru-final.png`.

## Alur

1. **Transkrip Audio** — perintah sidecar `transcribe` diperluas
   mengembalikan `segments` (id/start/end/text/words) selain `words`,
   menerima file video bahan. Rust `clipper_transcribe`. Status jujur:
   faster-whisper/model belum ada = error Indonesia, tidak unduh diam-diam.
   Proyek (path, segmen, momen, pilihan) tersimpan di localStorage
   `lemo-clipper-project-v1`, bisa dilanjut.
2. **Perbaiki Teks sambil Mendengarkan** — pemutar nempel
   (`convertFileSrc`), play/pause, seek dengan penanda segmen, kecepatan
   0,5/0,75/1/1,25×, ulang segmen (loop), segmen aktif menyala +
   kata aktif kuning + auto-scroll (jeda saat edit manual), klik segmen
   lompat, edit teks per segmen sambil audio jalan, pintasan Spasi/↑↓/
   Ctrl+S. Format tak terputar (mis. MKV/HEVC) → fallback audio ekstrak
   FFmpeg (`clipper_extract_audio`), dilabeli di UI.
3. **Perbaiki dengan AI** — `correctTranscriptWithGemini` memakai
   `callGeminiJson`, batch 40 segmen, schema
   `{corrections:[{segmentId,correctedText}]}`, hanya segmen berubah,
   timestamp lokal tidak pernah dikirim untuk diubah. Diff kata lokal
   (LCS, `src/lib/transcript.ts`) merah dicoret → hijau. Terima per
   segmen/semua, tolak, urungkan koreksi. Tidak pernah otomatis.
   Kata hasil koreksi dipetakan ulang ke timing kata asli; jumlah kata
   berubah (digabung/dipecah) disebar proporsional di rentang segmen.
4. **Analisis Momen Menarik** — perintah sidecar `analyze` memakai
   detektor kata kunci yang ada atas teks terkoreksi: skor dari bobot
   kata kunci + alasan; tanpa kata kunci kuat, potongan durasi
   berurutan skor 50 dilabeli jujur. Centang pilihan, lalu Buat Klip
   mengirim segmen terkoreksi + momen terpilih; `clipforge.process_one`
   memakai transkrip koreksi apa adanya (tanpa transkrip ulang, tanpa
   normalisasi kamus menimpa koreksi user) dan rentang momen pilihan,
   sehingga subtitle/hook memakai teks koreksi. Tombol cara lama
   sekali-klik tetap ada dan tidak berubah perilakunya.

## Tes

- Unit `tests/transcript.test.mjs` 4/4: diff kata salah→koreksi, brand
  ziggy→ZEEGY, remap jumlah kata sama mempertahankan timestamp, remap
  kata digabung menyebar di rentang segmen. Ikut `test:animation`.
- Sidecar `analyze` nyata: segmen "rahasia penting" → momen skor 100
  alasan keyword. `transcribe` file hilang → error JSON jujur exit 1.
- `npm run build` lulus, oxlint file baru 0. Screenshot final dari
  build/dev asli dengan proyek contoh tersimpan, dilihat sendiri:
  3 langkah tampil, segmen aktif menyala, momen tercentang.

## Batasan jujur

- Transkrip Whisper asli + render klip dari momen pilihan belum terbukti
  di komputer Muse (faster-whisper tidak terpasang di sini); buktinya
  di Windows user (model base sudah ter-cache).
- Compile Rust/Tauri menunggu Windows/CI (crate tak ter-compile di
  Linux Muse, gdk-3.0). Perintah baru terdaftar di `lib.rs`.
- AI koreksi butuh API key Gemini + internet + kuota; bisa salah
  koreksi brand, makanya review wajib.
- Skor momen dari aturan kata kunci, bukan AI; skor AI opsional nanti.
- Penyimpanan proyek di localStorage perangkat ini, bukan database.
- Pemutar di screenshot browser tidak menampilkan video (bukan Tauri);
  di app desktop memakai asset protocol yang sudah dikonfigurasi.
