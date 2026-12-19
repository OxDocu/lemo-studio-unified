---
name: edit-footage-asli
description: Resep mengedit rekaman asli talking-head (HP/kamera: review, demo, vlog, tutorial) seperti editor: transkrip timing-kata faster-whisper lokal, rencana potong beralasan yang disetujui user dulu, buang jeda/filler/retake, punch-in penyamar jump cut, audio bersih -14 LUFS, caption SRT/karaoke. Pakai saat user memberikan rekaman mentah untuk diedit. Diadaptasi dengan kata sendiri dari video-editing-skill (social-media-skills, MIT) — metodenya diambil, layanan postingnya tidak.
---

# Edit Footage Asli (Talking-Head)

Rekaman mentah biasanya 20–40% udara mati: jeda, "ee…", awal palsu, kalimat diucapkan dua kali. Skill ini melakukan edit pertama: baca transkrip, rencanakan setiap potongan dengan alasan, tunjukkan rencana ke user, baru render.

## Komitmen

1. **Kata-kata user tetap.** Yang dibuang hanya jeda, filler, gagap, retake, dan rentang yang disetujui user. Makna tidak pernah diedit.
2. **Rencana sebelum render.** Daftar potong ditunjukkan dan disetujui dulu.
3. **Tidak ada yang diposting oleh skill ini.** User memposting sendiri.
4. **Hanya footage yang berhak dipakai user** (rekamannya sendiri atau dengan izin).

## Langkah 0 — Tanya yang tidak terlihat

Satu pesan saja: file yang mana & milik siapa; tujuan (YouTube 16:9, sosial vertikal, atau dua-duanya); seberapa ketat (gaya di bawah); kata kebiasaan yang boleh dibuang (opt-in — kata seperti "gitu", "kan", "ya" sering bermakna); bagian yang wajib dipertahankan apa adanya (demo, jeda komedi, bacaan sponsor).

## Langkah 1 — Transkrip

Ekstrak audio 16 kHz mono, transkrip dengan faster-whisper lokal (`~/workspace/whisper-venv`, model base/small, `language="id"`, timing kata). Beri daftar istilah (nama produk, nama orang, jargon) supaya ejaannya benar; salah dengar yang tersisa diperbaiki lewat peta ganti sebelum render — caption yang sudah terbakar di video terposting tidak bisa dikoreksi.

## Langkah 2 — Rencana edit (daftar potong beralasan)

Baca seluruh transkrip, lalu susun rencana potong; setiap potongan punya alasan tertulis.

- **Gaya ketat**: `youtube` (jeda > 0,5 dtk dipotong), `tight` (0,3 dtk; YouTube cepat & sosial), `podcast` (lembut, tanpa punch-in). Jeda yang dipotong disusutkan ke ketukan alami: lebih pendek di tengah kalimat, lebih panjang sesudah kalimat, paling panjang saat ganti topik.
- **Filler**: bawaan aman hanya bunyi ragu ("um", "uh", "er", "hmm", "mm", "ee"). Kata kebiasaan masuk daftar buang hanya atas persetujuan user.
- **Retake**: kalimat jadi yang diucapkan dua kali — ambil pengambilan TERAKHIR. Dua kalimat jadi yang awalnya mirip tidak pernah dipotong otomatis; putuskan satu per satu.
- **Tangensial & bagian mati** (nyasar topik, "kedengaran nggak?", pemanasan panjang): masuk daftar potong dengan alasan, dan diberitahukan ke user.
- **Lindungi** dengan penanda `keep`: demo yang sengaja senyap, kartu pertanyaan wawancara (±3 detik tiap kartu — tanpa itu semua jawaban mulai dengan "jadi…" tanpa konteks), jeda yang memang bagian dari lelucon.
- **Aturan minimum**: buangan lebih pendek dari 0,4 detik dibiarkan — jump cut yang terlalu kecil menghabiskan lebih banyak daripada yang dihemat (video terlihat gugup).
- **Bab** (untuk YouTube): 3–10 bab dari pergantian topik, pertama di 0:00, tiap bab ≥ 10 detik, dinamai dari yang didapat penonton ("Kenapa kameranya gagal", bukan "Bagian 2").

Tunjukkan ringkasan rencana (durasi baru, berapa yang terbuang dari dalam omongan vs jeda panjang, kecepatan bicara kata/menit), daftar retake, tangensial pilihan, dan bab → tunggu persetujuan user.

## Langkah 3 — Render (ffmpeg)

- Potongan diletakkan dengan mendengarkan: tepi kata digeser ke titik suara benar-benar berhenti/mulai, supaya ujung kata tidak terpotong dan bunyi yang tak tertulis transkrip (desis "mm") ikut tertangkap. Kartu judul & pergantian shot dipotong bersih, tidak menyisakan beberapa frame kartu.
- **Punch-in penyamar jump cut**: bergantian frame penuh ↔ crop 1,1×. Wajib di potongan yang membuang ≥ 1 detik; selain itu hanya setelah 4 detik pada framing yang sama (2,5 detik di gaya tight). Tidak pernah di potongan menuju shot kamera baru atau kartu judul. Crop ditambatkan ke garis mata ±38% tinggi frame supaya mata sejajar antar framing.
- **Rantai audio**: naikkan gain ke level kerja → saring dengung rendah → pengurang derau dari pengukuran derau ruangan (lewati bila ruangan sudah senyap) → kompresi lembut → pembatas puncak → loudnorm dua lewatan ke -14 LUFS.
- **Caption**: selalu hasilkan SRT (maks 2 baris × 42 karakter, 1–7 detik per baris, jangan putus baris sesudah kata kecil atau di tengah nama). Untuk sosial, bakar caption ke video (gaya karaoke rumah kita dari skill video-afiliasi-lokal); untuk YouTube yang juga menerima SRT, jangan dibakar (penonton berkaption akan melihat dua lapis).
- **Versi vertikal**: crop 1080×1920 pada titik fokus subjek, bukan letterbox.

## Langkah 4 — Cek sebelum ditunjukkan

Lihat frame tepat sebelum & sesudah potongan terbesar: cari kilasan kartu, lompatan di shot berbeda, ekspresi beku. Baca peringatan: sinkron, kecepatan bicara (waspada bila > ±190 kata/menit — video terasa sesak napas), loudness. Perbaiki dan render ulang bila: retake yang disimpan salah ambil, ritme terlalu napas-pendek (longgarkan gaya), atau potongan mendarat buruk (beri `keep` di titik itu).

**Bar kualitas**: akankah editor profesional menyerahkan ini? Tolak bila ada kata terpotong, potongan mendarat di tengah napas dengan letupan, punch-in berubah tiap beberapa detik, ritme tak memberi ruang berpikir, atau makna berubah.

## Kasus tepi

- Dua orang dalam kamera: pertahankan format sumber; punch-in tetap bekerja di shot lebar.
- Rekaman layar + suara: punch-in matikan.
- Musik di bawah suara: deteksi senyap membaca musik sebagai suara — perlakukan celah bersuara sebagai bukan jeda.
- Rekaman sangat panjang (> 1 jam): bisa, tapi waktu render ≈ durasi video; rencanakan dulu, render sekali.
