---
name: video-afiliasi-lokal
description: Resep produksi video affiliate yang dipakai Muse sendiri dengan pipeline media lokal (media.generate_video), tanpa bergantung pada kredit Google Flow. Karakter bicara langsung di dalam klip pakai Bahasa Indonesia (suara natural, gerak bibir sinkron), caption karaoke dari timing Whisper atas ucapan asli. Pakai skill ini setiap kali membuat video affiliate untuk Bos Alto / kanal istrinya, terutama saat kredit Flow habis atau user minta "generate sendiri". JANGAN pakai voice-over gTTS — sudah ditolak user karena terdengar seperti robot.
---

# Video Affiliate Lokal (Resep Baku Muse)

Pola ini terbukti dan disetujui Bos Alto pada 2026-12-06 (video DRVE Serum v2): karakter bicara di dalam klip, bukan voice-over tempelan. Hasilnya suara natural dan lip sync sinkron.

## Kapan pakai jalur ini vs Flow

- **Lokal (skill ini)**: default baru. Gratis, tanpa kredit, kapan pun bisa. Klip ±10 detik per generate.
- **Flow (skill flow-*)**: hanya kalau user minta Flow secara eksplisit atau kreditnya memang mau dipakai. Ingat kegagalan audio Flow itu intermiten dan prompt tanpa instruksi audio membuat Veo mengarang dialog Inggris.

## Alur kerja

1. **Produk**: ambil dari katalog blog rianticare (`~/Downloads/Affiliatequ/src/data/products/*.json` di Ubuntu Bos Alto, via SSH). Unduh foto produk asli; kalau berupa banner, potong (crop) kemasan produknya saja jadi PNG. Foto produk asli WAJIB jadi referensi — jangan mengarang kemasan polos.
2. **Karakter**: pakai karakter tetap (lihat skill `karakter-tetap-affiliate`). Saat ini: Kak Rara versi jilbab, referensi `~/workspace/video-affiliate/karakter-rara-hijab.png`, blok karakter di `~/workspace/video-affiliate/karakter-rara.md`.
3. **Naskah**: 2 klip. Klip 1 hook + perkenalan produk, klip 2 tekstur/cara pakai + CTA. Budget kata per klip 10 detik ≈ 13–16 kata. CTA selalu **"keranjang kiri bawah"** (BUKAN "keranjang kuning"). Klaim mengikuti `flow-affiliate-skincare/references/klaim-aman.md`: tanpa klaim absolut/medis, atribusi produsen, hasil bisa berbeda tiap orang.
4. **Generate klip 1** dengan `media.generate_video`: lampirkan foto karakter + foto produk (crop), teks berisi adegan + kalimat dialog persis dalam tanda kutip + penegasan "berbicara dalam Bahasa Indonesia dengan suara wanita yang hangat, ceria, dan natural" + pose akhir (memegang produk setinggi dada, senyum kecil mulut tertutup, diam) untuk bahan sambungan + "tanpa teks apa pun di video", vertikal 9:16.
5. **Verifikasi klip 1**: ekstrak audio, transkrip pakai faster-whisper (`~/workspace/whisper-venv`, model base, CPU int8). Bahasa harus terdeteksi `id` dan isi sesuai naskah (salah dengar kecil dari Whisper wajar). Cek 1–2 frame: wajah/hijab konsisten, produk bisa dikenali. Kalau dialog jadi Inggris atau produk meleset, generate ulang.
6. **Generate klip 2**: lampirkan frame terakhir klip 1 (ekstrak pakai ffmpeg di ±0,5 dtk sebelum akhir) sebagai gambar awal + kalimat dialog klip 2. Verifikasi sama seperti langkah 5.
7. **Rakit**: target durasi total sesuai permintaan (default 16 dtk = 2 klip 10 dtk dipercepat merata, setpts 0,8× dan atempo 1,25 pada audio — menjaga pitch dan sinkronisasi bibir). Caption karaoke 2 kata: timing kata dari Whisper atas audio FINAL, teks diganti persis naskah (gabung token Whisper tersingkat bila jumlahnya berlebih, mis. "DRVE" terpecah jadi huruf). Gaya ASS: 720×1280, DejaVu Sans Bold 62, BorderStyle 3, kata aktif kuning `&H3FD2FF&`, MarginV 260. Normalisasi loudnorm I=-14. Simpan di `~/workspace/imagine_media/` dan kirim file ke user di chat.
8. **Deskripsi posting** (kalau diminta): tanpa emoticon atau simbol; untuk video AI pakai hook tebak-tebakan ("tebak video ini pakai AI atau bukan") sesuai preferensi user.

## Larangan dan catatan

- JANGAN voice-over gTTS (suara robot, ditolak user) kecuali user memintanya sendiri.
- JANGAN menghilangkan instruksi dialog dari prompt — karakter harus bicara di klip; klip senyap hanya fallback darurat.
- Maksimal 6 video per pesan user (aturan tool media); 2 klip per video affiliate adalah pola baku.
- File kerja semua di `~/workspace/imagine_media/`; nama file konsisten: `<produk>-v<n>-klip1.mp4`, `...-klip2.mp4`, `...-final.mp4`.
- Laporkan selalu: durasi akhir, hasil verifikasi dialog (bahasa + sesuai naskah), dan file final sebagai lampiran.

