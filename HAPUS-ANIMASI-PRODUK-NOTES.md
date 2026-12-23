# Hapus Animasi Produk — catatan

23 Desember 2026, atas permintaan pengguna: fitur Animasi Produk dihapus
dari app.

- Menu sidebar mode sederhana dan lanjutan: item Animasi Produk dihapus.
- Route `/animasi-produk` dan import halamannya dihapus dari `src/App.tsx`;
  URL lama jatuh ke Beranda (route `*`).
- Nama halaman di breadcrumb dihapus; ikon `Images` yang tak terpakai
  dibuang dari import.
- Beranda dan bantuan tidak mereferensi Animasi Produk (dicek).
- Proyek lama tidak disentuh: tidak ada data proyek yang mereferensi
  halaman ini.

Sisa dorman yang sengaja tidak dihapus di batch ini: file halaman
`src/pages/ProductAnimationPage.tsx`, `src/pages/productAnimation.css`,
`src/lib/productAnimation.ts`, dan backend Rust
`src-tauri/src/product_animation.rs` + command `render_product_animation`.
Semuanya tidak lagi terjangkau dari UI; menghapusnya butuh penghapusan file
di repo (push snapshot tidak mendukung deletion) dan menyentuh Rust,
jadi ditinggalkan sebagai kode mati yang aman.
