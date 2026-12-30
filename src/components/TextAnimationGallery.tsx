import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import { Check, Copy, Download, Sparkles, TriangleAlert } from 'lucide-react'
import {
  listTextAnimationPresets,
  renderTextAnimationAss,
  type TextAnimationPreset,
} from '../lib/captions'
import { saveTextFile } from '../lib/filePicker'
import './textAnimation.css'

/**
 * Galeri "Animasi Teks": 15 preset animasi untuk satu teks utuh (pop,
 * memantul, mesin tik, sorot kata, goyang, berdenyut, dst.) yang dirender
 * backend jadi file .ass lewat caption-core::text_animation.
 *
 * Pratinjau di kartu/panggung adalah pendekatan CSS/JS agar mirip hasil
 * render; hasil sebenarnya adalah isi .ass-nya (override tag ASS).
 */

// Cadangan bila command backend belum terdaftar / di luar Tauri, supaya
// galeri tetap tampil. Isinya sama persis dengan daftar di caption-core.
const FALLBACK_PRESETS: TextAnimationPreset[] = [
  { id: 'pop', name: 'Pop', description: 'Teks muncul membesar cepat lalu menetap, seperti stiker ditempel.' },
  { id: 'bounce', name: 'Memantul', description: 'Teks jatuh dari atas dan memantul beberapa kali sebelum diam.' },
  { id: 'typewriter', name: 'Mesin Tik', description: 'Huruf muncul satu per satu seperti sedang diketik, lengkap dengan kursor.' },
  { id: 'zoom-in', name: 'Zoom Masuk', description: 'Teks membesar perlahan dari kecil sambil memudar masuk.' },
  { id: 'slide-up', name: 'Geser Naik', description: 'Teks meluncur naik dari bawah sambil memudar masuk.' },
  { id: 'highlight-kata', name: 'Sorot Kata', description: 'Kata tersorot kuning satu per satu mengikuti durasi, gaya karaoke.' },
  { id: 'fade', name: 'Fade Halus', description: 'Teks memudar masuk perlahan, lalu memudar keluar di akhir. Paling aman dan elegan.' },
  { id: 'slide-left', name: 'Geser dari Kiri', description: 'Teks meluncur masuk dari sisi kiri sambil memudar masuk.' },
  { id: 'slide-right', name: 'Geser dari Kanan', description: 'Teks meluncur masuk dari sisi kanan sambil memudar masuk.' },
  { id: 'drop-down', name: 'Turun dari Atas', description: 'Teks turun dari atas ke posisinya, tegas tanpa pantulan.' },
  { id: 'wiggle', name: 'Goyang', description: 'Teks bergoyang miring kiri-kanan beberapa kali, menarik perhatian.' },
  { id: 'pulse', name: 'Berdenyut', description: 'Teks membesar-mengecil berdenyut seperti detak, cocok untuk harga dan CTA.' },
  { id: 'word-by-word', name: 'Muncul per Kata', description: 'Kata bertambah satu per satu sampai kalimat utuh, lalu ditahan.' },
  { id: 'kinetik', name: 'Kinetik', description: 'Tipografi kinetik: kata masuk bergantian dengan pop dan geser, kata terakhir aksen kuning.' },
  { id: 'underline-grow', name: 'Garis Bawah Tumbuh', description: 'Teks muncul dengan garis kuning di bawahnya yang tumbuh memanjang.' },
]

const DEFAULT_TEXT = 'pegal pegangin HP terus?'
const TICK_MS = 100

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

interface AnimatedTextProps {
  presetId: string
  text: string
  /** Tick bersama untuk animasi JS (mesin tik & sorot kata). */
  tick: number
  animate: boolean
  yPercent: number
  large?: boolean
  /** Indeks chip: fase animasi digeser agar tidak semua hilang bersamaan. */
  phase?: number
}