## Struktur prompt SLCT (diadaptasi dari ai-ad-prompt-guide, Creatify AI, MIT)

Susun setiap prompt generate dengan empat komponen ini sebagai checklist:

- **S — Subjek**: siapa/apa fokusnya, sedang apa. Untuk kita: karakter tetap + produk, satu aksi per klip.
- **L — Pencahayaan/tampilan**: suasana cahaya yang spesifik ("cahaya jendela pagi dari kiri, hangat") — model merespons lebih baik pada rujukan dunia nyata ("seperti foto sampul majalah") daripada kata sifat kosong ("pencahayaan bagus").
- **C — Kamera**: sudut, gerakan, framing — pakai kosakata kamera di bawah.
- **T — Teknis**: vertikal 9:16, durasi, gaya ("realistis, kualitas kamera HP" untuk tampang UGC).

## Aturan anti-halusinasi

- Maksimal **3 subjek utama** per adegan; makin banyak entitas, makin besar peluang bentuknya menyatu/berubah.
- Tulis posisi secara **eksplisit** ("botol di tangan kanan setinggi dada", bukan "memegang botol").
- **Hindari kalimat negatif**; jelaskan apa yang ADA di adegan, bukan yang tidak ada. (Pengecualian yang tetap dipakai: "tanpa teks apa pun di video" dan larangan dialog pada klip senyap — dua hal ini terbukti dipatuhi model yang kita pakai.)
- Sebut **jumlah dengan angka** ("satu botol", "satu orang") supaya model tidak menggandakan subjek.
- Interaksi fisik rumit dipecah jadi shot sederhana; teks kecil pada label memang sering kacau — brand utama harus terbaca, teks kecil yang berubah bentuk masih wajar.

## Kosakata kamera untuk prompt

Gerakan: push-in (mendekat, untuk menonjolkan detail), pull-back (menjauh, membuka konteks), tracking (mengikuti subjek menyamping), pan (memutar horizontal), tilt (memutar vertikal), orbit/arc (mengelilingi produk), handheld (goyang halus, rasa UGC), statis/locked-off (diam, untuk shot produk bersih), slow-motion (gerak lambat, untuk tekstur/aplikasi), timelapse (proses dipercepat).
Sudut: eye-level (netral, untuk bicara ke kamera), low angle (heroik), high angle / top-down (flat-lay produk), over-the-shoulder (rasa POV).
Tambahkan kata "slow" pada gerakan kamera — model cenderung bergerak terlalu cepat. Untuk tampang UGC di Veo, tulis eksplisit "kualitas kamera HP, bukan sinematik" karena Veo cenderung membuat hasil terlalu sinematik.

## Uji kualitas 3 langkah (setiap klip hasil generate, sebelum dirakit)

1. **Fisika**: gravitasi, pantulan, bayangan, dan proporsi masuk akal?
2. **Detail**: jari tangan jumlah dan posenya wajar? Teks/brand pada produk terbaca? Wajah simetris dan ekspresi natural? Tepi objek bersih?
3. **Brand**: cahaya dan warna cocok dengan tampilan kanal? Terlihat seperti konten asli, bukan iklan kaku?

Gagal di satu langkah → generate ulang dengan prompt disesuaikan; jangan menambal hasil buruk di edit.

## Template shot tekstur (B-roll pelengkap, tanpa dialog)

- Close-up tekstur: "Extreme close-up tekstur [gel/krim] [produk], cahaya menyamping menonjolkan tekstur, kamera makro statis atau pan sangat pelan, tanpa teks."
- Aplikasi gerak lambat: "[Gel/krim] dioles/dituang dalam gerak lambat, cahaya dari belakang menembus bahan, close-up, tanpa teks."
Shot seperti ini cocok diselipkan di tengah video saat narasi/dialog menyebut tekstur (lihat juga skill `flow-broll-produk`).

## Teknik UGC (diadaptasi dari ugc-video-prompts, palmier-skills, Apache-2.0)

