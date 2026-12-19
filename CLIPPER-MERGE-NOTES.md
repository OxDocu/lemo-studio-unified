# Clipper Merge Notes

Modul Clipper dari repo `clip-pro` sudah digabung ke Lemo Studio
(salinan lokal; belum di-commit/push — parent agent yang push ke
`OxDocu/lemo-studio-unified`). Repo sumber tidak diubah.

## Yang ditambah

- `sidecars/clip-pro/` (120 KB) — sidecar Python lokal:
  - Kode inti ClipForge disalin utuh: `clipforge.py` (transkrip
    faster-whisper, pemilihan segmen keyword/fallback durasi, render
    hook + main, subtitle ASS kata-per-kata), `keyword_detector.py`,
    `hook_builder.py`, `dictionary_manager.py` + `dictionary/`
    (kamus + stopwords), `reframe_engine.py`, `reframe_engines.py`,
    `face_tracker.py`, `frame_renderer.py`, `system_probe.py`, dan
    `config.yaml`. UI Gradio (`gradio_app.py`), model, dan folder
    output/temp **tidak** disalin.
  - `cli.py` — wrapper JSON in/out mengikuti pola voice-audio:
    - `probe` → status dependensi Python (yaml/cv2/numpy/
      faster_whisper/onnxruntime), FFmpeg/ffprobe, model Whisper dari
      config + status cache-nya, daftar yang kurang. Tidak mengimpor
      engine berat, jadi tetap jalan sebelum requirements terpasang.
    - `clip` → request JSON dari stdin (`inputPath`, `outputDir`,
      `engine` single/dual/multi/auto, `hookText`, `clipDuration`,
      `maxClips`); respons JSON berisi daftar klip hasil + judul,
      `successClips`/`totalClips`. Progress engine diarahkan ke
      stderr agar stdout murni JSON. Non-interaktif: tidak ada prompt
      `input()` (probe hardware interaktif clipforge tidak dipakai;
      engine/durasi/maks klip di-override dari request).
  - `requirements.txt` — dependensi asli clip-pro **tanpa gradio**,
    dengan peringatan eksplisit: stack-nya berat (faster-whisper +
    ctranslate2 + tokenizers, OpenCV, ONNX Runtime), bukan ringan.
  - `README.md` — cara kerja dan dependensi sidecar.
- `src-tauri/src/clipper.rs` — dua Tauri command mengikuti pola
  `audio.rs`:
  - `clipper_probe` → status dependensi dari sidecar.
  - `run_clipper(request)` → validasi path/engine/durasi/maks klip,
    lalu menjalankan sidecar. Python dari `LEMO_PYTHON` → `python3`
    → `python`; lokasi sidecar dari `LEMO_CLIP_PRO_DIR`, folder kerja,
    atau folder executable.
- `src/lib/clipper.ts` — wrapper `invoke` + tipe probe/request/hasil.
- `src/pages/ClipperPage.tsx` — halaman Clipper: path video, folder
  output, hook text opsional, pilihan engine, durasi klip, maks klip,
  tombol **Check dependencies** (probe) dan **Make clips**, tampilan
  hasil klip + judul atau error.

## Yang diubah

- `src-tauri/src/lib.rs` — `pub mod clipper;` + dua command
  didaftarkan di `invoke_handler`.
- `src/App.tsx` — route `/clipper`.
- `src/components/AppLayout.tsx` — menu "Clipper" di grup Production.
- `src/App.css` — styling minimal halaman Clipper di akhir file.

## Cara menjalankan

```sh
pip install -r sidecars/clip-pro/requirements.txt   # berat, lihat README sidecar
# FFmpeg + ffprobe harus ada di PATH
npm install
npm run tauri dev
```

Lalu buka menu **Clipper**, klik **Check dependencies** dulu. Model
Whisper (`base` di `config.yaml`) diunduh otomatis saat pertama kali
dipakai; model wajah YuNet juga diunduh engine saat dibutuhkan.

## Verifikasi yang sudah dijalankan (19 Desember 2026, Linux)

