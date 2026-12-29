import { useEffect, useMemo, useRef, useState } from 'react'
import { convertFileSrc, isTauri } from '@tauri-apps/api/core'
import {
  Check,
  FolderOpen,
  Pause,
  Play,
  Repeat,
  Scissors,
  Sparkles,
  TriangleAlert,
  Undo2,
  X,
} from 'lucide-react'
import {
  clipperAnalyze,
  clipperExtractAudio,
  clipperProbe,
  clipperTranscribe,
  runClipper,
  type ClipMoment,
  type ClipperProbe,
  type ReframeEngine,
  type RunClipperResult,
} from '../lib/clipper'
import { pickFile, pickFolder } from '../lib/filePicker'
import { CampaignClipperPanel } from './CampaignClipperPanel'
import { correctTranscriptWithGemini, hasGeminiApiKey } from '../lib/geminiDirector'
import {
  diffWords,
  formatTimestamp,
  withCorrectedText,
  type TranscriptSegment,
} from '../lib/transcript'

const storageKey = 'lemo-clipper-project-v1'
const speeds = [0.5, 0.75, 1, 1.25]

interface SavedProject {
  inputPath: string
  outputDir: string
  segments: TranscriptSegment[]
  durationSeconds: number
  moments: ClipMoment[]
  selectedMoments: string[]
}

function loadSaved(): Partial<SavedProject> {
  try {
    return JSON.parse(localStorage.getItem(storageKey) ?? '{}') as Partial<SavedProject>
  } catch {
    return {}
  }
}

