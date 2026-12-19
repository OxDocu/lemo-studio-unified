import { useEffect, useState } from 'react'
import { FolderOpen, Repeat, Save, TriangleAlert } from 'lucide-react'
import { PageHeading } from '../components/PageHeading'
import {
  QUALITY_OPTIONS,
  TARGET_FORMATS,
  convertMedia,
  extensionOf,
  formatBytes,
  kindOfPath,
  suggestedOutputPath,
  type ConvertMediaResult,
  type QualityPreset,
} from '../lib/converter'
import { pickFile, pickSavePath } from '../lib/filePicker'
import './converter.css'

const INPUT_FILTERS = [
  {
    name: 'Gambar, audio, atau video',
    extensions: [
      'png', 'jpg', 'jpeg', 'webp',
      'wav', 'mp3', 'm4a', 'aac', 'ogg', 'flac', 'opus', 'wma', 'aiff', 'aif',
      'mp4', 'mov', 'webm', 'mkv', 'avi',
    ],
  },
  { name: 'Gambar', extensions: ['png', 'jpg', 'jpeg', 'webp'] },
  { name: 'Audio', extensions: ['wav', 'mp3', 'm4a', 'aac', 'ogg', 'flac', 'opus', 'wma', 'aiff', 'aif'] },
  { name: 'Video', extensions: ['mp4', 'mov', 'webm', 'mkv', 'avi'] },
]

const KIND_LABEL: Record<string, string> = {
  gambar: 'Gambar',
  audio: 'Audio',
  video: 'Video',
}

