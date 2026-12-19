# File picker + bahasa Indonesia (Clipper & Audio) — catatan lokal

Belum di-commit/push. Keputusan push di tangan pengguna.

## Yang diubah

- Plugin dialog resmi Tauri v2:
  - `src-tauri/Cargo.toml`: `tauri-plugin-dialog = "2"` (ter-resolve 2.8.4 di Cargo.lock).
  - `src-tauri/src/lib.rs`: `.plugin(tauri_plugin_dialog::init())` di builder.
  - `src-tauri/capabilities/default.json`: permission `dialog:default`.
  - `package.json` + `package-lock.json`: `@tauri-apps/plugin-dialog` ^2.9.0
    (terpasang 2.9.0, cocok dengan `@tauri-apps/api` 2.12.0).
- Baru: `src/lib/filePicker.ts` — `pickFile` / `pickFolder` / `pickSavePath`.
  Di luar Tauri (browser/screenshot) mengembalikan `null` tanpa error, jadi
  input path manual tetap jalan. Batal memilih juga `null`.
- `src/pages/ClipperPage.tsx`: tombol "Pilih video…" (filter
  mp4/mov/mkv/webm/avi) dan "Pilih folder…" (directory); input manual tetap
  ada. Seluruh teks UI bahasa Indonesia, judul "Potong Jadi Shorts",
  tombol "Cek kesiapan" / "Buat klip", pesan siap/belum siap diterjemahkan.
- `src/pages/AudioPage.tsx`: tombol "Pilih file WAV…" (filter wav) dan
  "Simpan sebagai…" (save dialog filter wav; nama awal dari output yang
  sudah diisi, atau `<input>-processed.wav` bila output kosong). Seluruh
  teks UI bahasa Indonesia.
- `src/App.css`: class baru `.path-field` (flex input + tombol) saja.
- `src/components/AppLayout.tsx`: breadcrumb `/clipper` jadi
  "Potong Jadi Shorts" supaya sama dengan judul halaman.

## File persis untuk push (perubahan ini)

- `package.json`
- `package-lock.json`
- `src-tauri/Cargo.toml`
- `src-tauri/Cargo.lock`
- `src-tauri/src/lib.rs`
- `src-tauri/capabilities/default.json`
- `src/lib/filePicker.ts` (baru)
- `src/pages/ClipperPage.tsx`
- `src/pages/AudioPage.tsx`
- `src/App.css`
- `src/components/AppLayout.tsx`
- `FILE-PICKER-NOTES.md` (file ini)

Catatan: beberapa file di atas (App.css, lib.rs, Cargo.toml/lock,
AppLayout.tsx, kedua halaman) juga memuat perubahan antrean sebelumnya yang
belum ada di HEAD lokal; daftar ini adalah file yang disentuh perubahan
picker, bukan diff bersih terhadap HEAD.

## Hasil tes

- `npm run build` (tsc + vite): lulus.
- `npx oxlint` pada filePicker/ClipperPage/AudioPage: 0 warning/error.
- Screenshot dev server + mock Tauri (dialog di-mock mengembalikan path):
  klik keempat tombol picker terbukti mengisi input yang benar, "Cek
  kesiapan" menampilkan "Siap dipakai…", tanpa error halaman.
  - `~/workspace/lemo-ui-screenshots/08-clipper-picker.png`
  - `~/workspace/lemo-ui-screenshots/09-audio-picker.png`
- `cargo check`: TIDAK terverifikasi di sini. Toolchain ada
  (`~/.cargo/bin/cargo` 1.100.1) tapi build berhenti di dependensi sistem
  Linux `gdk-3.0` yang tidak terpasang, sebelum sampai ke kode aplikasi.
  Cargo.lock sempat ter-update (tauri-plugin-dialog 2.8.4 masuk).

## Batasan jujur

- Dialog file asli Windows belum terbukti; yang terbukti baru wiring JS
  (tombol → helper → plugin invoke → input terisi) lewat mock.
- Compile Rust plugin dialog dibuktikan oleh CI Windows setelah push,
  lalu dialog aslinya diuji pengguna di installer berikutnya.
- Helper menelan error dialog (mengembalikan `null`): kalau permission
  bermasalah, tombol akan diam saja tanpa pesan. Input manual tetap bisa
  dipakai sebagai jalan keluar.