export function ClipperPage() {
  const [mode, setMode] = useState<'campaign' | 'viral'>('campaign')
  const [saved] = useState(loadSaved)
  const [inputPath, setInputPath] = useState(saved.inputPath ?? '')
  const [outputDir, setOutputDir] = useState(saved.outputDir ?? '')
  const [engine, setEngine] = useState<ReframeEngine>('auto')
  const [hookText, setHookText] = useState('')
  const [clipDuration, setClipDuration] = useState(45)
  const [maxClips, setMaxClips] = useState(5)
  const [probe, setProbe] = useState<ClipperProbe | null>(null)
  const [result, setResult] = useState<RunClipperResult | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [segments, setSegments] = useState<TranscriptSegment[]>(saved.segments ?? [])
  const [durationSeconds, setDurationSeconds] = useState(saved.durationSeconds ?? 0)
  const [moments, setMoments] = useState<ClipMoment[]>(saved.moments ?? [])
  const [selectedMoments, setSelectedMoments] = useState<string[]>(saved.selectedMoments ?? [])
  const [proposals, setProposals] = useState<Record<string, string>>({})
  const [undoStack, setUndoStack] = useState<Record<string, string>>({})
  const [playing, setPlaying] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [speed, setSpeed] = useState(1)
  const [loopSegment, setLoopSegment] = useState(false)
  const [audioFallback, setAudioFallback] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const mediaRef = useRef<HTMLVideoElement | HTMLAudioElement | null>(null)
  const listRef = useRef<HTMLDivElement | null>(null)
  const editingRef = useRef(false)
  useEffect(() => { editingRef.current = editingId !== null }, [editingId])

  const activeSegment = useMemo(
    () => segments.find((s) => currentTime >= s.start && currentTime < s.end) ?? null,
    [segments, currentTime],
  )
  const mediaDuration = durationSeconds || segments[segments.length - 1]?.end || 0
  const proposalCount = Object.keys(proposals).length

  // Persist project so work can continue later.
  useEffect(() => {
    const data: SavedProject = {
      inputPath, outputDir, segments, durationSeconds, moments, selectedMoments,
    }
    try {
      localStorage.setItem(storageKey, JSON.stringify(data))
    } catch {
      // storage full: keep working in memory
    }
  }, [inputPath, outputDir, segments, durationSeconds, moments, selectedMoments])

  // Auto-scroll active segment, paused while editing manually.
  useEffect(() => {
    if (!activeSegment || editingRef.current) return
    listRef.current
      ?.querySelector(`[data-segment="${activeSegment.id}"]`)
      ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [activeSegment?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  function seekTo(seconds: number, play = false) {
    const media = mediaRef.current
    if (!media) return
    media.currentTime = seconds
    setCurrentTime(seconds)
    if (play) void media.play()
  }

  function togglePlay() {
    const media = mediaRef.current
    if (!media) return
    if (media.paused) void media.play()
    else media.pause()
  }

  // Keyboard shortcuts (space only when not typing).
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement
      const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
      if (event.key === ' ' && !typing) {
        event.preventDefault()
        togglePlay()
      } else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && !typing && segments.length) {
        event.preventDefault()
        const idx = activeSegment ? segments.findIndex((s) => s.id === activeSegment.id) : 0
        const next = segments[Math.min(segments.length - 1, Math.max(0, idx + (event.key === 'ArrowDown' ? 1 : -1)))]
        if (next) seekTo(next.start, true)
      } else if (event.key.toLowerCase() === 's' && (event.ctrlKey || event.metaKey)) {
        event.preventDefault()
        setEditingId(null)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  async function handlePickVideo() {
    const picked = await pickFile(
      [{ name: 'Video', extensions: ['mp4', 'mov', 'mkv', 'webm', 'avi'] }],
      { title: 'Pilih video yang mau dipotong', defaultPath: inputPath },
    )
    if (picked && picked !== inputPath) {
      setInputPath(picked)
      setSegments([])
      setMoments([])
      setSelectedMoments([])
      setProposals({})
      setAudioFallback('')
      setDurationSeconds(0)
    }
  }

  async function handlePickFolder() {
    const picked = await pickFolder({ title: 'Pilih folder hasil', defaultPath: outputDir })
    if (picked) setOutputDir(picked)
  }

  async function guard(label: string, work: () => Promise<void>) {
    setBusy(label)
    setError('')
    try {
      await work()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy('')
    }
  }

  const handleProbe = () =>
    guard('probe', async () => setProbe(await clipperProbe()))

  const handleTranscribe = () =>
    guard('transcribe', async () => {
      const result = await clipperTranscribe(inputPath.trim())
      setSegments(result.segments)
      setDurationSeconds(result.durationSeconds)
      setMoments([])
      setSelectedMoments([])
      setProposals({})
    })

  const handleAiFix = () =>
    guard('ai', async () => {
      if (!hasGeminiApiKey()) {
        throw new Error('API key Gemini belum diisi. Tambahkan di Pengaturan dulu.')
      }
      const corrections = await correctTranscriptWithGemini(
        segments.map((s) => ({ id: s.id, text: s.text })),
      )
      const next: Record<string, string> = {}
      for (const c of corrections) {
        const seg = segments.find((s) => s.id === c.segmentId)
        if (seg && seg.text.trim() !== c.correctedText.trim()) next[c.segmentId] = c.correctedText
      }
      setProposals(next)
      if (Object.keys(next).length === 0) {
        setError('AI tidak menemukan koreksi. Teks transkrip sudah rapi.')
      }
    })

  function acceptProposal(id: string) {
    const corrected = proposals[id]
    if (!corrected) return
    setSegments((prev) =>
      prev.map((s) => {
        if (s.id !== id) return s
        setUndoStack((u) => ({ ...u, [id]: s.text }))
        return withCorrectedText(s, corrected)
      }),
    )
    setProposals((prev) => {
      const next = { ...prev }
      delete next[id]
      return next
    })
    setMoments([])
  }

  function rejectProposal(id: string) {
    setProposals((prev) => {
      const next = { ...prev }
      delete next[id]
      return next
    })
  }

  function undoCorrection(id: string) {
    const previous = undoStack[id]
    if (previous === undefined) return
    setSegments((prev) => prev.map((s) => (s.id === id ? withCorrectedText(s, previous) : s)))
    setUndoStack((prev) => {
      const next = { ...prev }
      delete next[id]
      return next
    })
  }

  function editSegment(id: string, text: string) {
    setSegments((prev) => prev.map((s) => (s.id === id ? withCorrectedText(s, text) : s)))
    setMoments([])
  }

  const handleAnalyze = () =>
    guard('analyze', async () => {
      const result = await clipperAnalyze({
        segments,
        totalDuration: mediaDuration,
        clipDuration,
        maxClips,
      })
      setMoments(result.moments)
      setSelectedMoments(result.moments.map((m) => m.id))
    })

  const handleRun = (useMoments: boolean) =>
    guard('clip', async () => {
      const chosen = moments.filter((m) => selectedMoments.includes(m.id))
      setResult(
        await runClipper({
          inputPath,
          outputDir,
          engine,
          hookText: hookText.trim() || null,
          clipDuration,
          maxClips,
          segments: useMoments && segments.length ? segments : null,
          moments: useMoments && chosen.length ? chosen : null,
        }),
      )
    })

  async function handleMediaError() {
    if (audioFallback || !inputPath.trim()) return
    try {
      const { audioPath } = await clipperExtractAudio(inputPath.trim())
      setAudioFallback(audioPath)
    } catch (cause) {
      setError(
        `Format video tidak bisa diputar di sini dan ekstrak audio gagal: ${
          cause instanceof Error ? cause.message : String(cause)
        }`,
      )
    }
  }

  const mediaSrc = inputPath.trim() && isTauri()
    ? convertFileSrc(audioFallback || inputPath.trim())
    : ''

  return (
    <div className="clipper-page">
      <div className="campaign-tabs" role="tablist" aria-label="Mode clipper">
        <button type="button" role="tab" aria-selected={mode === 'campaign'}
          className={mode === 'campaign' ? 'active' : ''} onClick={() => setMode('campaign')}>
          Campaign Clipper 2 Tahap
        </button>
        <button type="button" role="tab" aria-selected={mode === 'viral'}
          className={mode === 'viral' ? 'active' : ''} onClick={() => setMode('viral')}>
          Cari Momen Viral (1 video)
        </button>
      </div>
      {mode === 'campaign' ? <CampaignClipperPanel /> : (<>

      {error && (
        <p className="storage-notice" role="alert">
          <TriangleAlert size={15} /> {error}
        </p>
      )}

      <section className="clipper-panel">
        <div className="form-field">
          <span>Video yang mau dipotong</span>
          <div className="path-field">
            <input
              value={inputPath}
              onChange={(event) => setInputPath(event.target.value)}
              placeholder="C:\videos\long-video.mp4"
              spellCheck={false}
              aria-label="Video yang mau dipotong"
            />
            <button type="button" className="button button-secondary" onClick={handlePickVideo} disabled={!!busy}>
              <FolderOpen size={15} /> Pilih video…
            </button>
          </div>
        </div>
        <div className="form-field">
          <span>Folder hasil</span>
          <div className="path-field">
            <input
              value={outputDir}
              onChange={(event) => setOutputDir(event.target.value)}
              placeholder="C:\videos\clips"
              spellCheck={false}
              aria-label="Folder hasil"
            />
            <button type="button" className="button button-secondary" onClick={handlePickFolder} disabled={!!busy}>
              <FolderOpen size={15} /> Pilih folder…
            </button>
          </div>
        </div>
        <div className="clipper-options">
          <label className="form-field">
            <span>Cara mengikuti wajah</span>
            <select value={engine} onChange={(e) => setEngine(e.target.value as ReframeEngine)}>
              <option value="auto">Otomatis</option>
              <option value="single">Satu orang</option>
              <option value="dual">Dua orang</option>
              <option value="multi">Banyak orang (podcast)</option>
            </select>
          </label>
          <label className="form-field">
            <span>Durasi tiap klip (detik)</span>
            <input type="number" min={5} max={600} value={clipDuration}
              onChange={(e) => setClipDuration(Number(e.target.value))} />
          </label>
          <label className="form-field">
            <span>Jumlah klip maksimal</span>
            <input type="number" min={1} max={100} value={maxClips}
              onChange={(e) => setMaxClips(Number(e.target.value))} />
          </label>
        </div>
        <label className="form-field">
          <span>Teks hook (boleh kosong)</span>
          <input value={hookText} onChange={(e) => setHookText(e.target.value)}
            placeholder="Kosongkan saja kalau mau diambil otomatis dari isi video" spellCheck={false} />
        </label>
        <div className="clipper-actions">
          <button type="button" className="button" onClick={handleProbe} disabled={!!busy}>
            Cek kesiapan
          </button>
          <button type="button" className="button button-secondary"
            onClick={() => void handleRun(false)}
            disabled={!!busy || !inputPath.trim() || !outputDir.trim()}>
            <Scissors size={15} /> Buat klip langsung (cara lama)
          </button>
        </div>
        {probe && (
          <div className="clipper-result">
            <p>
              <strong>{probe.ready ? 'Siap dipakai.' : 'Belum siap.'}</strong>{' '}
              Python {probe.python} · Model Whisper {probe.whisperModel}
              {probe.modelCached ? ' (sudah terunduh)' : ' (diunduh saat pertama dipakai)'}
            </p>
            {!probe.ready && (
              <p>Yang masih kurang: {probe.missing.join(', ')}.</p>
            )}
          </div>
        )}
      </section>

      <section className="clipper-panel clipper-step">
        <h3>1 · Transkrip Audio</h3>
        <p className="clipper-hint">
          Audio video bahan diubah jadi teks per segmen + kata pakai Whisper
          (Bahasa Indonesia). Hasilnya tersimpan, bisa dilanjut kapan saja.
        </p>
        <div className="clipper-actions">
          <button type="button" className="button button-primary" onClick={handleTranscribe}
            disabled={!!busy || !inputPath.trim()}>
            {busy === 'transcribe' ? 'Mentranskrip… (sebanding durasi video)' : segments.length ? 'Transkrip ulang' : 'Transkrip audio'}
          </button>
          {segments.length > 0 && (
            <span className="clipper-hint">
              {segments.length} segmen · durasi {formatTimestamp(mediaDuration)}
            </span>
          )}
        </div>
      </section>

      {segments.length > 0 && (
        <section className="clipper-panel clipper-step">
          <h3>2 · Perbaiki Teks sambil Mendengarkan</h3>
          <div className="clipper-actions">
            <button type="button" className="button" onClick={handleAiFix} disabled={!!busy}>
              <Sparkles size={15} /> {busy === 'ai' ? 'AI memeriksa…' : 'Perbaiki dengan AI'}
            </button>
            {proposalCount > 0 && (
              <>
                <span className="clipper-hint">
                  AI mengusulkan koreksi di {proposalCount} segmen. Timestamp tidak diubah,
                  tidak ada yang diterapkan otomatis.
                </span>
                <button type="button" className="button button-secondary"
                  onClick={() => Object.keys(proposals).forEach(acceptProposal)}>
                  Terima semua usulan
                </button>
                <button type="button" className="button button-secondary"
                  onClick={() => setProposals({})}>
                  Tolak semua
                </button>
              </>
            )}
          </div>

          <div className="clipper-editor">
            <div className="clipper-player">
              {mediaSrc && !audioFallback && (
                <video
                  ref={(el) => { mediaRef.current = el }}
                  src={mediaSrc}
                  onTimeUpdate={(e) => {
                    const t = e.currentTarget.currentTime
                    setCurrentTime(t)
                    if (loopSegment && activeSegment && t >= activeSegment.end) {
                      e.currentTarget.currentTime = activeSegment.start
                    }
                  }}
                  onPlay={() => setPlaying(true)}
                  onPause={() => setPlaying(false)}
                  onError={() => void handleMediaError()}
                  playsInline
                />
              )}
              {mediaSrc && audioFallback && (
                <>
                  <p className="clipper-hint">
                    Format video tidak terputar di sini, jadi yang diputar audio
                    hasil ekstrak FFmpeg.
                  </p>
                  <audio
                    ref={(el) => { mediaRef.current = el }}
                    src={mediaSrc}
                    onTimeUpdate={(e) => {
                      const t = e.currentTarget.currentTime
                      setCurrentTime(t)
                      if (loopSegment && activeSegment && t >= activeSegment.end) {
                        e.currentTarget.currentTime = activeSegment.start
                      }
                    }}
                    onPlay={() => setPlaying(true)}
                    onPause={() => setPlaying(false)}
                  />
                </>
              )}
              <div className="clipper-player-controls">
                <button type="button" className="button button-primary" onClick={togglePlay}>
                  {playing ? <Pause size={15} /> : <Play size={15} />}
                  {playing ? 'Jeda' : 'Putar'}
                </button>
                <span>{formatTimestamp(currentTime)} / {formatTimestamp(mediaDuration)}</span>
                {speeds.map((value) => (
                  <button key={value} type="button"
                    className={speed === value ? 'button button-secondary clipper-speed-active' : 'button button-secondary'}
                    onClick={() => {
                      setSpeed(value)
                      if (mediaRef.current) mediaRef.current.playbackRate = value
                    }}>
                    {String(value).replace('.', ',')}×
                  </button>
                ))}
                <button type="button"
                  className={loopSegment ? 'button button-secondary clipper-speed-active' : 'button button-secondary'}
                  onClick={() => setLoopSegment((v) => !v)}>
                  <Repeat size={14} /> Ulang segmen ini
                </button>
              </div>
              <div className="clipper-seek">
                <input
                  type="range" min={0} max={Math.max(1, mediaDuration)} step={0.1}
                  value={Math.min(currentTime, mediaDuration)}
                  onChange={(e) => seekTo(Number(e.target.value))}
                  aria-label="Posisi putar"
                />
                <div className="clipper-seek-marks" aria-hidden="true">
                  {segments.map((s) => (
                    <span key={s.id} style={{ left: `${mediaDuration ? (s.start / mediaDuration) * 100 : 0}%` }} />
                  ))}
                </div>
              </div>
              <p className="clipper-hint">
                Spasi putar/jeda · ↑↓ segmen sebelum/sesudah · Ctrl+S selesai edit.
                Klik segmen untuk lompat ke detiknya.
              </p>
            </div>

            <div className="clipper-segments" ref={listRef}>
              {segments.map((segment) => {
                const proposal = proposals[segment.id]
                const isActive = activeSegment?.id === segment.id
                return (
                  <article
                    key={segment.id}
                    data-segment={segment.id}
                    className={isActive ? 'clipper-segment clipper-segment-active' : 'clipper-segment'}
                  >
                    <button type="button" className="clipper-segment-time"
                      onClick={() => seekTo(segment.start, true)}>
                      {formatTimestamp(segment.start)}
                      {isActive && <span className="clipper-playing-badge">SEDANG DIPUTAR</span>}
                    </button>
                    {editingId === segment.id ? (
                      <textarea
                        autoFocus
                        defaultValue={segment.text}
                        rows={2}
                        aria-label={`Teks segmen ${formatTimestamp(segment.start)}`}
                        onBlur={(e) => {
                          editSegment(segment.id, e.target.value.trim() || segment.text)
                          setEditingId(null)
                        }}
                      />
                    ) : (
                      <p onClick={() => seekTo(segment.start, true)}>
                        {segment.words.length
                          ? segment.words.map((word, i) => (
                              <span
                                key={i}
                                className={
                                  isActive && currentTime >= word.start && currentTime < word.end
                                    ? 'clipper-word-active'
                                    : undefined
                                }
                              >
                                {word.word}{' '}
                              </span>
                            ))
                          : segment.text}
                      </p>
                    )}
                    <div className="clipper-segment-actions">
                      <button type="button" className="button button-secondary"
                        onClick={() => setEditingId(segment.id)}>
                        Edit manual
                      </button>
                      {undoStack[segment.id] !== undefined && (
                        <button type="button" className="button button-secondary"
                          onClick={() => undoCorrection(segment.id)}>
                          <Undo2 size={14} /> Urungkan koreksi
                        </button>
                      )}
                    </div>
                    {proposal && (
                      <div className="clipper-proposal">
                        <p>
                          {diffWords(segment.text, proposal).map((part, i) =>
                            part.kind === 'same' ? (
                              <span key={i}>{part.text} </span>
                            ) : part.kind === 'removed' ? (
                              <del key={i} className="clipper-diff-removed">{part.text} </del>
                            ) : (
                              <ins key={i} className="clipper-diff-added">{part.text} </ins>
                            ),
                          )}
                        </p>
                        <div className="clipper-segment-actions">
                          <button type="button" className="button button-primary"
                            onClick={() => acceptProposal(segment.id)}>
                            <Check size={14} /> Terima
                          </button>
                          <button type="button" className="button button-secondary"
                            onClick={() => rejectProposal(segment.id)}>
                            <X size={14} /> Tolak
                          </button>
                        </div>
                      </div>
                    )}
                  </article>
                )
              })}
            </div>
          </div>
        </section>
      )}

      {segments.length > 0 && (
        <section className="clipper-panel clipper-step">
          <h3>3 · Analisis Momen Menarik</h3>
          <p className="clipper-hint">
            Momen dianalisis dari teks yang sudah kamu perbaiki. Centang yang
            mau dibuat klip; subtitle dan hook memakai teks koreksimu.
          </p>
          <div className="clipper-actions">
            <button type="button" className="button" onClick={handleAnalyze} disabled={!!busy}>
              {busy === 'analyze' ? 'Menganalisis…' : 'Analisis momen menarik'}
            </button>
            {moments.length > 0 && (
              <button type="button" className="button button-primary"
                onClick={() => void handleRun(true)}
                disabled={!!busy || !outputDir.trim() || selectedMoments.length === 0}>
                <Scissors size={15} />
                {busy === 'clip' ? 'Membuat klip…' : `Buat klip (${selectedMoments.length} momen)`}
              </button>
            )}
          </div>
          {moments.map((moment) => (
            <label key={moment.id} className="clipper-moment">
              <input
                type="checkbox"
                checked={selectedMoments.includes(moment.id)}
                onChange={(e) =>
                  setSelectedMoments((prev) =>
                    e.target.checked
                      ? [...prev, moment.id]
                      : prev.filter((id) => id !== moment.id),
                  )
                }
              />
              <span className="clipper-moment-score">{moment.score}</span>
              <span>
                <strong>
                  {formatTimestamp(moment.start)}–{formatTimestamp(moment.end)}
                </strong>{' '}
                {moment.title}
                <small>{moment.reason}</small>
              </span>
            </label>
          ))}
        </section>
      )}

      {result && (
        <section className="clipper-panel">
          <div className="clipper-result">
            <p>
              <strong>Selesai:</strong> {result.successClips}/{result.totalClips} klip di{' '}
              {result.outputDir}
            </p>
            {result.clips.map((clip) => (
              <p key={clip.path}>
                {clip.path}
                {clip.title ? ` — ${clip.title}` : ''}
              </p>
            ))}
          </div>
        </section>
      )}
      </>)}
    </div>
  )
}