- `cli.py probe` dengan Python sistem 3.12.3: jalan, melaporkan apa
  adanya — `ready: false`, yang kurang `opencv-python-headless`,
  `faster-whisper`, `onnxruntime` (yaml + numpy ada, FFmpeg/ffprobe
  ada, model `base` belum ter-cache). Dependensi raksasa sengaja
  tidak diinstall hanya demi tes.
- Jalur error JSON: input tidak ada → `{"ok": false, "error":
  "FileNotFoundError: ..."}` exit 1; engine tidak dikenal → error
  jelas exit 1; input ada tapi dependensi kurang → error menyebut
  paket yang harus diinstall, exit 1.
- Unit tanpa model: `keyword_detector` menemukan 1 hit "rahasia" dari
  segmen uji dan `make_clips_from_hits` menghasilkan klip (0–45 dtk);
  `dictionary_manager.load_dictionary` memuat kamus (15 replacements).
  Semua file Python sidecar lulus `py_compile`.
- Tes unit `clipper.rs` (3 tes: default engine auto, penolakan
  path/engine/range buruk, parsing respons ok/error) lulus lewat
  harness sementara di luar repo, pola Captions/Audio, karena
  `cargo check` penuh `src-tauri` di Linux ini berhenti di `gdk-3.0`.
  Di Windows pemilik repo jalankan `cargo test` di `src-tauri`.
- Regresi Captions: `cargo test --no-default-features` di
  `crates/caption-core` tetap **112 tes lulus, 0 gagal**.
- `npm run build` (tsc + vite): **lulus**, termasuk halaman Clipper.
- Artefak build (`dist/`, `__pycache__`) dibersihkan. Font `.ttf`
  dan `icon.ico` di salinan lokal tidak disentuh.
- **Belum terbukti**: render klip end-to-end (butuh faster-whisper +
  OpenCV + ONNX + model Whisper terunduh) dan kompilasi penuh Tauri
  di Windows.

## Batasan & langkah berikutnya

1. Dependensi berat + model Whisper/YuNet diunduh saat runtime;
   sidecar belum dibundel ke installer dan Python belum di-embed
   (sama seperti Audio). Untuk distribusi: PyInstaller/venv bundel
   atau unduhan model terkelola di Settings.
2. Input masih path teks; tambahkan file/folder picker Tauri.
3. `clip` berjalan sinkron tanpa progress streaming; untuk video
   panjang tambahkan event progress dari stderr engine ke UI.
4. Batch mode clip-pro belum diekspos ke UI (engine-nya ada di
   `clipforge.run_batch`).
5. Sambungkan hasil Clipper ke Captions/Audio/Affiliate supaya klip
   bisa langsung diberi caption karaoke dan masuk workflow posting.

## Daftar file untuk push parent

Baru:
- `sidecars/clip-pro/cli.py`
- `sidecars/clip-pro/clipforge.py`
- `sidecars/clip-pro/config.yaml`
- `sidecars/clip-pro/dictionary/kamus.json`
- `sidecars/clip-pro/dictionary/stopwords_id.txt`
- `sidecars/clip-pro/dictionary_manager.py`
- `sidecars/clip-pro/face_tracker.py`
- `sidecars/clip-pro/frame_renderer.py`
- `sidecars/clip-pro/hook_builder.py`
- `sidecars/clip-pro/keyword_detector.py`
- `sidecars/clip-pro/README.md`
- `sidecars/clip-pro/reframe_engine.py`
- `sidecars/clip-pro/reframe_engines.py`
- `sidecars/clip-pro/requirements.txt`
- `sidecars/clip-pro/system_probe.py`
- `src-tauri/src/clipper.rs`
- `src/lib/clipper.ts`
- `src/pages/ClipperPage.tsx`
- `CLIPPER-MERGE-NOTES.md`

Berubah sejak commit Audio:
- `src-tauri/src/lib.rs`
- `src/App.tsx`
- `src/components/AppLayout.tsx`
- `src/App.css`
