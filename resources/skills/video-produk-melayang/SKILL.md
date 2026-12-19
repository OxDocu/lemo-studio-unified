---
name: video-produk-melayang
description: Resep video produk afiliasi film-kode lokal yang DISETUJUI Bos Alto (v5 Tas Kangaroo, 2026-12-10): foto produk asli dipotong background-nya (cutout), produk melayang di atas latar TERANG yang ganti warna tiap adegan, animasi teks text-fx beda efek tiap adegan, teks di area atas, CTA keranjang kiri bawah, tanpa harga. Pakai skill ini untuk video produk dari foto listing (Shopee/Tokopedia) — menggantikan pola lama foto-jadi-kartu dan latar gelap.
---

# Video Produk Melayang (Cutout + Latar Terang + Teks text-fx)

Standar visual yang disetujui Bos Alto 2026-12-10 ("nah keren tuh") setelah v1–v4 ditolak/dikoreksi:
- v1–v3: foto ditempel jadi kartu berbingkai, background foto tidak dihapus → DITOLAK ("background produknya ngga lu hapus dulu").
- v4: cutout melayang tapi latar GELAP → DITOLAK ("ngga keliatan produknya") + animasi teks monoton.
- v5: cutout + latar terang beda warna tiap adegan + efek teks beda-beda → DISETUJUI.

## Bahan (brief minimal)

- Foto produk asli dari listing (wajib; produk tidak digenerate ulang).
- Fakta listing saja untuk teks/callout: fitur, bonus, varian. Jangan mengarang klaim; "anti air" dibatasi sesuai bukti (mis. "kena cipratan, isi tetap aman" bila listing hanya tahan percikan).
- Link afiliasi untuk posting (bukan untuk di dalam video).
- Harga TIDAK disebut di video. CTA wajib: "cek produk dan harga, klik link di keranjang kiri bawah".

## Pipeline

1. **Cutout dulu, selalu.** rembg + model u2net (venv `~/workspace/motion-graphic/scora-motion/.venv`, model ter-cache di `~/.rembg/models/u2net/u2net.onnx`). Anti-OOM di VM 6GB: downscale foto ke maks 720px dulu, `OMP_NUM_THREADS=1 ORT_NUM_THREADS=1`, satu foto per proses. Trim hasil ke bbox alfa.
2. **Latar terang, ganti warna tiap adegan.** Gradasi vertikal dua warna pastel lembut (biru langit, krem, mint, lavender, peach). Latar gelap DILARANG untuk produk berwarna gelap. Produk harus kontras jelas dari latar.
3. **Produk melayang.** Paste cutout dengan: masuk naik + ease-out-back, bob halus (sin ±7px), napas skala ±3%, bayangan lantai elips blur yang menyusut/membesar mengikuti bob. Fokus produk + teks di area ATAS (maks ±60% tinggi frame); bawah hanya pengisi aman tertutup UI platform.
4. **Teks text-fx, efek BEDA tiap adegan.** Engine `text-fx` di venv `~/workspace/motion-graphic/.venv` (125 efek; yang terverifikasi jalan: `kinetic_pop`, `punch_zoom_title`, `overshoot_slide`, `drop_in`, `bounce_text`; hindari `wave_text`/`spring_words` — blank; keluarga `*_reveal`/`*_cascade` cuma 1 frame). Font default Inter tidak ada di VM: set `font_family` ke path font lokal (DejaVuSans-Bold).
   - **Di latar terang jangan screen-blend** (itu resep latar gelap). Teknik yang benar: render overlay teks PUTIH polos tanpa stroke/shadow, pakai **luminansinya sebagai masker alfa**, lalu cap warna teks lokal (navy/oranye/teal) + bayangan lembut offset (2,3) alfa 28%. Perkuat masker ×1,6. Posisi: pusatkan bbox luminansi frame terakhir overlay ke target.
   - Variasikan efek antar adegan; jangan pakai pop yang sama berulang (disebut "monoton").
5. **Struktur 18 detik / 5 adegan × 3,6 dtk** (720×1280, 24fps): hook pertanyaan/klaim → adegan konsep (mis. checklist "Hitung Sendiri": nomor lingkaran punch + item geser masuk + centang, stagger 0,55 dtk) → fitur utama → varian warna (foto cutout berganti sesuai nama warna + label besar + titik indikator) → endcard CTA 3 baris muncul berurutan.
6. **Audio**: musik instrumental bebas lisensi (pad synth buatan sendiri oke), loudnorm I=-14, TP=-1,5. Tanpa voice-over robot.
7. **QC wajib sebelum kirim**: montage frame tiap adegan — cek produk kelihatan jelas di latarnya, teks tidak keluar frame (endcard font ≤40 untuk baris panjang), tidak ada elemen penting di sepertiga bawah, label varian cocok dengan foto warnanya.

## Referensi implementasi

Proyek Tas Kangaroo (`~/workspace/motion-graphic/tas-kangaroo/`):
- `render5.py` — renderer v5 final (latar per adegan + masker text-fx + cutout melayang).
- `make_overlays3.py` — render overlay text-fx putih-untuk-masker.
- `cutout/` — hasil rembg; `frames_v5/` — frame final.
- Hasil: `~/workspace/imagine_media/tas-kangaroo-final-v5.mp4`.

## Kekurangan yang diketahui (utang perbaikan)

- **Transisi/animasi teks masih kurang keren** menurut Bos Alto (2026-12-10: "teksnya masih kurang keren sih transisinya, tapi segini dulu udah cukup"). Untuk iterasi berikutnya: eksplorasi efek text-fx kategori lain (glitch_digital, mask_reveal, light_neon) satu per satu dengan verifikasi frame, atau transisi antar adegan (whip/match-cut) — jangan ganti massal tanpa QC.
- Elemen kecil bawaan foto listing (mis. sisa teks "Watch Free", gambar HP semi-transparan) ikut ter-cutout; periksa hasil potong per foto.
