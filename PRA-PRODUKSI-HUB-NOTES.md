# Pra-Produksi Hub

Wajah baru halaman Pra-Produksi sesuai visualisasi yang disetujui user:
hub persiapan dengan alur 1 Pilih gaya, 2 Siapkan bahan, 3 Brief &
checklist, 4 Bikin Video Afiliasi.

Kartu Mode Video Saya, Unduh File, dan Konverter menaut ke halaman
aslinya. Brief & Checklist Proyek merangkum rencana aktif dan membuka
editor lama (formulir 8 kolom + checklist + referensi skill) sebagai
bagian yang bisa dibuka/tutup; data localStorage `lemo-preproduction-v1`
tidak dihapus atau diubah formatnya.

Skill Preset Aktif dibaca dari kunci `lemo.selectedSkillPreset` yang
sama dengan halaman Skills dan judulnya dicocokkan ke katalog skill;
bila belum ada preset, kartu menyatakan jujur belum dipilih. Aset
Terakhir dan Target Posting dibaca dari brief aktif (kolom aset,
platform, jadwal), dengan keadaan kosong yang jujur.

Halaman Mode Video Saya (`/pra-produksi/mode-video`) tidak diubah.
