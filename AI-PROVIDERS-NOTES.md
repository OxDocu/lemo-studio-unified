# Multi API key Gemini + Groq

- Settings: daftar key Gemini (tambah/hapus/tes per key), status
  aktif/siaga/habis kuota 429/bermasalah/belum dites, saklar rotasi
  otomatis, key tersamar, tersimpan hanya di localStorage perangkat.
- Key lama otomatis jadi Key 1 (migrasi dari slot lama).
- PENTING: batas kuota Gemini berlaku per project, bukan per key.
  Beberapa key dalam project yang sama berbagi kuota, jadi multi-key
  TIDAK menambah kuota harian; gunanya cadangan bila key bermasalah/
  ditolak. Key dari project berbeda barulah kuotanya terpisah.
- 429 menandai key habis kuota + cooldown sampai tengah malam lokal,
  lalu mencoba key berikutnya; 400/401/403 menandai bermasalah.
- Urutan teks: Gemini rotasi -> Groq -> generator lokal (pemanggil).
  Groq OpenAI-compatible JSON mode, skema yang sama divalidasi lokal.
  Model default openai/gpt-oss-120b (llama-3.3-70b-versatile sudah
  dihentikan untuk free/developer sejak 16 Agustus 2026).
- Suara AI (TTS) ikut rotasi key Gemini; baca foto produk tetap
  Gemini. Groq hanya teks: brief, script, storyboard, koreksi transkrip.
- Tidak ada key asli di repo; tes memakai key palsu + mock fetch.
