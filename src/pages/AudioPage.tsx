import { useEffect, useState } from 'react'
import { AudioLines, TriangleAlert } from 'lucide-react'
import { PageHeading } from '../components/PageHeading'
import {
  listAudioPresets,
  processAudio,
  type AudioPresets,
  type ProcessAudioResult,
} from '../lib/audio'

function formatDb(value: number | null, unit: string): string {
  return value === null ? '—' : `${value.toFixed(1)} ${unit}`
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
          `Could not load audio presets: ${loadError instanceof Error ? loadError.message : String(loadError)}`,
        )
      })
  }, [])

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
        eyebrow="VOICE AUDIO STUDIO, NOW INSIDE LEMO"
        title="Audio"
        description="Clean a voice-over WAV with hum removal, EQ and compressor presets, and loudness mastering from Voice Audio Studio."
      />

      {error && (
        <p className="storage-notice" role="alert">
          <TriangleAlert size={15} /> {error}
        </p>
      )}

      <section className="audio-panel">
        <label className="form-field">
          <span>Input WAV path</span>
          <input
            value={inputPath}
            onChange={(event) => setInputPath(event.target.value)}
            placeholder="C:\recordings\voice.wav"
            spellCheck={false}
          />
        </label>
        <label className="form-field">
          <span>Output WAV path</span>
          <input
            value={outputPath}
            onChange={(event) => setOutputPath(event.target.value)}
            placeholder="C:\recordings\voice-processed.wav"
            spellCheck={false}
          />
          <small>The source file is never overwritten.</small>
        </label>

        <div className="audio-options">
          <label>
            <input
              type="checkbox"
              checked={humRemoval}
              onChange={(event) => setHumRemoval(event.target.checked)}
            />{' '}
            Hum removal (50–200 Hz)
          </label>
          <label>
            <input
              type="checkbox"
              checked={noiseReduction}
              onChange={(event) => setNoiseReduction(event.target.checked)}
            />{' '}
            Noise reduction
          </label>
          <label>
            <input
              type="checkbox"
              checked={breathReduction}
              onChange={(event) => setBreathReduction(event.target.checked)}
            />{' '}
            Breath reduction
          </label>
          <label>
            <input
              type="checkbox"
              checked={mastering}
              onChange={(event) => setMastering(event.target.checked)}
            />{' '}
            Loudness mastering
          </label>
        </div>

        <div className="audio-presets">
          <label className="form-field">
            <span>EQ preset</span>
            <select
              value={eqPreset}
              onChange={(event) => setEqPreset(event.target.value)}
            >
              <option value="">None</option>
              {presets?.eqPresets.map((preset) => (
                <option key={preset.key} value={preset.key}>
                  {preset.name}
                </option>
              ))}
            </select>
          </label>
          <label className="form-field">
            <span>Compressor preset</span>
            <select
              value={compressorPreset}
              onChange={(event) => setCompressorPreset(event.target.value)}
            >
              <option value="">None</option>
              {presets?.compressorPresets.map((preset) => (
                <option key={preset.key} value={preset.key}>
                  {preset.name}
                </option>
              ))}
            </select>
          </label>
          <label className="form-field">
            <span>Target loudness (LUFS)</span>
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
            <AudioLines size={15} /> {busy ? 'Processing…' : 'Process audio'}
          </button>
        </div>

        {result && (
          <div className="audio-result">
            <p>
              <strong>Done:</strong> {result.outputPath}
            </p>
            <p>Steps: {result.steps.join(' → ') || 'none'}</p>
            <p>
              Loudness {formatDb(result.before.integrated_lufs, 'LUFS')} →{' '}
              {formatDb(result.after.integrated_lufs, 'LUFS')} · True peak{' '}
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
