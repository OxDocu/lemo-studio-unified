import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { Captions, Check, Download, TriangleAlert } from 'lucide-react'
import { PageHeading } from '../components/PageHeading'
import { TextAnimationGallery } from '../components/TextAnimationGallery'
import {
  listCaptionPresets,
  renderCaptionAss,
  type CaptionPresetSummary,
} from '../lib/captions'
import {
  CAPTION_CATEGORY_LABELS,
  captionPresetStyle,
  type CaptionPresetStyle,
} from '../lib/captionPresetStyles'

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

const DEFAULT_PREVIEW_TEXT = 'sepatu kotor jadi bersih'
const WORD_TICK_MS = 600

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(
    () =>
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  )
  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)')
    const onChange = (event: MediaQueryListEvent) => setReduced(event.matches)
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, [])
  return reduced
}

/** Cycles the active word index for the karaoke preview. */
function useActiveWord(wordCount: number, animate: boolean): number {
  const [tick, setTick] = useState(0)
  useEffect(() => {
    if (!animate || wordCount <= 1) return
    const timer = window.setInterval(() => setTick((value) => value + 1), WORD_TICK_MS)
    return () => window.clearInterval(timer)
  }, [animate, wordCount])
  return wordCount > 0 ? tick % wordCount : 0
}

function outlineShadow(style: CaptionPresetStyle): string {
  const parts: string[] = []
  const w = style.outlineWidth
  if (w > 0) {
    const c = style.outlineColor
    parts.push(
      `${w}px 0 0 ${c}`,
      `-${w}px 0 0 ${c}`,
      `0 ${w}px 0 ${c}`,
      `0 -${w}px 0 ${c}`,
      `${w}px ${w}px 0 ${c}`,
      `-${w}px ${w}px 0 ${c}`,
      `${w}px -${w}px 0 ${c}`,
      `-${w}px -${w}px 0 ${c}`,
    )
  }
  if (style.shadowOffset > 0) {
    parts.push(
      `${style.shadowOffset}px ${style.shadowOffset + 1}px 2px rgba(0, 0, 0, 0.55)`,
    )
  }
  if (style.glowColor) {
    parts.push(`0 0 10px ${style.glowColor}`, `0 0 22px ${style.glowColor}`)
  }
  return parts.join(', ')
}

interface CaptionPreviewProps {
  preset: CaptionPresetSummary
  words: string[]
  activeWord: number
  /** Base font size in px before the preset's own size scale. */
  baseFontSize: number
  large?: boolean
}

/**
 * One preset rendered the way the ASS renderer would: the visible chunk is
 * wordsPerLine words around the active word, and the active word gets the
 * preset's emphasis treatment (fill / color / underline / scale / pop).
 */
function CaptionPreview({ preset, words, activeWord, baseFontSize, large }: CaptionPreviewProps) {
  const style = captionPresetStyle(preset.id)
  const perLine = Math.max(1, preset.wordsPerLine)
  const chunkStart = Math.floor(activeWord / perLine) * perLine
  const chunk = words.slice(chunkStart, chunkStart + perLine)
  const activeInChunk = activeWord - chunkStart

  const lineStyle: CSSProperties = {
    fontFamily: style.fontFamily,
    fontWeight: style.fontWeight,
    fontSize: `${Math.round(baseFontSize * style.sizeScale)}px`,
    letterSpacing: `${style.letterSpacing}px`,
    textTransform: style.uppercase ? 'uppercase' : 'none',
    color: style.textColor,
    textShadow: outlineShadow(style),
    background: style.boxColor ?? 'transparent',
    padding: style.boxColor ? '0.12em 0.35em' : undefined,
    borderRadius: style.boxColor ? '0.12em' : undefined,
  }

  return (
    <span
      className={`caption-preview-line${large ? ' caption-preview-line-large' : ''}`}
      style={lineStyle}
      aria-hidden="true"
    >
      {chunk.map((word, index) => {
        const isActive = index === activeInChunk
        const isSung = chunkStart + index < activeWord
        const wordStyle: CSSProperties = {}
        let className = 'caption-preview-word'
        if (style.emphasis === 'fill' && (isActive || isSung)) {
          wordStyle.color = style.highlightColor
        }
        if (isActive) {
          if (
            style.emphasis === 'color_active' ||
            style.emphasis === 'underline_active' ||
            style.emphasis === 'scale_active'
          ) {
            wordStyle.color = style.highlightColor
          }
          if (style.emphasis === 'underline_active') {
            wordStyle.textDecoration = `underline ${style.highlightColor} 0.12em`
            wordStyle.textUnderlineOffset = '0.14em'
          }
          if (style.emphasis === 'scale_active') {
            wordStyle.transform = `scale(${style.emphasisScale})`
          }
          if (style.pop) {
            className += ' caption-preview-pop'
          }
        }
        return (
          <span key={`${chunkStart + index}-${word}`} className={className} style={wordStyle}>
            {word}
            {index < chunk.length - 1 ? ' ' : ''}
          </span>
        )
      })}
    </span>
  )
}

