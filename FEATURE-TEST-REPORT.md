# Laporan Uji Fitur Lemo Studio Gabungan

Tanggal uji: 19 Desember 2026. Mesin: Linux VM (Node 24.22.1, npm 10.9.4,
cargo 1.100.1, Python 3.12.3, FFmpeg 8.1.2). Tidak ada kode yang diubah
selama pengujian ini; hanya file laporan ini yang ditulis.

Status: **terbukti** = dijalankan nyata di mesin ini dan hasilnya sesuai;
**gagal** = dijalankan dan hasilnya salah/error; **belum teruji** = tidak
bisa dibuktikan di Linux ini.

## Tabel hasil

| Fitur | Cara uji | Hasil persis | Status |
|---|---|---|---|
| Frontend build | `npm run build` (tsc + vite) | Lulus, built in 2.00s; peringatan chunk >500 kB (ort/wasm 23,9 MB) | terbukti |
| Frontend lint | `npm run lint` (oxlint) | 0 error, 2 warning react-hooks exhaustive-deps (salah satunya AffiliateWorkflowPage.tsx:242) | terbukti |
| Halaman web | `vite preview` + curl `/`, `/captions`, `/skills`, `/audio`, `/clipper` | Semua HTTP 200 (shell SPA 639 B). Screenshot tidak bisa: tidak ada browser headless di VM. `invoke` Tauri tidak tersedia di browser biasa, jadi halaman yang memanggil command akan error di luar app | terbukti (sebatas shell) |
| Tes JS bawaan | `npm run test:animation` | 22 tes lulus, 0 gagal | terbukti |
| Captions engine | `cargo test -p caption-core --no-default-features` | 112 tes lulus, 0 gagal | terbukti |
| Captions render .ass | Harness Rust di /tmp memanggil `render_ass_with_preset` dari words-json contoh, 3 preset | kata-tebal-putih 1111 B/4 Dialogue, baris-neon-mint 950 B/4, tekan-besar 988 B/4; PlayRes 1080×1920, teks uppercase sesuai preset | terbukti |
| Captions burn-in | FFmpeg `ass` filter + fontsdir ke video uji 540×960 | MP4 2,0 dtk terbentuk (11.110 B) | terbukti (jalur FFmpeg manual, bukan dari UI) |
| Galeri caption visual | Skrip banding `captionPresetStyles.ts` vs `crates/caption-core/presets/*.json` | 12/12 preset ada; warna text/highlight/outline + uppercase semua cocok, 0 mismatch | terbukti (data; tampilan visual belum dilihat mata) |
| Audio sidecar | venv /tmp→workspace, `cli.py presets` + `process` WAV sine 220 Hz + hum 50/100 Hz, hum+EQ affiliate_shorts+compressor affiliate+mastering | Output terbentuk; LUFS −25,53 → −14,00 (target tercapai); rasio hum 50/220 Hz 0,375 → 0,0048; input hilang → JSON error exit 1 | terbukti |
| Audio tanpa dependensi | `cli.py presets` dengan Python sistem (tanpa soundfile) | **Traceback Python mentah** (ModuleNotFoundError), bukan JSON error rapi | gagal (pesan error) |
| Clipper probe | `cli.py probe` Python sistem | `ready:false`, kurang opencv-python-headless, faster-whisper, onnxruntime; ffmpeg/ffprobe ada; model base belum ter-cache | terbukti (probe jujur) |
| Clipper error JSON | `clip` input hilang; engine tidak dikenal | Keduanya `{"ok":false,...}` exit 1, pesan jelas | terbukti |
| Clipper unit | `find_keyword_hits` + `make_clips_from_hits` + kamus | Hit "rahasia" bobot 10; klip 5,0–50,0 dtk (45 dtk); kamus 15 replacements, 345 stopwords; py_compile semua file lulus | terbukti |
| Clipper render end-to-end | — | Stack berat (faster-whisper/OpenCV/ONNX + model) sengaja tidak diinstall | belum teruji |
| Skills indeks | Validasi `resources/skills/skills.json` + file di disk | skillCount 41, entri 42 (41 + aturan-global), 172 file terdaftar, 0 hilang | terbukti |
| Skills kategori | Cek mapping `skillCategories.ts` vs id indeks | 41/41 skill terpetakan (aturan-global memang di luar kategori) | terbukti |
| Skills baca isi | Baca hook-naskah-video + aturan-global.md dari disk | hook 5.601 char terbaca; aturan global 435 char, memuat "keranjang kiri bawah" | terbukti (jalur file; command Tauri belum) |
| App Tauri penuh (Linux) | `cargo test --manifest-path src-tauri/Cargo.toml` | Berhenti di `gdk-sys`: Package gdk-3.0 was not found (exit 101) | belum teruji di Linux |
| App Tauri penuh (Windows) | CI GitHub Actions (dari konteks parent) | App terkompilasi di Windows; 101 tes lulus, 4 tes creative_treatment gagal lalu diperbaiki; run perbaikan sedang berjalan saat laporan ini dibuat — belum diklaim hijau | terbukti sebagian (CI) |
| Whisper transkripsi (captions-whisper) | — | Fitur opsional mati default; butuh cmake/clang + model | belum teruji |
| Generate video AI, posting otomatis | — | Provider masih mock; modul posting belum ada | belum teruji / belum ada |

