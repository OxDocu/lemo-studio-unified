---
name: flow-affiliate-video
description: Bikin paket lengkap untuk video affiliate pendek (TikTok/Reels/Shorts/Shopee Video) yang dibuat di Google Flow (Veo) dengan karakter yang ngomong. Output-nya script, prompt per klip untuk Flow, teks caption/subtitle ber-timing, dan caption posting plus hashtag. Pakai skill ini setiap kali user menyebut Flow, Veo, prompt video AI, video affiliate, video review produk, karakter ngomong, talking character, UGC AI, konten jualan, atau minta dibikinin prompt video dari nama/deskripsi produk, walaupun user nggak bilang "skill" atau nggak nyebut format spesifik.
---

# Flow Affiliate Video

Tujuan: dari info produk, hasilkan paket siap pakai untuk bikin video affiliate di Google Flow. User tinggal copy-paste prompt per klip ke Flow, lalu gabungin klip dan tempel caption di editor (CapCut dll).

## 1. Kumpulin input (tanya seperlunya, maksimal 1 putaran)

Kalau user belum kasih, tanya yang paling penting aja, sisanya pakai default:

- **Produk**: nama, kategori, 2-3 manfaat/fitur nyata, harga/promo kalau ada
- **Platform & durasi**: default TikTok/Reels vertikal 9:16, total 15-30 detik
- **Karakter**: default perempuan/laki-laki usia 20-an, gaya natural ala UGC, kecuali user minta lain
- **Bahasa & gaya ngomong**: default Indonesia santai, kayak ngobrol sama temen
- **Marketplace/link**: kalau Shopee/Tokopedia/TikTok Shop, sesuaikan CTA-nya

Kalau user cuma kasih nama produk, langsung kerjain dengan asumsi default dan sebutin asumsinya di awal, jangan interogasi.

## 2. Struktur video (hook, masalah, solusi, bukti, CTA)

Satu klip Flow/Veo umumnya sekitar 8 detik, jadi pecah video jadi klip-klip pendek:

| Klip | Fungsi | Isi |
|------|--------|-----|
| 1 | Hook (0-3 dtk pertama paling penting) | Kalimat pembuka yang bikin berhenti scroll |
| 2 | Masalah / relate | Situasi yang dialami penonton |
| 3 | Produk & manfaat | Tunjukin produk dipakai, 1-2 manfaat nyata |
| 4 | CTA | Ajak cek keranjang kiri bawah, sebut promo kalau ada |

Untuk video 15 detik pakai 2 klip (hook+masalah, produk+CTA). Untuk 30 detik pakai 4 klip.

## 3. Aturan nulis prompt untuk Flow (Veo)

Tiap prompt klip ditulis dalam **bahasa Inggris** (hasil Veo biasanya lebih stabil), tapi **dialog tetap dalam bahasa yang dipakai karakter** (Indonesia) di dalam tanda kutip. Susunan tiap prompt:

1. **Subjek/karakter**: deskripsi lengkap dan **identik di setiap klip** (umur, rambut, baju, ciri khas). Copy-paste blok yang sama persis supaya karakter konsisten.
2. **Aksi**: apa yang dilakukan, 1 aksi utama per klip, jangan numpuk.
3. **Lokasi & pencahayaan**: satu setting yang sama untuk semua klip (misal kamar, meja kerja, dapur) dengan cahaya natural.
4. **Kamera**: gaya selfie/handheld, medium close-up, framing vertikal 9:16.
5. **Dialog**: format `The woman says in Indonesian: "…"`. Maksimal sekitar 20-25 kata per klip 8 detik biar nggak kepotong atau kecepetan.
6. **Audio**: suara ambient ringan, tanpa musik (musik ditambah belakangan di editor).
7. **Negatif/pembatas**: tambahkan di akhir: `No text overlays, no subtitles, no watermark, no logos distorted.`

