# Clipper sidecar (clip-pro)

Mesin pemotong video panjang 16:9 menjadi klip Shorts 9:16 dari repo
`clip-pro` (ClipForge), digabung ke Lemo Studio sebagai sidecar Python
lokal. UI Gradio lama, model, dan folder output/temp tidak disalin.

## Cara kerja

Aplikasi Tauri menjalankan `cli.py` sebagai proses lokal, mengirim satu
request JSON lewat stdin, dan membaca satu respons JSON dari stdout
(progress engine diarahkan ke stderr).

- `python cli.py probe` — cek dependensi Python, FFmpeg/ffprobe, dan
  cache model Whisper tanpa mengimpor engine berat.
- `python cli.py clip` — request JSON:
  `{"inputPath", "outputDir", "engine", "hookText", "clipDuration", "maxClips"}`
  (`engine`: `single`/`dual`/`multi`/`auto`). Respons berisi daftar klip
  hasil beserta judulnya.

Alur engine aslinya tetap: transkrip faster-whisper (word timestamps,
bahasa Indonesia), normalisasi kamus, deteksi keyword untuk memilih
segmen (fallback potong per durasi), smart reframe mengikuti wajah,
hook overlay, subtitle ASS kata-per-kata, render FFmpeg 1080×1920.
Konfigurasi di `config.yaml` (durasi klip, model Whisper, keyword,
hook, reframe).

## Dependensi

Berat, jangan dianggap ringan:

```sh
pip install -r requirements.txt
```

plus FFmpeg + ffprobe di PATH. Model Whisper (`base` secara default)
diunduh otomatis saat pertama kali dipakai. Model deteksi wajah YuNet
juga diunduh engine saat dibutuhkan.
