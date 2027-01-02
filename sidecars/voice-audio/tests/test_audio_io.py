import sys
import tempfile
import unittest
from pathlib import Path

import numpy as np
import soundfile as sf

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from audio_engine.audio_io import read_wav


class ReadWavTests(unittest.TestCase):
    def write_and_read(self, *, format_name, subtype):
        samples = np.column_stack(
            [
                np.linspace(-0.5, 0.5, 4800),
                np.linspace(0.5, -0.5, 4800),
            ]
        )
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "hujan1.wav"
            sf.write(path, samples, 48000, format=format_name, subtype=subtype)
            info = sf.info(path)
            buffer = read_wav(path)

        self.assertEqual(info.format, format_name)
        self.assertEqual(info.subtype, subtype)
        self.assertEqual(buffer.sample_rate, 48000)
        self.assertEqual(buffer.samples.shape, (4800, 2))
        self.assertEqual(buffer.subtype, subtype)
        self.assertTrue(np.isfinite(buffer.samples).all())

    def test_ffmpeg_pcm24_wave_format_extensible_is_accepted(self):
        # Konverter menulis pcm_s24le lewat FFmpeg; libsndfile
        # melaporkan wadahnya sebagai WAVEX, bukan WAV.
        self.write_and_read(format_name="WAVEX", subtype="PCM_24")

    def test_common_wav_containers_and_subtypes_are_accepted(self):
        cases = [
            ("WAV", "PCM_U8"),
            ("WAV", "PCM_16"),
            ("WAV", "PCM_24"),
            ("WAV", "PCM_32"),
            ("WAV", "FLOAT"),
            ("WAV", "DOUBLE"),
            ("WAV", "ULAW"),
            ("WAV", "ALAW"),
            ("WAVEX", "PCM_16"),
            ("WAVEX", "PCM_32"),
            ("WAVEX", "FLOAT"),
            ("RF64", "PCM_24"),
            ("RF64", "FLOAT"),
        ]
        for format_name, subtype in cases:
            with self.subTest(format=format_name, subtype=subtype):
                self.write_and_read(format_name=format_name, subtype=subtype)


if __name__ == "__main__":
    unittest.main()