- **Foto jangkar dulu, baru animasi.** Model video lebih lemah menjaga realisme dari nol daripada model gambar. Kunci dulu satu foto diam di mana identitas karakter, busana, produk, cahaya, dan tekstur kulit sudah benar; tugas model video setelah itu hanya gerakan dan ucapan. Untuk kita: foto referensi karakter + crop produk adalah jangkar klip 1, dan frame terakhir tiap klip adalah jangkar klip berikutnya.
- **Prompt gerak hanya mendeskripsikan yang BERUBAH** dari foto jangkar: perilaku kamera, gerakan tubuh, ucapan. Jangan mengulang deskripsi subjek dan setting yang sudah terbawa foto — pengulangan mengundang model menafsir ulang dan menggeser identitas.
- **Kunci suara 4 atribut.** Suara berubah antar klip lewat mekanisme yang sama dengan wajah. Deskripsikan empat hal ini lengkap dan tulis PERSIS sama di setiap prompt klip: nada (pitch), warna suara (tone), aksen, tempo. String baku Kak Rara ada di `~/workspace/video-affiliate/karakter-rara.md` bagian B/C. Menyebut satu-dua atribut saja tidak cukup.
- **Kamera ala HP, bukan sinematik.** Gerakan kamera yang terlalu mulus adalah penanda video AI. Minta goyangan mikro handheld atau HP yang disandarkan; sertakan penegasan negatif gerak: tanpa stabilisasi gimbal, tanpa gerakan kamera sinematik, tanpa gerakan yang terlalu terkoreografi, tanpa cahaya studio.
- **Satu klip = satu beat.** Video utuh adalah rangkaian beat pendek (hook, demo, reaksi, CTA) yang dipotong-potong, bukan satu shot panjang berisi banyak aksi. Pilih durasi terpendek yang cukup untuk satu beat; klip multi-aksi adalah tempat gerakan mulai terlihat kaku dan diatur.
- **Dialog gaya ngobrol.** Tulis kalimat persis seperti orang bicara — kata sehari-hari, kontraksi, jeda kecil — bukan bahasa iklan. Kalimat yang terlalu "copywriting" akan selalu terdengar palsu apa pun suaranya.

## Catatan dari aplikasi veo3-prompter (ssushant0011)

- **Tandai dialog sebagai bicara ke penonton.** Di prompt, bingkai kalimat dialog sebagai ucapan yang ditujukan ke audiens/kamera (mis. "she speaks directly to the audience: '...'"), bukan sekadar "she says". Model jadi paham karakternya sedang menyapa penonton — pas untuk format host afiliasi.
- **Baris dialog isinya cuma kalimat yang diucapkan.** Tanpa arahan panggung, tanpa teks narator, tanpa basa-basi sopan di dalam tanda kutip; arahan aksi/ekspresi ditulis di luar dialog. Kalimatnya harus tuntas terucap dalam durasi klip (batas luar 25 kata per 8 detik; pakai anggaran kata skill `flow-durasi-klip` yang lebih ketat bila ragu).
- **Urutan rakit prompt sebagai cek cepat:** karakter → deskripsi → aksi + ekspresi → lokasi → waktu → gerakan kamera → pencahayaan → gaya visual → suasana → suara/musik → dialog → detail tambahan. Kalau satu prompt terasa "ada yang kurang", cek urutan ini satu-satu.

## Format video tambahan (diadaptasi dari video-director, agentkits-marketing)

Format baku kita selama ini host bicara ke kamera di setting tetap. Format-format berikut adalah variasi wadah untuk produk/karakter yang sama — aturan produksi lainnya (dialog Indonesia di dalam klip, kunci suara, foto produk asli, CTA keranjang kiri bawah, klaim aman) tetap berlaku.

- **Wawancara jalanan.** Host memegang mic di tempat umum (trotoar, depan mall, area parkir), melempar pertanyaan soal masalah yang dipecahkan produk; narasumber menjawab sambil menunjuk/memegang produk. Karena dua pembicara dalam satu klip itu berat buat model, bagi jadi 2 klip: klip 1 host bertanya + reaksi narasumber, klip 2 narasumber menjawab singkat + host menutup dengan CTA. Dialog tiap orang pendek saja.
- **Testimoni di mobil.** Karakter duduk di kursi pengemudi mobil yang SEDANG PARKIR, kamera selfie dari dashboard, reaksi dan review spontan seperti baru mencoba produknya. Mobil tidak boleh tampak sedang berjalan — demi keamanan dan kewajaran adegan.
- **Unboxing gambar-dulu.** Kunci dulu foto jangkarnya secara berurutan: paket masih tertutup → paket terbuka → produk di tangan. Baru animasikan tiap foto jadi klip pendek. Fokus ke tangan dan produk, wajah host cukup muncul di klip penutup + CTA. Foto produk asli tetap sumber kebenaran bentuk kemasan.
- **Shock hook (teknik 3 detik pertama, bisa dipasang di format apa pun).** Klip dibuka close-up ekstrem dan aksi yang sudah berjalan sejak frame pertama — tanpa sapaan, tanpa intro. Kalimat hook dulu ("Berhenti scroll kalau muka kamu kusam!"), sapaan menyusul setelahnya. Tujuannya menghentikan jempol penonton sebelum mereka pindah video.
- **Prompt bertimestamp untuk klip multi-beat.** Kalau satu klip harus berisi 2–3 beat, tulis penanda waktu di prompt: [00:00-00:02] setup, [00:02-00:05] aksi utama, [00:05-00:08] reveal/reaksi. Kira-kira 2 detik per beat; dialog tetap satu baris per pembicara dan jangan menumpuk aksi di satu jendela waktu.
