import { useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  FolderOpen,
  Merge,
  Plus,
  Trash2,
  TriangleAlert,
} from 'lucide-react'
import { PageHeading } from '../components/PageHeading'
import { pickFile, pickSavePath } from '../lib/filePicker'
import {
  joinClips,
  TRANSITION_OPTIONS,
  type JoinClipsResult,
  type JoinTransition,
  type TransitionKind,
} from '../lib/joinClips'
import './joinClips.css'

interface ClipItem {
  id: number
  path: string
}

const VIDEO_FILTER = [
  { name: 'Video', extensions: ['mp4', 'mov', 'mkv', 'webm', 'avi'] },
]
const DEFAULT_JUNCTION: JoinTransition = { kind: 'fade', durationSeconds: 0.5 }

function fileName(path: string): string {
  return path.split(/[\\/]/).pop() || path
}

function formatSeconds(seconds: number): string {
  return `${seconds.toFixed(2).replace('.', ',')} detik`
}

export function JoinClipsPage() {
  const [clips, setClips] = useState<ClipItem[]>([])
  // Satu transisi per sambungan; posisinya mengikuti urutan klip,
  // jadi memindah klip tidak ikut memindah transisinya.
  const [junctions, setJunctions] = useState<JoinTransition[]>([])
  const [manualPath, setManualPath] = useState('')
  const [globalKind, setGlobalKind] = useState<TransitionKind>('fade')
  const [globalDuration, setGlobalDuration] = useState(0.5)
  const [outputPath, setOutputPath] = useState('')
  const [result, setResult] = useState<JoinClipsResult | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const nextId = useRef(1)

  function addClip(path: string) {
    const trimmed = path.trim()
    if (!trimmed) return
    if (clips.length >= 1) {
      setJunctions((current) => [...current, { ...DEFAULT_JUNCTION }])
    }
    setClips((current) => [
      ...current,
      { id: nextId.current++, path: trimmed },
    ])
    setResult(null)
  }

  async function handlePickClip() {
    const picked = await pickFile(VIDEO_FILTER, {
      title: 'Pilih klip yang mau disambung',
    })
    if (picked) addClip(picked)
  }

  function handleAddManual() {
    addClip(manualPath)
    setManualPath('')
  }

  function removeClip(index: number) {
    setClips((current) => current.filter((_, i) => i !== index))
    setJunctions((current) => {
      if (current.length === 0) return current
      const removeAt = Math.min(index, current.length - 1)
      return current.filter((_, i) => i !== removeAt)
    })
    setResult(null)
  }

  function moveClip(index: number, direction: -1 | 1) {
    const target = index + direction
    if (target < 0 || target >= clips.length) return
    setClips((current) => {
      const next = [...current]
      ;[next[index], next[target]] = [next[target], next[index]]
      return next
    })
    setResult(null)
  }

  function updateJunction(index: number, patch: Partial<JoinTransition>) {
    setJunctions((current) =>
      current.map((junction, i) =>
        i === index ? { ...junction, ...patch } : junction,
      ),
    )
  }

  function applyToAllJunctions() {
    setJunctions((current) =>
      current.map(() => ({
        kind: globalKind,
        durationSeconds: globalDuration,
      })),
    )
  }

  async function handlePickOutput() {
    const picked = await pickSavePath(
      [{ name: 'Video MP4', extensions: ['mp4'] }],
      {
        title: 'Simpan video hasil sambungan',
        defaultPath: outputPath || 'video-gabungan.mp4',
      },
    )
    if (picked) setOutputPath(picked)
  }

  async function handleRender() {
    setError('')
    if (clips.length < 2) {
      setError('Tambahkan minimal 2 klip dulu.')
      return
    }
    if (!outputPath.trim()) {
      setError('Pilih dulu file hasil simpannya.')
      return
    }
    const badJunction = junctions.findIndex(
      (junction) =>
        junction.kind !== 'none' &&
        !(junction.durationSeconds >= 0.1 && junction.durationSeconds <= 2),
    )
    if (badJunction >= 0) {
      setError(
        `Durasi transisi di sambungan ${badJunction + 1} harus antara 0,1 dan 2 detik.`,
      )
      return
    }
    setBusy(true)
    setResult(null)
    try {
      setResult(
        await joinClips({
          clipPaths: clips.map((clip) => clip.path),
          transitions: junctions,
          outputPath: outputPath.trim(),
        }),
      )
    } catch (renderError) {
      setError(
        renderError instanceof Error
          ? renderError.message
          : String(renderError),
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="join-clips-page">
      <PageHeading
        eyebrow="SAMBUNG KLIP"
        title="Sambung Klip + Transisi"
        description="Gabungkan beberapa klip pendek jadi satu video vertikal 1080×1920, lengkap dengan transisi antar klip. Klip yang rasionya beda akan di-crop memenuhi layar. Klip tanpa suara tetap aman, diberi suara hening otomatis."
      />

      {error && (
        <p className="storage-notice" role="alert">
          <TriangleAlert size={15} /> {error}
        </p>
      )}

      <section className="join-clips-panel">
        <div className="form-field">
          <span>Klip yang mau disambung (urutan dari atas ke bawah)</span>
          <div className="path-field">
            <input
              value={manualPath}
              onChange={(event) => setManualPath(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') handleAddManual()
              }}
              placeholder="Tempel path video di sini, atau pakai tombol pilih"
              spellCheck={false}
              aria-label="Path klip manual"
            />
            <button
              type="button"
              className="button button-secondary"
              onClick={handleAddManual}
              disabled={busy || !manualPath.trim()}
            >
              <Plus size={15} /> Tambah
            </button>
            <button
              type="button"
              className="button button-secondary"
              onClick={handlePickClip}
              disabled={busy}
            >
              <FolderOpen size={15} /> Pilih video…
            </button>
          </div>
          <small>Tambahkan satu-satu, minimal 2 klip.</small>
        </div>

        {clips.length === 0 ? (
          <p className="join-empty">
            Belum ada klip. Tambahkan klip pertama untuk mulai.
          </p>
        ) : (
          <ol className="join-clips-list">
            {clips.map((clip, index) => (
              <li key={clip.id}>
                <div className="join-clip-card">
                  <span className="join-clip-number">{index + 1}</span>
                  <span className="join-clip-path" title={clip.path}>
                    {fileName(clip.path)}
                    <small>{clip.path}</small>
                  </span>
                  <span className="join-clip-actions">
                    <button
                      type="button"
                      className="button button-secondary"
                      onClick={() => moveClip(index, -1)}
                      disabled={busy || index === 0}
                      aria-label={`Naikkan klip ${index + 1}`}
                    >
                      <ArrowUp size={15} />
                    </button>
                    <button
                      type="button"
                      className="button button-secondary"
                      onClick={() => moveClip(index, 1)}
                      disabled={busy || index === clips.length - 1}
                      aria-label={`Turunkan klip ${index + 1}`}
                    >
                      <ArrowDown size={15} />
                    </button>
                    <button
                      type="button"
                      className="button button-secondary"
                      onClick={() => removeClip(index)}
                      disabled={busy}
                      aria-label={`Hapus klip ${index + 1}`}
                    >
                      <Trash2 size={15} />
                    </button>
                  </span>
                </div>
                {index < junctions.length && (
                  <div className="join-junction">
                    <span>Transisi ke klip {index + 2}:</span>
                    <select
                      value={junctions[index].kind}
                      onChange={(event) =>
                        updateJunction(index, {
                          kind: event.target.value as TransitionKind,
                        })
                      }
                      disabled={busy}
                      aria-label={`Jenis transisi sambungan ${index + 1}`}
                    >
                      {TRANSITION_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                    {junctions[index].kind !== 'none' && (
                      <label>
                        selama{' '}
                        <input
                          type="number"
                          min={0.1}
                          max={2}
                          step={0.1}
                          value={junctions[index].durationSeconds}
                          onChange={(event) =>
                            updateJunction(index, {
                              durationSeconds: Number(event.target.value),
                            })
                          }
                          disabled={busy}
                          aria-label={`Durasi transisi sambungan ${index + 1} (detik)`}
                        />{' '}
                        detik
                      </label>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ol>
        )}

        {junctions.length > 1 && (
          <div className="join-global">
            <label className="form-field">
              <span>Samakan semua transisi jadi</span>
              <select
                value={globalKind}
                onChange={(event) =>
                  setGlobalKind(event.target.value as TransitionKind)
                }
                disabled={busy}
              >
                {TRANSITION_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="form-field">
              <span>Durasi (detik)</span>
              <input
                type="number"
                min={0.1}
                max={2}
                step={0.1}
                value={globalDuration}
                onChange={(event) =>
                  setGlobalDuration(Number(event.target.value))
                }
                disabled={busy || globalKind === 'none'}
              />
            </label>
            <button
              type="button"
              className="button button-secondary"
              onClick={applyToAllJunctions}
              disabled={busy}
            >
              Terapkan ke semua sambungan
            </button>
          </div>
        )}

        <div className="form-field">
          <span>Simpan hasil sebagai</span>
          <div className="path-field">
            <input
              value={outputPath}
              onChange={(event) => setOutputPath(event.target.value)}
              placeholder="video-gabungan.mp4"
              spellCheck={false}
              aria-label="File hasil"
            />
            <button
              type="button"
              className="button button-secondary"
              onClick={handlePickOutput}
              disabled={busy}
            >
              <FolderOpen size={15} /> Pilih lokasi…
            </button>
          </div>
          <small>
            Hasilnya MP4 vertikal 1080×1920, 30 fps. Durasi transisi harus
            lebih pendek dari klip terpendekmu.
          </small>
        </div>

        <div>
          <button
            type="button"
            className="button button-primary"
            onClick={handleRender}
            disabled={busy || clips.length < 2 || !outputPath.trim()}
          >
            <Merge size={15} />{' '}
            {busy ? 'Lagi menyambung…' : 'Sambung jadi satu video'}
          </button>
        </div>

        {result && (
          <div className="join-result" role="status">
            <p>
              <strong>Selesai!</strong> {result.clipCount} klip tersambung
              jadi video {result.width}×{result.height} berdurasi{' '}
              {formatSeconds(result.durationSeconds)}.
            </p>
            <p>{result.outputPath}</p>
          </div>
        )}
      </section>
    </div>
  )
}