export function CaptionsPage() {
  const [presets, setPresets] = useState<CaptionPresetSummary[]>([])
  const [presetId, setPresetId] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('all')
  const [previewText, setPreviewText] = useState(DEFAULT_PREVIEW_TEXT)
  const [wordsJson, setWordsJson] = useState(SAMPLE_WORDS_JSON)
  const [width, setWidth] = useState(1080)
  const [height, setHeight] = useState(1920)
  const [ass, setAss] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const reducedMotion = usePrefersReducedMotion()
  const previewWords = useMemo(
    () => previewText.trim().split(/\s+/).filter(Boolean),
    [previewText],
  )
  const activeWord = useActiveWord(previewWords.length, !reducedMotion)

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

  const categories = useMemo(
    () => [...new Set(presets.map((preset) => preset.category))],
    [presets],
  )
  const visiblePresets = useMemo(
    () =>
      categoryFilter === 'all'
        ? presets
        : presets.filter((preset) => preset.category === categoryFilter),
    [presets, categoryFilter],
  )
  const selectedPreset = presets.find((preset) => preset.id === presetId)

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
        description="Pilih model caption dari galeri visual, lalu ubah timing kata jadi file .ass bergaya preset itu."
      />

      {error && (
        <p className="storage-notice" role="alert">
          <TriangleAlert size={15} /> {error}
        </p>
      )}

      <section className="captions-gallery-panel">
        <div className="captions-gallery-head">
          <div>
            <h2>Model caption</h2>
            <p>Klik kartu untuk memilih. Animasi karaoke berjalan seperti hasil render-nya.</p>
          </div>
          <label className="form-field captions-preview-text-field">
            <span>Teks contoh</span>
            <input
              type="text"
              value={previewText}
              onChange={(event) => setPreviewText(event.target.value)}
              placeholder={DEFAULT_PREVIEW_TEXT}
            />
          </label>
        </div>

        <div className="captions-category-filter" role="group" aria-label="Filter kategori preset">
          <button
            type="button"
            className={`captions-chip${categoryFilter === 'all' ? ' captions-chip-active' : ''}`}
            onClick={() => setCategoryFilter('all')}
          >
            Semua
          </button>
          {categories.map((category) => (
            <button
              key={category}
              type="button"
              className={`captions-chip${categoryFilter === category ? ' captions-chip-active' : ''}`}
              onClick={() => setCategoryFilter(category)}
            >
              {CAPTION_CATEGORY_LABELS[category] ?? category}
            </button>
          ))}
        </div>

        {presets.length === 0 ? (
          <p className="captions-gallery-empty">Memuat preset…</p>
        ) : (
          <div className="captions-gallery">
            {visiblePresets.map((preset) => {
              const selected = preset.id === presetId
              return (
                <button
                  key={preset.id}
                  type="button"
                  className={`caption-card${selected ? ' caption-card-selected' : ''}`}
                  onClick={() => setPresetId(preset.id)}
                  aria-pressed={selected}
                  title={`${preset.name} · ${preset.fontFamily} · ${preset.wordsPerLine} kata/baris`}
                >
                  <span className="caption-card-stage">
                    <CaptionPreview
                      preset={preset}
                      words={previewWords.length > 0 ? previewWords : ['caption']}
                      activeWord={activeWord}
                      baseFontSize={21}
                    />
                    {selected && (
                      <span className="caption-card-check">
                        <Check size={13} />
                      </span>
                    )}
                  </span>
                  <span className="caption-card-meta">
                    <strong>{preset.name}</strong>
                    <small>
                      {CAPTION_CATEGORY_LABELS[preset.category] ?? preset.category} ·{' '}
                      {preset.wordsPerLine} kata/baris
                    </small>
                  </span>
                </button>
              )
            })}
          </div>
        )}

        {selectedPreset && (
          <div className="captions-stage-large-wrap">
            <div className="captions-stage-large">
              <CaptionPreview
                preset={selectedPreset}
                words={previewWords.length > 0 ? previewWords : ['caption']}
                activeWord={activeWord}
                baseFontSize={34}
                large
              />
            </div>
            <p className="captions-stage-caption">
              Terpilih: <strong>{selectedPreset.name}</strong> · {selectedPreset.fontFamily} ·{' '}
              {CAPTION_CATEGORY_LABELS[selectedPreset.category] ?? selectedPreset.category}
            </p>
          </div>
        )}
      </section>

      <TextAnimationGallery />

      <section className="captions-panel">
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
