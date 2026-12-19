import { useEffect, useState } from 'react'
import { AudioLines, FolderOpen, Save, TriangleAlert } from 'lucide-react'
import { PageHeading } from '../components/PageHeading'
import {
  listAudioPresets,
  processAudio,
  type AudioPresets,
  type ProcessAudioResult,
} from '../lib/audio'
import { pickFile, pickSavePath } from '../lib/filePicker'

function formatDb(value: number | null, unit: string): string {
  return value === null ? '—' : `${value.toFixed(1)} ${unit}`
}

/** Suggest "<name>-processed.wav" next to the input file. */
function suggestedOutputPath(inputPath: string): string {
  const trimmed = inputPath.trim()
  if (!trimmed) return ''
  return /\.wav$/i.test(trimmed)
    ? trimmed.replace(/\.wav$/i, '-processed.wav')
    : `${trimmed}-processed.wav`
}

export function AudioPage() {
  const [presets, setPresets] = useState<AudioPresets | null>(null)
  const [inputPath, setInputPath] = useState('')
  const [outputPath, setOutputPath] = useState('')
  const [humRemoval, setHumRemoval] = useState(true)
  const [noiseReduction, setNoiseReduction] = useState(false)
  const [breathReduction, setBreathReduction] = useState(false)
  const [eqPreset, setEqPreset] = useState('')
  const [compressorPreset, setCompressorPreset] = useState('')
  const [mastering, setMastering] = useState(true)
  const [targetLufs, setTargetLufs] = useState(-14)
  const [result, setResult] = useState<ProcessAudioResult | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    listAudioPresets()
      .then(setPresets)
      .catch((loadError: unknown) => {
        setError(
          `Preset audio gagal dimuat: ${loadError instanceof Error ? loadError.message : String(loadError)}`,
        )
      })
  }, [])

  async function handlePickInput() {
    const picked = await pickFile([{ name: 'Audio WAV', extensions: ['wav'] }], {
      title: 'Pilih file WAV yang mau dibersihkan',
      defaultPath: inputPath,
    })
    if (picked) setInputPath(picked)
  }

  async function handlePickOutput() {
    const picked = await pickSavePath(
      [{ name: 'Audio WAV', extensions: ['wav'] }],
      {
        title: 'Simpan hasil sebagai',
        defaultPath: outputPath.trim() || suggestedOutputPath(inputPath),
      },
    )
    if (picked) setOutputPath(picked)
  }

  async function handleProcess() {
    setBusy(true)
    setError('')
    try {
      setResult(
        await processAudio({
          inputPath,
          outputPath,
          humRemoval,
          noiseReduction,
          breathReduction,
          eqPreset: eqPreset || null,
          compressorPreset: compressorPreset || null,
          mastering,
          targetLufs,
          maxTruePeakDbtp: -1,
        }),
      )
    } catch (processError) {
      setResult(null)
      setError(
        processError instanceof Error ? processError.message : String(processError),
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="audio-page">
      <PageHeading
        eyebrow="VOICE AUDIO STUDIO, SEKARANG DI DALAM LEMO"
        title="Audio"
        description="Bersihkan rekaman suara WAV: hilangkan dengung, atur EQ dan kompresor, lalu ratakan keras suaranya pakai mastering."
      />

      {error && (
        <p className="storage-notice" role="alert">
          <TriangleAlert size={15} /> {error}
        </p>
      )}

      <section className="audio-panel">
        <div className="form-field">
          <span>File WAV yang mau dibersihkan</span>
          <div className="path-field">
            <input
              value={inputPath}
              onChange={(event) => setInputPath(event.target.value)}
              placeholder="C:\recordings\voice.wav"
              spellCheck={false}
              aria-label="File WAV yang mau dibersihkan"
            />
            <button
              type="button"
              className="button button-secondary"
              onClick={handlePickInput}
              disabled={busy}
            >
              <FolderOpen size={15} /> Pilih file WAV…
            </button>
          </div>
        </div>
        <div className="form-field">
          <span>Simpan hasil sebagai</span>
          <div className="path-field">
            <input
              value={outputPath}
              onChange={(event) => setOutputPath(event.target.value)}
              placeholder="C:\recordings\voice-processed.wav"
              spellCheck={false}
              aria-label="Simpan hasil sebagai"
            />
            <button
              type="button"
              className="button button-secondary"
              onClick={handlePickOutput}
              disabled={busy}
            >
              <Save size={15} /> Simpan sebagai…
            </button>
          </div>
          <small>File aslinya tidak akan ditimpa.</small>
        </div>

        <div className="audio-options">
          <label>
            <input
              type="checkbox"
              checked={humRemoval}
              onChange={(event) => setHumRemoval(event.target.checked)}
            />{' '}
            Hilangkan dengung (50–200 Hz)
          </label>
          <label>
            <input
              type="checkbox"
              checked={noiseReduction}
              onChange={(event) => setNoiseReduction(event.target.checked)}
            />{' '}
            Kurangi noise
          </label>
          <label>
            <input
              type="checkbox"
              checked={breathReduction}
              onChange={(event) => setBreathReduction(event.target.checked)}
            />{' '}
            Kurangi suara napas
          </label>
          <label>
            <input
              type="checkbox"
              checked={mastering}
              onChange={(event) => setMastering(event.target.checked)}
            />{' '}
            Mastering keras suara
          </label>
        </div>

        <div className="audio-presets">
          <label className="form-field">
            <span>Preset EQ</span>
            <select
              value={eqPreset}
              onChange={(event) => setEqPreset(event.target.value)}
            >
              <option value="">Tidak pakai</option>
              {presets?.eqPresets.map((preset) => (
                <option key={preset.key} value={preset.key}>
                  {preset.name}
                </option>
              ))}
            </select>
          </label>
          <label className="form-field">
            <span>Preset kompresor</span>
            <select
              value={compressorPreset}
              onChange={(event) => setCompressorPreset(event.target.value)}
            >
              <option value="">Tidak pakai</option>
              {presets?.compressorPresets.map((preset) => (
                <option key={preset.key} value={preset.key}>
                  {preset.name}
                </option>
              ))}
            </select>
          </label>
          <label className="form-field">
            <span>Target keras suara (LUFS)</span>
            <input
              type="number"
              min={-70}
              max={-5}
              step={0.5}
              value={targetLufs}
              onChange={(event) => setTargetLufs(Number(event.target.value))}
              disabled={!mastering}
            />
          </label>
        </div>

        <div className="captions-actions">
          <button
            type="button"
            className="button button-primary"
            onClick={handleProcess}
            disabled={busy || !inputPath.trim() || !outputPath.trim()}
          >
            <AudioLines size={15} /> {busy ? 'Lagi memproses…' : 'Proses audio'}
          </button>
        </div>

        {result && (
          <div className="audio-result">
            <p>
              <strong>Selesai:</strong> {result.outputPath}
            </p>
            <p>Langkah: {result.steps.join(' → ') || 'tidak ada'}</p>
            <p>
              Keras suara {formatDb(result.before.integrated_lufs, 'LUFS')} →{' '}
              {formatDb(result.after.integrated_lufs, 'LUFS')} · Puncak{' '}
              {formatDb(result.before.true_peak_dbtp, 'dBTP')} →{' '}
              {formatDb(result.after.true_peak_dbtp, 'dBTP')} · Noise floor{' '}
              {formatDb(result.before.noise_floor_dbfs, 'dBFS')} →{' '}
              {formatDb(result.after.noise_floor_dbfs, 'dBFS')}
            </p>
          </div>
        )}
      </section>
    </div>
  )
}
