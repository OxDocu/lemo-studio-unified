# Perbaikan 3 Risiko Terbesar (hasil FEATURE-TEST-REPORT.md)

Tanggal: 19 Desember 2026. Belum di-commit/push oleh penulis catatan ini.

## 1. Sidecar ikut bundle installer

- `src-tauri/tauri.conf.json`: `bundle.resources` sekarang memuat
  `../resources/skills` → `skills`,
  `../sidecars/voice-audio` → `sidecars/voice-audio`, dan
  `../sidecars/clip-pro` → `sidecars/clip-pro`.
- Isi yang dibundel hanya kode + preset/config/kamus yang memang ada di
  folder sidecar (voice-audio 16 file, clip-pro 15 file). Tidak ada
  `__pycache__`/output/model; `__pycache__/` dan `*.pyc` ditambahkan ke
  `.gitignore` agar tidak ikut ter-commit setelah menjalankan sidecar.
- Pencarian `cli.py` dipindah ke helper bersama
  `src-tauri/src/python_sidecar.rs::sidecar_cli_path` dengan urutan:
  env override (`LEMO_VOICE_AUDIO_DIR` / `LEMO_CLIP_PRO_DIR`) →
  Tauri resource dir (`app.path().resource_dir()`, pola skills.rs) →
  cwd → ancestor executable → manifest dir (dev/cargo test).
- Command `list_audio_presets`, `process_audio`, `clipper_probe`,
  `run_clipper` sekarang menerima `tauri::AppHandle` (diinjeksi Tauri,
  frontend tidak berubah).

## 2. Error audio rapi

- `sidecars/voice-audio/cli.py` memeriksa dependensi
  (numpy/scipy/soundfile/pyloudnorm) dengan `importlib.util.find_spec`
  sebelum mengimpor engine, dan membungkus impor engine dengan
  `except ImportError`. Dependensi kurang/rusak sekarang menghasilkan
  `{"ok": false, "error": "... pip install -r requirements.txt ...",
  "missing": [...]}` + exit 1, bukan traceback mentah.

## 3. Pencarian Python Windows

- Helper bersama `python_sidecar::find_python` dipakai audio + clipper.
  Urutan kandidat: `LEMO_PYTHON` (otomatis tambah `-3` bila menunjuk
  launcher `py`) → `py -3` → `python` → `python3` terakhir.
- Setiap kandidat divalidasi dengan benar-benar menjalankannya
  (`-c` mencetak versi + `sys.executable`); hanya Python 3.x yang
  diterima. Stub Microsoft Store (path `WindowsApps` + cek versi
  gagal) ditolak eksplisit; Python Store asli yang menjawab versi
  dengan benar tetap diterima.
- Bila semua gagal, pesan error merinci kandidat yang dicoba dan
  menyarankan installer python.org / `LEMO_PYTHON`.

## Tes persis

- Audio tanpa dependensi (Python sistem, soundfile+pyloudnorm belum
  ada): `presets` dan `process` sama-sama membalas JSON
  `{"ok": false, ... "missing": ["soundfile", "pyloudnorm"]}` exit 1.
- Audio dengan venv berdependensi: `presets` ok (2 EQ + 2 compressor);
  `process` WAV sine 220 Hz + hum 50/100 Hz, hum+EQ
  affiliate_shorts+compressor affiliate+mastering → ok, LUFS
  −16,57 → −14,00.
- Harness /tmp (stub Tauri) mengompilasi `python_sidecar.rs` +
  `audio.rs` + `clipper.rs` apa adanya: **11 tes lulus** (3 unit
  python_sidecar: urutan kandidat, parse versi, deteksi stub; 3 audio;
  3 clipper; find_python menemukan interpreter nyata; lokasi sidecar
  via env override).
- `npm run build` lulus (peringatan chunk besar lama tetap ada).
- `cargo test` caption-core `--no-default-features`: **112 lulus**.
- `tauri.conf.json` valid JSON; ketiga folder resource ada di disk dan
  bersih dari `__pycache__`/`.pyc`/WAV/model.
- Artefak build dibersihkan (`dist/`, target caption-core, pycache).

## Batasan tersisa

- Dependensi Python tetap belum di-embed: user tetap perlu install
  Python 3 + `pip install -r sidecars/<nama>/requirements.txt` sekali
  (sekarang pesan error-nya yang memandu). Venv/PyInstaller adalah
  langkah berikutnya.
- Bundle installer belum dibuktikan end-to-end di sini; buktinya
  adalah build NSIS + jalankan app terinstall di Windows (CI Windows
  sudah hijau untuk kompilasi+tes sebelum perubahan ini; perubahan ini
  perlu run CI berikutnya).
- `python3` di Windows yang merupakan stub akan tetap dicoba terakhir
  dan ditolak oleh validasi, bukan dihindari sepenuhnya.

## File untuk push parent

Baru: `src-tauri/src/python_sidecar.rs`, `RISK-FIX-NOTES.md`.
Berubah: `src-tauri/tauri.conf.json`, `src-tauri/src/lib.rs`
(registrasi modul), `src-tauri/src/audio.rs`,
`src-tauri/src/clipper.rs`, `sidecars/voice-audio/cli.py`,
`.gitignore`.
