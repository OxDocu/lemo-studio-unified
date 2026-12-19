---
name: video-prompt-enam-bagian
description: Tulis prompt generate video bawaan Muse dengan template enam bagian, sambung multi-segmen tanpa putus kontinuitas, dan verifikasi hasil per frame sebelum diserahkan ke user.
---

# Prompt Video Enam Bagian + Verifikasi Frame

Alur tertutup untuk `media.generate_video`: tulis prompt terstruktur ->
generate per segmen -> sambung -> verifikasi frame -> serahkan.
Diadaptasi dari masonmosen/muse-video-prompt-skill (MIT) dan
sonlovinbot-team/Muse-animated-short-film (MIT), disesuaikan ke
konvensi kita (dialog Bahasa Indonesia, karakter tetap, aturan CTA).

## Template enam bagian

```
[Durasi/rasio] [satu kalimat adegan]
Karakter: <blok karakter — salin PERSIS dari file karakter, jangan ditulis ulang>
Adegan: lokasi / waktu / cahaya / suasana
Alur (berstempel waktu, per segmen maks 10 detik):
  0-2 dtk: ...
  2-5 dtk: ...
  5-10 dtk: ...
Kamera: posisi / gerakan / framing / yang dilarang
Suara: bunyi lingkungan / dialog (tulis persis naskahnya, beri tanda kutip)
Batasan: jangan ... (daftar eksplisit: wajah berubah, jari cacat,
  teks acak, tertawa lebar di akhir, dst.)
```

Varian:
- **Talking-head**: karakter menatap kamera, dialog persis naskah dalam
  tanda kutip, minta sinkron bibir, tegaskan "bukan selfie, tidak ada
  HP/kamera terlihat".
- **POV**: nyatakan kuat di kalimat pertama ("sepenuhnya sudut pandang
  orang pertama, pemilik kamera tidak pernah masuk frame, hanya tangan
  boleh muncul di tepi"). Kendala lemah akan diabaikan model — tulis
  sebagai larangan keras di Batasan juga.
- **Demo produk tanpa orang**: karakter diganti deskripsi produk dari
  foto aslinya (merek, warna, bentuk — persis foto, jangan mengarang).

## Disiplin kontinuitas

1. **Blok karakter disalin persis (verbatim)** ke setiap prompt segmen.
   Menulis ulang deskripsi karakter adalah penyebab nomor satu wajah
   berubah antar segmen.
2. **Kunci rasio sejak awal**: semua gambar referensi (karakter, produk,
   keyframe) harus satu rasio dengan output. Referensi beda rasio =
   buat ulang/potong dulu, jangan dipakai apa adanya.
3. **Rantai keyframe**: frame akhir segmen N = frame awal segmen N+1.
   Bila tool menyediakan snapshot lanjutan (`resume_from_snapshot_id`),
   pakai itu dan jangan kirim ulang gambar referensi.
4. **Jumlah segmen** = ceil(durasi target / 10 detik). Tiap segmen hanya
   memuat 2–3 shot dan stempel waktunya sendiri; jangan menulis sumbu
   waktu 30 detik dalam satu prompt — model akan memampatkannya.
5. **Daftar batasan**: lebih baik terlalu banyak daripada kurang.
   Setiap kegagalan yang pernah terjadi (sisa kotor di frame akhir,
   ketawa di akhir klip, frame produk berubah bentuk) masuk daftar
   batasan proyek berikutnya.

## Verifikasi frame (WAJIB sebelum diserahkan)

Tidak ada video yang diserahkan sebelum frame-nya dilihat.

1. Ekstrak frame tiap segmen (awal, tengah, akhir) pakai ffmpeg:
   `ffmpeg -ss <detik> -i seg.mp4 -frames:v 1 frame.png`
2. Periksa: karakter/produk sesuai prompt? pakaian dan latar konsisten?
   Untuk adegan membersihkan/demo: **frame akhir wajib menunjukkan
   hasil yang bersih/jadi secara jelas** — masih ada sisa kotor yang
   kentara = generate ulang, jangan dirakit.
3. Di tiap sambungan segmen, ekstrak frame ±1 detik dari titik sambung:
   cek lompatan wajah, pakaian, latar.
4. Sebelum menyambung, samakan resolusi + fps semua segmen (ffprobe),
   dan **cek stream audio tiap klip** — jangan berasumsi klip bisu;
   audio bawaan yang tidak diinginkan harus ditangani sebelum mix.
5. Tulis kesimpulan verifikasi: apa yang sesuai prompt, apa yang
   menyimpang + dugaan penyebabnya.

## Kejujuran batas kemampuan

- Konsistensi wajah dari generate bawaan bersifat probabilistik, bukan
  jaminan. Sampaikan itu sebelum produksi bila proyek menuntut karakter
  yang sama persis lintas banyak segmen.
- Audio, sinkron bibir, dan detail gerak tidak bisa diverifikasi dari
  frame diam — daftarkan eksplisit sebagai "perlu cek akhir oleh user"
  saat penyerahan, jangan bilang "aman" untuk hal yang tidak diperiksa.
- Jangan pernah mengarang detail visual/audio yang tidak terlihat di
  frame hasil ekstrak.

## Catatan wilayah
Generate video bawaan pernah mengembalikan 403 "not available in your
country or region" (tercatat 2026-12-08) setelah sebelumnya berjalan.
Bila itu terjadi: jangan spam retry; tawarkan jalur film kode lokal
dari foto produk (skill motion-graphic-2d / lemo-opuscar-film) atau
tunggu jalur generate pulih.