function AnimatedText({ presetId, text, tick, animate, yPercent, large, phase = 0 }: AnimatedTextProps) {
  const displayText = text.trim() || DEFAULT_TEXT
  const className = `ta-preview-text ${large ? 'ta-preview-large' : 'ta-preview-card'} ta-anim-${presetId}`
  const style = {
    top: `${yPercent}%`,
    '--ta-phase': phase,
  } as CSSProperties
  // Animasi JS ikut digeser fasenya per chip.
  tick = tick + phase * 3

  if (presetId === 'typewriter') {
    const chars = [...displayText]
    // Ketik 1 huruf per tick, tahan teks utuh ~1 detik, lalu ulangi.
    const revealed = animate ? Math.min(tick % (chars.length + 10), chars.length) : chars.length
    return (
      <span className={className} style={style} aria-hidden="true">
        {chars.slice(0, revealed).join('')}
        {revealed < chars.length && <span className="ta-cursor">|</span>}
      </span>
    )
  }

  if (presetId === 'word-by-word') {
    const words = displayText.split(/\s+/).filter(Boolean)
    // Kata bertambah tiap ~500 ms, tahan kalimat utuh, lalu ulangi.
    const shown = animate
      ? Math.min(Math.floor(tick / 5) % (words.length + 4), words.length)
      : words.length
    return (
      <span className={className} style={style} aria-hidden="true">
        {words.slice(0, shown).join(' ')}
      </span>
    )
  }

  if (presetId === 'kinetik') {
    const words = displayText.split(/\s+/).filter(Boolean)
    const shown = animate ? Math.min(Math.floor(tick / 4) % (words.length + 5), words.length) : words.length
    return (
      <span className={className} style={style} aria-hidden="true">
        {words.slice(0, shown).map((word, index) => (
          <span key={`${index}-${word}`} className={index === shown - 1 ? 'ta-word-kinetic' : undefined}>{word}{index < shown - 1 ? ' ' : ''}</span>
        ))}
      </span>
    )
  }

  if (presetId === 'highlight-kata') {
    const words = displayText.split(/\s+/).filter(Boolean)
    // Kata tersorot bergeser tiap ~600 ms, lalu jeda sebelum mengulang.
    const sungCount = animate
      ? Math.min(Math.floor(tick / 6) % (words.length + 2), words.length)
      : words.length
    return (
      <span className={className} style={style} aria-hidden="true">
        {words.map((word, index) => (
          <span key={`${index}-${word}`} className={index < sungCount ? 'ta-word-sung' : undefined}>
            {word}
            {index < words.length - 1 ? ' ' : ''}
          </span>
        ))}
      </span>
    )
  }

  return (
    <span className={className} style={style} aria-hidden="true">
      {displayText}
    </span>
  )
}

export interface TextAnimationGalleryProps {
  /** Id animasi terpilih (controlled); kosong = state internal. */
  selectedId?: string
  onSelect?: (presetId: string) => void
  /** Saklar animasi mati: galeri meredup dan tidak bisa diklik. */
  disabled?: boolean
  /** Konten kanan judul, mis. saklar kecil Pakai. */
  headerRight?: ReactNode
}