export function ConverterPage() {
  const [inputPath, setInputPath] = useState('')
  const [outputPath, setOutputPath] = useState('')
  const [targetFormat, setTargetFormat] = useState('')
  const [quality, setQuality] = useState<QualityPreset>('standar')
  const [result, setResult] = useState<ConvertMediaResult | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const kind = kindOfPath(inputPath)
  const targets = kind ? TARGET_FORMATS[kind] : []

  // Begitu file dipilih, sesuaikan format tujuan: pertahankan pilihan
  // yang masih masuk akal, kalau tidak pilih format lain dari aslinya.
  useEffect(() => {
    if (!kind) {
      setTargetFormat('')
      return
    }
    setTargetFormat((current) => {
      if (targets.includes(current)) return current
      const source = extensionOf(inputPath)
      return targets.find((format) => format !== source) ?? targets[0] ?? ''
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inputPath, kind])

  // Nama hasil mengikuti input + format tujuan, selama user belum
  // mengubahnya sendiri jadi nama yang sama sekali lain.
  useEffect(() => {
    if (inputPath.trim() && targetFormat) {
      setOutputPath((current) => {
        const suggested = suggestedOutputPath(inputPath, targetFormat)
        if (!current.trim()) return suggested
        // Perbarui ekstensi nama hasil yang masih turunan nama input.
        const currentBase = current.replace(/\.[^.\\/]+$/, '')
        const suggestedBase = suggested.replace(/\.[^.\\/]+$/, '')
        return currentBase === suggestedBase ? suggested : current
      })
    }
  }, [inputPath, targetFormat])

  async function handlePickInput() {
    const picked = await pickFile(INPUT_FILTERS, {
      title: 'Pilih file yang mau dikonversi',
      defaultPath: inputPath,
    })
    if (picked) {
      setInputPath(picked)
      setResult(null)
      setError('')
    }
  }

  async function handlePickOutput() {
    const picked = await pickSavePath(
      [{ name: `File ${targetFormat.toUpperCase()}`, extensions: [targetFormat] }],
      {
        title: 'Simpan hasil konversi sebagai',
        defaultPath: outputPath.trim() || suggestedOutputPath(inputPath, targetFormat),
      },
    )
    if (picked) setOutputPath(picked)
  }

  async function handleConvert() {
    setBusy(true)
    setError('')
    setResult(null)
    try {
      setResult(
        await convertMedia({ inputPath, outputPath, targetFormat, quality }),
      )
    } catch (convertError) {
      setError(
        convertError instanceof Error ? convertError.message : String(convertError),
      )
    } finally {
      setBusy(false)
    }
  }

  const unknownKind = inputPath.trim() !== '' && kind === null

  return (
    <div className="converter-page">
      <PageHeading
        eyebrow="KONVERTER"
        title="Konverter"
        description="Ubah format gambar (PNG/JPG/WebP), audio (WAV/MP3/M4A/AAC/OGG/FLAC/OPUS/WMA/AIFF), dan video (MP4/MOV/WebM/MKV/AVI). Dari video juga bisa ambil audionya saja jadi MP3."
      />

      {error && (
        <p className="storage-notice" role="alert">
          <TriangleAlert size={15} /> {error}
        </p>
      )}

      <section className="converter-panel">
        <div className="form-field">
          <span>File yang mau dikonversi</span>
          <div className="path-field">
            <input
              value={inputPath}
              onChange={(event) => setInputPath(event.target.value)}
              placeholder="C:\media\klip.mp4"
              spellCheck={false}
              aria-label="File yang mau dikonversi"
            />
            <button
              type="button"
              className="button button-secondary"
              onClick={handlePickInput}
              disabled={busy}
            >
              <FolderOpen size={15} /> Pilih file…
            </button>
          </div>
          {kind && (
            <small className="converter-kind">
              Terdeteksi: {KIND_LABEL[kind]} .{extensionOf(inputPath)}
            </small>
          )}
          {unknownKind && (
            <small className="converter-kind">
              Format file ini belum didukung. Yang didukung: gambar
              png/jpg/webp, audio wav/mp3/m4a/aac/ogg/flac/opus/wma/aiff,
              video mp4/mov/webm/mkv/avi.
            </small>
          )}
        </div>

        <div className="converter-options">
          <label className="form-field">
            <span>Ubah jadi format</span>
            <select
              value={targetFormat}
              onChange={(event) => setTargetFormat(event.target.value)}
              disabled={!kind || busy}
            >
              {!kind && <option value="">Pilih file dulu</option>}
              {targets.map((format) => (
                <option key={format} value={format}>
                  {format.toUpperCase()}
                  {kind === 'video' && format === 'mp3'
                    ? ' (ambil audionya saja)'
                    : ''}
                </option>
              ))}
            </select>
          </label>
          <label className="form-field">
            <span>Kualitas hasil</span>
            <select
              value={quality}
              onChange={(event) => setQuality(event.target.value as QualityPreset)}
              disabled={busy}
            >
              {QUALITY_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label} — {option.hint}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="form-field">
          <span>Simpan hasil sebagai</span>
          <div className="path-field">
            <input
              value={outputPath}
              onChange={(event) => setOutputPath(event.target.value)}
              placeholder="C:\media\klip.webm"
              spellCheck={false}
              aria-label="Simpan hasil sebagai"
            />
            <button
              type="button"
              className="button button-secondary"
              onClick={handlePickOutput}
              disabled={busy || !targetFormat}
            >
              <Save size={15} /> Simpan sebagai…
            </button>
          </div>
          <small>File aslinya tidak akan ditimpa.</small>
        </div>

        <div className="captions-actions">
          <button
            type="button"
            className="button button-primary"
            onClick={handleConvert}
            disabled={busy || !kind || !targetFormat || !outputPath.trim()}
          >
            <Repeat size={15} /> {busy ? 'Lagi mengonversi…' : 'Konversi sekarang'}
          </button>
        </div>

        {result && (
          <div className="converter-result">
            <p>
              <strong>Selesai:</strong> {result.outputPath}
            </p>
            <p>
              {KIND_LABEL[result.kind] ?? result.kind}{' '}
              {result.sourceFormat.toUpperCase()} →{' '}
              {result.targetFormat.toUpperCase()} · kualitas {result.quality}{' '}
              · ukuran hasil {formatBytes(result.outputBytes)}
            </p>
            {result.note && <p>{result.note}</p>}
          </div>
        )}
      </section>
    </div>
  )
}
