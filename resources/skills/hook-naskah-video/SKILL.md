---
name: hook-naskah-video
description: Resep menulis hook dan naskah video pendek vertikal (TikTok/Reels/Shorts/Shopee Video) yang menahan penonton: uji senyap 3 detik, kerangka 4 beat STOP–STAKES–RUN–LAND, gaya hook, loop terbuka tunggal, dan format serah-terima naskah ke pipeline generate. Pakai skill ini setiap kali menyusun naskah video untuk kanal Kak Rara / Bang Dika sebelum produksi (skill video-afiliasi-lokal / motion-graphic-2d). Diadaptasi dengan kata sendiri dari viral-short-script (raphaelbgr/ai-video-prompting), tiktok-script-writer (Affitor, MIT), dan viral-copywriter (prrcarvalho).
---

# Hook & Naskah Video Pendek

Struktur dulu, topik kemudian. Kerangka ini heuristik yang masuk akal — bukan rumus pasti; yang menang ditentukan data retensi video kita sendiri, jadi catat hook mana yang terbukti menahan penonton dan dahulukan itu lain kali.

## Gerbang: uji senyap 3 detik

Sebelum naskah dianggap jadi: bisukan 3 detik pertama. Hanya dari frame + teks di layar, apakah orang asing bisa tahu video ini untuk siapa dan merasakan satu pertanyaan/ketegangan? Tidak bisa → tulis ulang frame pertama. Frame 1 adalah thumbnail; feed ditonton dalam keadaan senyap.

## Kerangka 4 beat (dua lapis sekaligus)

Setiap beat ditulis di dua lapis: **LAYAR** (yang terlihat/terbaca: frame, teks bakar, potongan, zoom, hentakan bunyi) dan **CERITA** (yang diucapkan/terjadi). Waktu di bawah patokan kasar untuk video ±16 detik kita; skala menyesuaikan durasi.

| Beat | Waktu (16 dtk) | Tugas | Syarat lolos |
|---|---|---|---|
| 1. STOP | 0–2 dtk | Menghentikan scroll | Lolos uji senyap; frame 1 layak jadi thumbnail; tanpa "hai guys", tanpa shot pembuka |
| 2. STAKES | 2–5 dtk | Meraih 5 detik berikutnya | Satu kalimat menyebut hasil/risiko dan untuk siapa; tepat SATU pertanyaan terbuka; klaim ditempel token bukti |
| 3. RUN | 5–12 dtk | Satu busur naik + interupsi | Tanpa datar; micro-payoff tiap ±5–8 dtk; tepat SATU putaran (turn); perubahan sensorik tiap ±2–3 dtk |
| 4. LAND | 12–16 dtk | Tanda baca emosi + 1 pemicu | Tutup pada emosi; tepat SATU pemicu aksi |

- **STOP**: frame 1 berupa gerak, wajah bereaksi, benda aneh, atau kontradiksi visual + teks hook terbakar (teks boleh mengontraskan gambar demi kejutan). Di lapis cerita: tunjukkan kilasan hasil atau ketegangan, jangan pembuka basa-basi.
- **STAKES**: pasang tepat satu pertanyaan yang belum terjawab (loop terbuka — penonton bertahan karena ingin penutupnya). Klaim apa pun langsung ditempel **token bukti**: angka yang benar, tangkapan layar, before/after yang jujur, atau demo visual. Untuk produk: token bukti paling aman adalah DEMO-nya sendiri, dan klaim tetap tunduk pada aturan klaim aman (skill flow-affiliate-skincare) — jangan mengarang angka.
- **RUN**: satu busur ketegangan — satu masalah, naik tanpa datar, lalu SATU putaran yang membalik makna (putaran = pemecah pola terbesar; letakkan di titik paling menghantam, bukan di tengah secara kaku). Lapis layar: ganti SATU kanal sensorik tiap ±2–3 detik — menu: punch-in, potong keras, zoom ke kata kunci, whip-pan, teks meletup, hentakan bunyi, ganti sudut, angka muncul, penanda progres (1/3, 2/3, 3/3).
- **LAND**: penonton tertawa/terkejut/puas → tutup bersih dengan kalimat jepret. Penonton penasaran → biarkan loop terbuka. Tutup premium: kembali ke frame 1 supaya putaran ulang terasa mulus. Tepat satu pemicu: untuk afiliasi pemicunya CTA keranjang kiri bawah; untuk konten non-jualan bisa share ("kirim ke orang yang…"), save, atau komentar — jangan generik "follow ya".

## Gaya hook (pilih dari sudut terkuat produk)

| Gaya | Pola | Cocok untuk |
|---|---|---|
| Pertanyaan | "Gimana kalau [hasil] tanpa [ribet]?" | Produk yang menghilangkan keribetan |
| Kejut/Angka | "Aku ganti [barang mahal] dengan yang [harga/versi hemat]" | Kemenangan harga/efisiensi — angka harus benar |
| Relatable | "[Situasi menyebalkan]? Sama. Terus aku nemu ini." | Nyeri penonton yang spesifik |
| Klaim Berani | "[Produk] ini alasan [hasil yang terlihat]" | Ada bukti visual kuat |
| Demo Dulu | Langsung aksinya, kata-kata menyusul | Tekstur/cara pakai yang memuaskan dilihat |

Tumpuk hook di detik awal bila format memungkinkan: hook verbal (0–1,5 dtk, kalimat celah-rasa-penasaran, buka di tengah ketegangan) + hook teks di layar + hook visual (frame 1). Tanpa perkenalan diri.

## Mode format (menentukan letak payoff)

- **Demo/transformasi**: kilasan hasil di depan, pengungkapan penuh di akhir. (Mode utama video afiliasi kita.)
- **Tutorial**: micro-payoff sepanjang jalan, hasil dekat akhir.
- **Myth-bust**: simpan "ternyata…" untuk putaran.
- **Cerita/pengakuan**: tahan putaran sampai dekat akhir.
- **Daftar peringkat**: penanda progres + tutup umpan-save.
- **Produk/iklan**: nilai dulu, meminta sekali, di akhir.

## Serah-terima ke produksi

Tulis naskah jadi sebagai objek terstruktur supaya langkah generate tidak menebak:

```
{ "hook": "...", "segments": [ {"text": "...", "keywords": ["..."], "duration_seconds": 8} ], "cta": "...", "total_duration": 16 }
```

Anggaran kata per segmen mengikuti skill flow-durasi-klip (±2,5 kata/detik dikurangi jeda). Sekitar 40% video pendek adalah beat visual, jeda, dan teks layar — jangan menulis monolog padat.

## Kesalahan umum

- Kalimat pertama kuat tapi frame pertama lemah → mati di feed senyap.
- Dua pertanyaan bersaing → pilih satu.
- Baris terbaik ditaruh di awal tanpa sisa tanjakan → simpan putaran untuk akhir.
- Penutup rapi + "follow ya" → tutup pada emosi dengan satu pemicu yang asli.
- Mengarang angka/hasil demi hook → dilarang; lemahkan klaim atau ganti token bukti demo.