export function TextAnimationGallery({
  selectedId,
  onSelect,
  disabled = false,
  headerRight,
}: TextAnimationGalleryProps = {}) {
  const [presets, setPresets] = useState<TextAnimationPreset[]>(FALLBACK_PRESETS)
  const [internalPresetId, setInternalPresetId] = useState(FALLBACK_PRESETS[0].id)
  const presetId = selectedId ?? internalPresetId
  const setPresetId = (id: string) => {
    setInternalPresetId(id)
    onSelect?.(id)
  }
  const [text, setText] = useState(DEFAULT_TEXT)
  const [startSec, setStartSec] = useState(0)
  const [durationSec, setDurationSec] = useState(3)
  const [width, setWidth] = useState(1080)
  const [height, setHeight] = useState(1920)
  const [fontSize, setFontSize] = useState(0) // 0 = otomatis
  const [yPercent, setYPercent] = useState(58) // zona aman: teks selesai di atas garis 65%
  const [ass, setAss] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [tick, setTick] = useState(0)

  const reducedMotion = usePrefersReducedMotion()
  const animate = !reducedMotion

  useEffect(() => {
    listTextAnimationPresets()
      .then((loaded) => {
        if (loaded.length > 0) {
          setPresets(loaded)
          setInternalPresetId((current) =>
            loaded.some((preset) => preset.id === current) ? current : loaded[0].id,
          )
        }
      })
      .catch(() => {
        // Daftar cadangan sudah tampil; render akan melaporkan error-nya
        // sendiri bila command backend memang belum tersedia.
      })
  }, [])

  useEffect(() => {
    if (!animate) return
    const timer = window.setInterval(() => setTick((value) => value + 1), TICK_MS)
    return () => window.clearInterval(timer)
  }, [animate])

  const selectedPreset = useMemo(
    () => presets.find((preset) => preset.id === presetId),
    [presets, presetId],
  )

  // Chip mini hanya muat contoh pendek; teks penuh tetap dipakai render .ass.
  const demoText = text.trim().split(/\s+/).filter(Boolean).slice(0, 2).join(' ') || DEFAULT_TEXT

  async function handleRender() {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const rendered = await renderTextAnimationAss({
        presetId,
        text,
        startMs: Math.round(startSec * 1000),
        durationMs: Math.round(durationSec * 1000),
        width,
        height,
        fontSize: fontSize > 0 ? fontSize : null,
        yPercent,
      })
      setAss(rendered)
    } catch (renderError) {
      setAss('')
      setError(
        `Render gagal: ${renderError instanceof Error ? renderError.message : String(renderError)}`,
      )
    } finally {
      setBusy(false)
    }
  }

  function handleDownload() {
    // Dialog Simpan native di Tauri; download Blob tidak jalan di WebView.
    void saveTextFile(ass, `animasi-teks-${presetId}.ass`, [
      { name: 'Animasi teks ASS', extensions: ['ass'] },
    ]).then((saved) => {
      if (saved) setNotice(`File .ass tersimpan: ${saved}`)
    }).catch((cause) => {
      setNotice(`Simpan .ass gagal: ${cause instanceof Error ? cause.message : String(cause)}`)
    })
  }

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(ass)
      setNotice('Isi .ass tersalin ke clipboard.')
    } catch {
      setNotice('Tidak bisa menyalin otomatis; blok teks .ass di bawah lalu salin manual.')
    }
  }

  return (
    <section className={`ta-panel ta-panel-mini${disabled ? ' ta-panel-disabled' : ''}`}>
      <div className="ta-head">
        <h2>Animasi Teks</h2>
        <p>
          Terpilih: <strong>{selectedPreset?.name ?? presetId}</strong> · demo bergerak di
          tiap chip{disabled ? ' · saklar mati, animasi tidak ikut render' : ''}
        </p>
        {headerRight}
      </div>

      {error && (
        <p className="storage-notice" role="alert">
          <TriangleAlert size={15} /> {error}
        </p>
      )}

      <div className="ta-gallery">
        {presets.map((preset, index) => {
          const selected = preset.id === presetId
          return (
            <button
              key={preset.id}
              type="button"
              className={`ta-card${selected ? ' ta-card-selected' : ''}`}
              disabled={disabled}
              onClick={() => setPresetId(preset.id)}
              aria-pressed={selected}
              title={preset.description}
            >
              <span className="ta-stage">
                <AnimatedText
                  presetId={preset.id}
                  text={demoText}
                  tick={tick}
                  animate={animate}
                  yPercent={50}
                  phase={index}
                />
                {selected && (
                  <span className="ta-card-check">
                    <Check size={13} />
                  </span>
                )}
              </span>
              <span className="ta-card-meta">
                <strong>{preset.name}</strong>
                <small>{preset.description}</small>
              </span>
            </button>
          )
        })}
      </div>

      <p className="ta-stage-caption">
        Terpilih: <strong>{selectedPreset?.name ?? presetId}</strong>
        {selectedPreset ? ` · ${selectedPreset.description}` : ''}
      </p>

      <details className="ta-controls-details" aria-disabled={disabled}>
        <summary>Pengaturan render .ass — teks, waktu, kanvas</summary>
      <div className="ta-controls">

        <label className="form-field">
          <span>Teks</span>
          <input
            type="text"
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder={DEFAULT_TEXT}
            maxLength={500}
          />
        </label>

        <div className="ta-controls-grid">
          <label className="form-field">
            <span>Mulai (detik)</span>
            <input
              type="number"
              min={0}
              step={0.1}
              value={startSec}
              onChange={(event) => setStartSec(Number(event.target.value))}
            />
          </label>
          <label className="form-field">
            <span>Durasi (detik)</span>
            <input
              type="number"
              min={0.2}
              max={60}
              step={0.1}
              value={durationSec}
              onChange={(event) => setDurationSec(Number(event.target.value))}
            />
          </label>
          <label className="form-field">
            <span>Lebar kanvas</span>
            <input
              type="number"
              min={16}
              value={width}
              onChange={(event) => setWidth(Number(event.target.value))}
            />
          </label>
          <label className="form-field">
            <span>Tinggi kanvas</span>
            <input
              type="number"
              min={16}
              value={height}
              onChange={(event) => setHeight(Number(event.target.value))}
            />
          </label>
          <label className="form-field">
            <span>Ukuran font (0 = otomatis)</span>
            <input
              type="number"
              min={0}
              max={400}
              value={fontSize}
              onChange={(event) => setFontSize(Number(event.target.value))}
            />
          </label>
          <label className="form-field">
            <span>Posisi vertikal: {yPercent}% dari atas</span>
            <input
              type="range"
              min={10}
              max={95}
              value={yPercent}
              onChange={(event) => setYPercent(Number(event.target.value))}
            />
          </label>
        </div>

        <div className="ta-actions">
          <button
            type="button"
            className="button button-primary"
            onClick={handleRender}
            disabled={busy || !text.trim()}
          >
            <Sparkles size={15} /> {busy ? 'Merender…' : 'Render .ass'}
          </button>
          <button
            type="button"
            className="button button-secondary"
            onClick={handleDownload}
            disabled={!ass}
          >
            <Download size={15} /> Unduh .ass
          </button>
          <button
            type="button"
            className="button button-secondary"
            onClick={handleCopy}
            disabled={!ass}
          >
            <Copy size={15} /> Salin .ass
          </button>
        </div>

        {notice && <p className="ta-note">{notice}</p>}

        {ass && (
          <label className="form-field">
            <span>Hasil .ass</span>
            <textarea
              className="ta-ass-output"
              rows={14}
              value={ass}
              readOnly
              spellCheck={false}
            />
          </label>
        )}

        <p className="ta-note">
          Catatan: pratinjau di atas pendekatan CSS agar mirip hasil render. Bila saklar
          Animasi Teks menyala, animasi terpilih ikut terbakar ke MP4 caption; pengaturan
          di sini hanya untuk ekspor .ass animasi mandiri.
        </p>
      </div>
      </details>
    </section>
  )
}
