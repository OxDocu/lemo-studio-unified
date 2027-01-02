import { useMemo, useRef, useState } from 'react'
import { FolderOpen, Repeat, Trash2, TriangleAlert, X } from 'lucide-react'
import {
  BATCH_TARGET_OPTIONS,
  DEFAULT_QUALITY,
  QUALITY_OPTIONS,
  convertMedia,
  formatBytes,
  planBatch,
  targetFormatLabel,
  type QualityPreset,
} from '../lib/converter'
import { pickFiles, pickFolder } from '../lib/filePicker'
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
  { name: 'Video (termasuk MOV)', extensions: ['mp4', 'mov', 'webm', 'mkv', 'avi'] },
  { name: 'Audio', extensions: ['wav', 'mp3', 'm4a', 'aac', 'ogg', 'flac', 'opus', 'wma', 'aiff', 'aif'] },
  { name: 'Gambar', extensions: ['png', 'jpg', 'jpeg', 'webp'] },
]

type ItemStatus = 'menunggu' | 'proses' | 'selesai' | 'gagal' | 'dilewati' | 'dibatalkan'

interface QueueItem {
  inputPath: string
  status: ItemStatus
  message: string
}

const STATUS_LABEL: Record<ItemStatus, string> = {
  menunggu: 'Menunggu',
  proses: 'Lagi dikonversi…',
  selesai: 'Selesai',
  gagal: 'Gagal',
  dilewati: 'Dilewati',
  dibatalkan: 'Dibatalkan',
}

function fileNameOf(path: string): string {
  return path.split(/[\\/]/).pop() ?? path
}

