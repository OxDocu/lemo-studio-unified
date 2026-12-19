---
name: flow-suara-konsisten
description: Atur strategi suara yang konsisten untuk video affiliate AI dari Google Flow (Veo / Gemini Omni) yang dibuat dari beberapa klip, karena suara karakter bisa beda di tiap klip. Membandingkan opsi suara bawaan klip, voice over satu sumber (rekaman sendiri atau text-to-speech), dan campuran, lalu menulis naskah voice over, panduan penggantian audio, pengaturan musik dan ambient, serta timing caption. Pakai skill ini setiap kali user menyebut suara beda tiap klip, voice over, dubbing, TTS, suara karakter, musik latar, audio nggak nyambung, atau lip sync, walaupun nggak bilang "skill".
---

# Suara Konsisten Antar Klip

Tiap klip hasil generate punya audio sendiri, jadi nada, kecepatan, dan warna suara karakter bisa berubah antar klip. Skill ini memilih strategi suara dan menyiapkan naskah dan langkah kerjanya.

## Alur kerja

1. **Ambil info**: jumlah klip dan durasi, apakah karakter perlu terlihat ngomong (lip sync), apakah user mau merekam suara sendiri atau memakai text-to-speech, platform, dan bahasa.
2. **Pilih strategi** dengan `references/strategi-suara.md`. Jelaskan pilihan dan rekomendasi dalam 2-3 baris.
3. **Tulis naskah** sesuai strategi (dialog per klip atau naskah voice over utuh), dengan jumlah kata yang sesuai durasi.
4. **Tulis panduan audio**: musik, ambient, level volume, dan langkah di editor.
5. **Output** sesuai format.

## Tiga strategi

- **A. Suara bawaan klip (lip sync alami)**: dialog diucapkan karakter di tiap klip. Paling natural untuk talking head, tapi suara bisa sedikit beda antar klip. Kurangi perbedaan dengan deskripsi suara yang identik di tiap prompt dan klip bicara yang pendek.
- **B. Voice over satu sumber**: suara direkam sendiri atau dibuat text-to-speech, ditempel di editor di atas semua klip. Karakter tidak perlu ngomong (mulut tertutup, aksi memakai produk, B-roll). Suara paling konsisten, tapi tidak ada lip sync.
- **C. Campuran**: hook dan CTA diucapkan karakter di klip (A), bagian tengah memakai voice over dengan B-roll. Seimbang antara natural dan konsisten. Direkomendasikan sebagai default.

Rekomendasi default: **C** untuk video 20-30 detik, **B** untuk video lebih dari 30 detik atau banyak sambungan, **A** untuk video pendek 1-2 klip.

## Aturan deskripsi suara di prompt (strategi A dan C)

- Tulis deskripsi suara yang **identik** di setiap prompt: `speaking in a warm, upbeat, medium-paced voice in Indonesian, natural conversational tone`.
- Jangan mengganti kata sifat suara antar klip.
- Satu orang bicara per klip. Hindari dialog dua orang di satu klip kalau mau suara stabil.
- Akhiri klip dengan jeda hening sebelum klip berikutnya.
- Dialog sesuai budget kata (sekitar 2,5 kata per detik, sisakan 1 detik jeda).

## Aturan strategi B dan C (voice over)

- Tulis naskah voice over **utuh sebagai satu rekaman**, lalu bagi per bagian sesuai timeline klip.
- Naskah gaya bicara, bukan gaya tulis: kalimat pendek, kata sehari-hari.
- Untuk rekaman sendiri: ruangan tenang, jarak mikrofon konsisten, satu sesi rekam, dan baca ulang per kalimat.
- Untuk text-to-speech: pilih satu suara dan satu pengaturan kecepatan untuk semua video seri yang sama supaya "suara brand" konsisten. Beri penanda jeda lewat tanda baca.
- Kalau karakter terlihat di layar saat voice over, hindari close-up mulut yang jelas bicara supaya tidak terlihat tidak sinkron. Pakai karakter yang mengangguk, tersenyum, atau B-roll.
- Jangan menirukan suara orang nyata atau selebriti.

## Musik dan ambient

- Satu lagu atau satu tipe musik untuk seluruh video, volume pelan (sekitar 10-20% dari level suara bicara) supaya menutup perbedaan antar klip.
- Pakai musik yang boleh dipakai komersial atau berasal dari library resmi platform, dan cek lisensinya untuk konten affiliate.
- Buang audio ambient bawaan klip yang berbeda-beda kalau mengganggu, ganti dengan satu ambient tipis yang sama.

## Format output

**A. Strategi terpilih** dan alasannya.
**B. Naskah**: tabel `Bagian | Waktu | Teks | Sumber suara (klip/voice over)`.
**C. Deskripsi suara** untuk ditempel di prompt (code block).
**D. Panduan audio di editor**: urutan langkah (impor voice over, bisukan audio klip jika perlu, musik, volume, cross-fade antar klip).
**E. Timeline caption** yang disesuaikan dengan naskah.
**F. Checklist**: suara, volume, jeda, musik, lisensi.

## Aturan etika

- Suara karakter AI jangan dipresentasikan sebagai orang nyata dengan testimoni pribadi tanpa label. Tambahkan label konten AI dan penanda afiliasi sesuai aturan platform.
- Klaim di naskah hanya yang ada di info resmi produk.

## Catatan lokal (dari praktik 2026-12-06)
- Strategi B adalah pola kerja kami yang terbukti: generate Flow → narasi satu sumber ditempel saat edit lokal (gTTS Bahasa Indonesia + caption karaoke dari timing Whisper) → konsisten untuk karakter tetap Kak Rara.
- Prompt TANPA instruksi audio apa pun terbukti membuat Veo mengarang dialog Bahasa Inggris sendiri. Selalu tulis deskripsi suara yang identik (strategi A/C) atau nyatakan eksplisit tanpa dialog (strategi B).
- Generate Flow bisa gagal intermiten di langkah audio ("Pembuatan audio gagal") — kredit selalu kembali (gagal = gratis), cukup ulangi.
- gTTS bisa kena limit 429 setelah pemakaian beruntun; kalau itu terjadi, narasi menyusul dan video versi caption/senyap dikirim duluan.