## Bug / temuan

1. **Audio sidecar crash tidak rapi bila dependensi belum terpasang.**
   `sidecars/voice-audio/cli.py` mengimpor engine di level atas, jadi
   `presets`/`process` melempar traceback Python mentah, bukan JSON
   `{"ok":false}` seperti clipper. Di app, user akan melihat pesan
   "Audio sidecar returned invalid output. stderr: Traceback..." —
   membingungkan. Perbaikan: bungkus impor, balas JSON error berisi
   perintah `pip install -r requirements.txt`.
2. **Sidecar tidak ikut bundle installer.** `tauri.conf.json`
   `bundle.resources` hanya memuat `../resources/skills`. Folder
   `sidecars/` tidak dibundel, jadi app hasil installer tidak akan
   menemukan `cli.py` kecuali folder sidecars disalin manual di samping
   exe. Ini risiko terbesar agar Audio/Clipper "bekerja di app nanti".
3. **Pencarian Python di Windows rapuh.** Kandidatnya `LEMO_PYTHON` →
   `python3` → `python`. Di Windows, `python3` sering stub Microsoft
   Store yang membuka Store/gagal aneh, dan launcher `py` tidak dicoba.
   Tambahkan `py` dan validasi `--version` sebelum memakai kandidat.
4. **Dependensi Python tidak dikelola app.** Audio butuh
   numpy/scipy/soundfile/pyloudnorm, Clipper stack yang jauh lebih
   berat; tidak ada installer/venv bawaan. Probe clipper sudah jujur,
   audio belum (lihat bug 1).
5. **Lint warning** react-hooks exhaustive-deps (2) di halaman bawaan —
   bukan error, tapi bisa menyebabkan efek basi di AffiliateWorkflow.
6. **Bundle frontend besar**: chunk ort/wasm 23,9 MB ikut build;
   pertimbangkan code-splitting/lazy-load background removal.

## Rekomendasi urutan perbaikan

1. Bundel `sidecars/` sebagai Tauri resource + sesuaikan pencarian path
   ke resource dir (seperti skills), supaya installer mandiri.
2. Rapikan error dependensi audio (JSON + petunjuk install) dan tambah
   kandidat Python `py` + cek versi di Windows.
3. Sediakan venv/dependensi sidecar saat instalasi pertama (atau
   PyInstaller sidecar) agar user tidak install manual.
4. Tunggu CI Windows hijau penuh, lalu buat installer dan uji manual
   tiap halaman di Windows pemilik repo (invoke Tauri hanya terbukti
   di sana).
5. Uji Clipper end-to-end sekali dengan stack berat + model di mesin
   pemilik; uji Whisper captions bila fitur itu mau diaktifkan.
6. Bersihkan 2 warning lint dan code-split chunk wasm besar.