export function ConverterPage() {
  const [queue, setQueue] = useState<QueueItem[]>([])
  const [manualPath, setManualPath] = useState('')
  const [targetChoice, setTargetChoice] = useState('otomatis')
  const [quality, setQuality] = useState<QualityPreset>(DEFAULT_QUALITY)
  const [outputDir, setOutputDir] = useState('')
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState<{ done: number; total: number; current: string } | null>(null)
  const [summary, setSummary] = useState('')
  const cancelRef = useRef(false)

  const plans = useMemo(
    () => planBatch(queue.map((item) => item.inputPath), targetChoice, outputDir),
    [queue, targetChoice, outputDir],
  )
  const planByInput = useMemo(
    () => new Map(plans.map((plan) => [plan.inputPath, plan])),
    [plans],
  )
  const readyCount = plans.filter((plan) => !plan.skipReason).length
  const skippedCount = plans.length - readyCount

  function addFiles(paths: string[]) {
    setSummary('')
    setQueue((current) => {
      const known = new Set(current.map((item) => item.inputPath.toLowerCase()))
      const added = paths
        .map((path) => path.trim())
        .filter((path) => path && !known.has(path.toLowerCase()))
        .map((inputPath) => ({ inputPath, status: 'menunggu' as ItemStatus, message: '' }))
      return [...current, ...added]
    })
  }

  async function handlePickFiles() {
    addFiles(await pickFiles(INPUT_FILTERS, {
      title: 'Pilih file yang mau dikonversi (boleh banyak sekaligus)',
    }))
  }

  async function handlePickOutputDir() {
    const picked = await pickFolder({
      title: 'Pilih folder hasil konversi',
      defaultPath: outputDir,
    })
    if (picked) setOutputDir(picked)
  }

  function setItemStatus(inputPath: string, status: ItemStatus, message = '') {
    setQueue((current) => current.map((item) => (
      item.inputPath === inputPath ? { ...item, status, message } : item
    )))
  }

  async function handleConvertAll() {
    const work = plans.filter((plan) => !plan.skipReason)
    if (!work.length) return
    cancelRef.current = false
    setBusy(true)
    setSummary('')
    setQueue((current) => current.map((item) => {
      const plan = planByInput.get(item.inputPath)
      return plan?.skipReason
        ? { ...item, status: 'dilewati' as ItemStatus, message: plan.skipReason }
        : { ...item, status: 'menunggu' as ItemStatus, message: '' }
    }))
    let succeeded = 0
    let failed = 0
    let cancelled = 0
    for (let index = 0; index < work.length; index += 1) {
      const plan = work[index]
      if (cancelRef.current) {
        cancelled = work.length - index
        for (const rest of work.slice(index)) {
          setItemStatus(rest.inputPath, 'dibatalkan', 'Dibatalkan sebelum sempat diproses.')
        }
        break
      }
      setProgress({ done: index, total: work.length, current: fileNameOf(plan.inputPath) })
      setItemStatus(plan.inputPath, 'proses')
      try {
        const result = await convertMedia({
          inputPath: plan.inputPath,
          outputPath: plan.outputPath,
          targetFormat: plan.targetFormat,
          quality,
        })
        succeeded += 1
        setItemStatus(
          plan.inputPath,
          'selesai',
          `${result.outputPath} · ${formatBytes(result.outputBytes)}${result.note ? ` · ${result.note}` : ''}`,
        )
      } catch (convertError) {
        failed += 1
        setItemStatus(
          plan.inputPath,
          'gagal',
          convertError instanceof Error ? convertError.message : String(convertError),
        )
      }
      setProgress({ done: index + 1, total: work.length, current: fileNameOf(plan.inputPath) })
    }
    setBusy(false)
    setSummary(
      `Konversi batch selesai: ${succeeded} berhasil, ${failed} gagal`
      + `${skippedCount ? `, ${skippedCount} dilewati` : ''}`
      + `${cancelled ? `, ${cancelled} dibatalkan` : ''}.`,
    )
  }

  const percent = progress && progress.total
    ? Math.round((progress.done / progress.total) * 100)
    : 0

  return (
    <div className="converter-page">
      <section className="converter-panel">
        <div className="form-field">
          <span>File yang mau dikonversi (boleh banyak sekaligus)</span>
          <div className="path-field">
            <input
              value={manualPath}
              onChange={(event) => setManualPath(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && manualPath.trim()) {
                  addFiles([manualPath])
                  setManualPath('')
                }
              }}
              placeholder="Tempel satu path lalu Enter, atau pilih banyak file…"
              spellCheck={false}
              aria-label="Tambah satu file manual"
            />
            <button
              type="button"
              className="button button-secondary"
              onClick={handlePickFiles}
              disabled={busy}
            >
              <FolderOpen size={15} /> Pilih banyak file…
            </button>
          </div>
          <small>
            Contoh: pilih semua file .MOV sekaligus, ubah jadi MP4 biar bisa
            diputar di Windows. File asli tidak ditimpa.
          </small>
        </div>

        <div className="converter-options">
          <label className="form-field">
            <span>Ubah jadi format</span>
            <select
              value={targetChoice}
              onChange={(event) => setTargetChoice(event.target.value)}
              disabled={busy}
            >
              {BATCH_TARGET_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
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
          <span>Folder hasil (kosongkan = folder asal tiap file)</span>
          <div className="path-field">
            <input
              value={outputDir}
              onChange={(event) => setOutputDir(event.target.value)}
              placeholder="Kosong = hasil di folder file aslinya"
              spellCheck={false}
              aria-label="Folder hasil konversi"
            />
            <button
              type="button"
              className="button button-secondary"
              onClick={handlePickOutputDir}
              disabled={busy}
            >
              <FolderOpen size={15} /> Pilih folder…
            </button>
            {outputDir && (
              <button
                type="button"
                className="button button-secondary"
                onClick={() => setOutputDir('')}
                disabled={busy}
              >
                Kosongkan
              </button>
            )}
          </div>
        </div>

        {queue.length > 0 && (
          <div className="converter-queue">
            <p className="converter-queue-head">
              {queue.length} file di antrean · {readyCount} siap dikonversi
              {skippedCount ? ` · ${skippedCount} dilewati` : ''}
            </p>
            <ul>
              {queue.map((item) => {
                const plan = planByInput.get(item.inputPath)
                return (
                  <li key={item.inputPath} className={`converter-item is-${item.status}`}>
                    <div className="converter-item-main">
                      <strong>{fileNameOf(item.inputPath)}</strong>
                      <span>
                        {plan && plan.sourceFormat
                          ? `.${plan.sourceFormat.toUpperCase()}${plan.targetFormat ? ` → ${targetFormatLabel(plan.targetFormat)}` : ''}`
                          : ''}
                        {' · '}{STATUS_LABEL[item.status === 'menunggu' && plan?.skipReason ? 'dilewati' : item.status]}
                      </span>
                      <small>{item.message || plan?.skipReason || plan?.outputPath || item.inputPath}</small>
                    </div>
                    <button
                      type="button"
                      className="button button-secondary"
                      aria-label={`Buang ${fileNameOf(item.inputPath)} dari antrean`}
                      disabled={busy}
                      onClick={() => setQueue((current) => current.filter(
                        (entry) => entry.inputPath !== item.inputPath,
                      ))}
                    >
                      <X size={14} />
                    </button>
                  </li>
                )
              })}
            </ul>
          </div>
        )}

        {progress && (
          <div className="converter-progress" role="status">
            <div className="converter-progress-bar">
              <div style={{ width: `${percent}%` }} />
            </div>
            <p>
              {percent}% · file {Math.min(progress.done + (busy ? 1 : 0), progress.total)} dari {progress.total}
              {busy ? ` · lagi: ${progress.current}` : ' · selesai'}
            </p>
          </div>
        )}

        {summary && (
          <p className="storage-notice" role="status">{summary}</p>
        )}

        <div className="captions-actions">
          <button
            type="button"
            className="button button-primary"
            onClick={handleConvertAll}
            disabled={busy || readyCount === 0}
          >
            <Repeat size={15} />
            {busy ? 'Lagi mengonversi…' : `Konversi semua (${readyCount} file)`}
          </button>
          {busy && (
            <button
              type="button"
              className="button button-secondary"
              onClick={() => { cancelRef.current = true }}
            >
              <TriangleAlert size={15} /> Batalkan sisanya
            </button>
          )}
          {queue.length > 0 && !busy && (
            <button
              type="button"
              className="button button-secondary"
              onClick={() => { setQueue([]); setProgress(null); setSummary('') }}
            >
              <Trash2 size={15} /> Bersihkan antrean
            </button>
          )}
        </div>
        {busy && (
          <small>File yang sedang jalan diselesaikan dulu, sisanya berhenti kalau dibatalkan.</small>
        )}
      </section>
    </div>
  )
}
