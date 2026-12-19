# Voice Audio sidecar

Engine audio dari repo `voice-audio-studio`, digabung ke Lemo Studio
sebagai sidecar Python lokal. Yang disalin hanya `audio_engine/`
(bagian proses: hum removal, noise reduction, breath reduction, EQ,
compressor, mastering, analyzer, audio I/O) beserta preset JSON-nya.
GUI Tkinter, folder `output/` (WAV hasil), benchmark, dan tooling
evaluasi tidak ikut.

`cli.py` adalah wrapper JSON in/out yang dipanggil Tauri:

```sh
python cli.py presets
echo '{"inputPath":"in.wav","outputPath":"out.wav","mastering":true}' \
  | python cli.py process
```

Dependensi (tanpa matplotlib/sounddevice yang hanya dipakai GUI):

```sh
pip install -r requirements.txt
```
