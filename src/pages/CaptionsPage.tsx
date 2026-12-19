import { useEffect, useState } from 'react'
import { Captions, Download, TriangleAlert } from 'lucide-react'
import { PageHeading } from '../components/PageHeading'
import {
  listCaptionPresets,
  renderCaptionAss,
  type CaptionPresetSummary,
} from '../lib/captions'

const SAMPLE_WORDS_JSON = JSON.stringify(
  [
    { text: 'sepatu', start_ms: 0, end_ms: 400 },
    { text: 'kotor', start_ms: 450, end_ms: 900 },
    { text: 'langsung', start_ms: 950, end_ms: 1400 },
    { text: 'bersih', start_ms: 1450, end_ms: 1900 },
  ],
  null,
  2,
)

export function CaptionsPage() {
  const [presets, setPresets] = useState<CaptionPresetSummary[]>([])
  const [presetId, setPresetId] = useState('')
  const [wordsJson, setWordsJson] = useState(SAMPLE_WORDS_JSON)
  const [width, setWidth] = useState(1080)
  const [height, setHeight] = useState(1920)
  const [ass, setAss] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    listCaptionPresets()
      .then((loaded) => {
        setPresets(loaded)
        setPresetId((current) => current || loaded[0]?.id || '')
      })
      .catch((loadError: unknown) => {
        setError(
          `Could not load caption presets: ${loadError instanceof Error ? loadError.message : String(loadError)}`,
        )
      })
  }, [])

  async function handleRender() {
    setBusy(true)
    setError('')
    try {
      setAss(await renderCaptionAss(wordsJson, presetId, width, height))
    } catch (renderError) {
      setAss('')
      setError(renderError instanceof Error ? renderError.message : String(renderError))
    } finally {
      setBusy(false)
    }
  }

  function handleDownload() {
    const url = URL.createObjectURL(new Blob([ass], { type: 'text/plain' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `captions-${presetId || 'preset'}.ass`
    link.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="captions-page">
      <PageHeading
        eyebrow="CAPTION MAKER, NOW INSIDE LEMO"
        title="Captions"
        description="Turn word timings into a styled .ass subtitle file with the caption presets merged from Caption Maker."
      />

      {error && (
        <p className="storage-notice" role="alert">
          <TriangleAlert size={15} /> {error}
        </p>
      )}

      <section className="captions-panel">
        <label className="form-field">
          <span>Preset</span>
          <select
            value={presetId}
            onChange={(event) => setPresetId(event.target.value)}
            disabled={presets.length === 0}
          >
            {presets.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.name} · {preset.category} · {preset.fontFamily} ·{' '}
                {preset.wordsPerLine} word(s)/line
              </option>
            ))}
          </select>
        </label>

        <div className="captions-geometry">
          <label className="form-field">
            <span>Video width</span>
            <input
              type="number"
              min={1}
              value={width}
              onChange={(event) => setWidth(Number(event.target.value))}
            />
          </label>
          <label className="form-field">
            <span>Video height</span>
            <input
              type="number"
              min={1}
              value={height}
              onChange={(event) => setHeight(Number(event.target.value))}
            />
          </label>
        </div>

        <label className="form-field">
          <span>Words JSON</span>
          <textarea
            rows={10}
            value={wordsJson}
            onChange={(event) => setWordsJson(event.target.value)}
            spellCheck={false}
          />
          <small>
            Array of {'{ "text", "start_ms", "end_ms" }'} objects, as produced by
            transcription.
          </small>
        </label>

        <div className="captions-actions">
          <button
            type="button"
            className="button button-primary"
            onClick={handleRender}
            disabled={busy || !presetId}
          >
            <Captions size={15} /> {busy ? 'Rendering…' : 'Render .ass'}
          </button>
          <button
            type="button"
            className="button button-secondary"
            onClick={handleDownload}
            disabled={!ass}
          >
            <Download size={15} /> Download .ass
          </button>
        </div>

        {ass && (
          <label className="form-field">
            <span>Generated .ass</span>
            <textarea rows={14} value={ass} readOnly spellCheck={false} />
          </label>
        )}
      </section>
    </div>
  )
}