Catatan penting:
- **Jangan minta Veo nulis teks/caption di dalam video**. Teks hasil AI sering salah ejaan. Caption ditambah manual di editor.
- **Logo & kemasan produk** sering berubah bentuk di video AI. Kalau user punya foto produk asli, sarankan pakai fitur gambar referensi/Ingredients di Flow (atau frames-to-video) supaya produk tetap mirip aslinya, dan sarankan klip produk yang fokus ke aksi (dipegang, dipakai) bukan close-up tulisan di kemasan.
- Konsistensi karakter: untuk klip berikutnya, bisa pakai frame terakhir klip sebelumnya sebagai gambar awal.
- Selalu kasih 1 variasi alternatif untuk klip hook, karena hook paling menentukan.

## 4. Format output (ikuti urutan ini)

**A. Ringkasan konsep** (2-3 baris): produk, karakter, vibe, total durasi, asumsi yang dipakai.

**B. Blok karakter & setting** (dipakai ulang di semua klip), dalam code block biar gampang dicopy.

**C. Prompt per klip**: tiap klip dalam code block sendiri, diberi label `Klip 1 – Hook (8 dtk)` dst. Di bawahnya tulis dialog dalam bahasa Indonesia biar user bisa baca artinya.

**D. Caption / subtitle ber-timing**: tabel atau list `00:00-00:03 | teks`. Maksimal 2 baris dan sekitar 6-8 kata per caption, kata kunci boleh ditebalin/diwarnai (kasih saran kata mana). Tawarkan file `.srt` kalau user mau, dan bikin kalau diminta.

**E. Caption posting**: 1 caption singkat dengan hook + CTA, 5-8 hashtag campuran (produk, niche, platform).

**F. Tips gabung**: urutan klip, potong jeda di awal-akhir tiap klip, tambah musik pelan, taruh caption di area aman (jangan nutup tombol platform).

## 5. Aturan konten affiliate (wajib)

- Klaim harus **masuk akal dan sesuai info produk dari user**. Jangan karang klaim medis, hasil instan, "terapi", angka testimoni, atau before-after palsu.
- Jangan pakai karakter AI seolah-olah pembeli nyata yang kasih testimoni pribadi tanpa label. Ingetin user untuk kasih label konten AI sesuai aturan platform dan tambahkan penanda afiliasi (misal #affiliate / #ad / "konten promosi") sesuai kebijakan platform.
- Jangan tiru wajah/suara orang nyata atau selebriti.
- Kalau produk kategori sensitif (kesehatan, suplemen, kecantikan dengan klaim medis, obat), tahan klaim dan arahkan ke deskripsi yang aman.

## 6. Iterasi

Setelah kasih paket, tawarin 2-3 revisi cepat: ganti gaya karakter, ganti hook, pendekin jadi 15 detik, atau bikin versi lain (misal gaya unboxing, "racun belanja", problem-solution). Kalau user lapor hasil Flow-nya jelek, tanya klip mana dan apa masalahnya (karakter beda, bibir nggak sinkron, produk berubah bentuk), lalu perbaiki prompt klip itu aja.

## 7. Catatan lokal (dari praktik 2026-12-06, akun Flow antiapri239@gmail.com)

- Model paling irit: **Veo 3.1 - Lite = 10 kredit per video** (8 detik, 9:16, 1 output). Jatah akun **50 kredit/hari, di-refresh tiap hari sekitar 16:49 WIB** — jadi maksimal ±5 video Lite per hari.
- Biarkan setting "Konfirmasi sebelum membuat: Selalu" — biaya kredit ditampilkan sebelum generate, setujui per video (jangan "selalu setujui").
- **WAJIB pakai foto produk asli sebagai Ingredients/bahan** (crop foto produk dari katalog Shopee). Video pertama tanpa foto asli menghasilkan kemasan polos putih tanpa merek — tidak layak jualan. Dengan foto asli, botol DRVE pink tampil sesuai aslinya.
- Pasca-produksi di luar Flow itu gratis (dikerjakan Muse lokal): voice-over bahasa Indonesia (gTTS), caption karaoke 2 kata (faster-whisper + ASS), normalisasi volume (loudnorm -14 LUFS). Alur ini dipakai kalau user memilih VO tempel daripada dialog bawaan Veo.
