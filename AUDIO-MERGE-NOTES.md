# Audio Merge Notes

Modul Audio dari repo `voice-audio-studio` sudah digabung ke Lemo Studio
(salinan lokal; belum di-commit/push — parent agent yang push ke
`OxDocu/lemo-studio-unified`). Repo sumber tidak diubah.

## Yang ditambah

- `sidecars/voice-audio/` — sidecar Python lokal:
  - `audio_engine/` — salinan utuh bagian proses dari voice-audio-studio:
    hum removal, noise reduction, breath reduction, EQ + preset,
    compressor + preset, mastering (LUFS/true-peak), analyzer, audio I/O.
    GUI Tkinter, folder `output/` (WAV hasil), benchmark, dan tooling
    evaluasi **tidak** disalin.
  - `cli.py` — wrapper JSON in/out: `presets` mengembalikan daftar preset
    EQ/compressor; `process` membaca request JSON dari stdin
    (`inputPath`, `outputPath`, `humRemoval`, `noiseReduction`,
    `breathReduction`, `eqPreset`, `compressorPreset`, `mastering`,
    `targetLufs`, `maxTruePeakDbtp`) dan membalas JSON berisi
    `outputPath`, `steps`, metrik `before`/`after` (peak/RMS/noise floor/
    LUFS/true-peak), dan laporan mastering. Error dibalas
    `{"ok": false, "error": ...}` dengan exit code 1. File sumber tidak
    pernah ditimpa.
  - `requirements.txt` — hanya numpy, scipy, soundfile, pyloudnorm
    (matplotlib/sounddevice hanya dipakai GUI lama, tidak ikut).
  - `README.md` — cara menjalankan sidecar manual.
- `src-tauri/src/audio.rs` — dua Tauri command:
  - `list_audio_presets` → preset EQ + compressor dari sidecar.
  - `process_audio(request)` → validasi path/LUFS, lalu menjalankan
    sidecar sebagai proses lokal. Python dicari dari `LEMO_PYTHON`,
    lalu `python3`, lalu `python`; lokasi sidecar dari
    `LEMO_VOICE_AUDIO_DIR`, folder kerja, atau folder executable.
    Error (Python tidak ada, sidecar tidak ketemu, proses gagal)
    dikembalikan sebagai pesan jelas ke UI.
- `src/lib/audio.ts` — wrapper `invoke` + tipe request/hasil/metrik.
- `src/pages/AudioPage.tsx` — halaman Audio: path WAV masuk/keluar,
  centang hum/noise/breath/mastering, pilih preset EQ/compressor,
  target LUFS, hasil langkah + metrik sebelum/sesudah.

## Yang diubah

- `src-tauri/src/lib.rs` — `pub mod audio;` + dua command didaftarkan
  di `invoke_handler`.
- `src/App.tsx` — route `/audio`.
- `src/components/AppLayout.tsx` — menu "Audio" di grup Production.
- `src/App.css` — styling minimal halaman Audio di akhir file.

## Cara menjalankan

```sh
pip install -r sidecars/voice-audio/requirements.txt
npm install
npm run tauri dev
```

Lalu buka menu **Audio** di sidebar. Di mesin dev, `python3` harus bisa
mengimpor dependensi sidecar, atau set `LEMO_PYTHON` ke interpreter
yang sudah terpasang dependensinya.

## Verifikasi yang sudah dijalankan (19 Desember 2026, Linux)

- Sidecar langsung (venv Python di /tmp, dependensi terpasang penuh):
  WAV uji 2 detik 48 kHz (nada 220 Hz + hum 50/100 Hz) diproses dengan
  hum removal + EQ `affiliate_shorts` + compressor `affiliate` +
  mastering: output WAV terbentuk, loudness **−25,5 → −14,0 LUFS**
  (target tercapai, limiter tidak aktif), rasio energi hum 50 Hz
  terhadap nada utama turun **0,375 → 0,0048**. Perintah `presets`
  mengembalikan 2 preset EQ + 2 preset compressor. Input tidak ada
  dibalas JSON error + exit code 1.
- Tes unit modul `audio.rs` (3 tes: default request, penolakan path
  kosong/menimpa sumber, parsing respons ok/error) lulus lewat harness
  sementara di luar repo, pola yang sama seperti Captions, karena
  `cargo check` penuh `src-tauri` di Linux ini berhenti di dependensi
  sistem Tauri (`gdk-3.0` tidak ditemukan). Di Windows pemilik repo,
  jalankan `cargo test` di `src-tauri` untuk verifikasi penuh.
- Regresi Captions: `cargo test --no-default-features` di
  `crates/caption-core` tetap **112 tes lulus, 0 gagal**.
- `npm run build` (tsc + vite): **lulus**, termasuk halaman Audio.
- Artefak build (`dist/`, `target/`, `__pycache__`) dibersihkan;
  `git status` hanya menunjukkan perubahan yang disengaja. Font `.ttf`
  dan `icon.ico` di salinan lokal tidak disentuh.

## Batasan & langkah berikutnya

1. Sidecar belum dibundel ke installer Tauri (`bundle.resources` /
   externalBin) dan Python+dependensinya belum di-embed; saat ini
   mengandalkan Python sistem. Untuk distribusi, bungkus dengan
   PyInstaller atau sertakan venv.
2. Input masih path teks; tambahkan file picker dialog Tauri.
3. Noise/breath reduction diekspos apa adanya dari engine; preset
   intensitasnya belum ada di UI.
4. Sambungkan output Audio ke workflow Affiliate/Captions (voice-over
   bersih → transkrip → caption) supaya tidak pindah-pindah path manual.
