import { useEffect, useMemo, useRef, useState } from 'react'
import { convertFileSrc, isTauri } from '@tauri-apps/api/core'
import { getCurrentWebview } from '@tauri-apps/api/webview'
import { Link } from 'react-router-dom'
import {
  Captions,
  Check,
  Copy,
  FolderOpen,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Scissors,
  Sparkles,
  Trash2,
  TriangleAlert,
  Undo2,
} from 'lucide-react'
import { PageHeading } from '../components/PageHeading'
import {
  listCaptionPresets,
  listTextAnimationPresets,
  type CaptionAlign,
  type CaptionPresetSummary,
  type TextAnimationPreset,
} from '../lib/captions'
import { captionPresetStyle } from '../lib/captionPresetStyles'
import { segmentsToWordsJson } from '../lib/captionExport'
import { clipperProbe, clipperTranscribe } from '../lib/clipper'
import { pickFiles } from '../lib/filePicker'
import { correctTranscriptWithGemini, hasGeminiApiKey } from '../lib/geminiDirector'
import { TRANSITION_OPTIONS } from '../lib/joinClips'
import { openProductionFolder } from '../lib/productionLibrary'
import {
  diffWords,
  formatTimestamp,
  withCorrectedText,
  type TranscriptSegment,
} from '../lib/transcript'
import {
  onPotongProgress,
  potongPrepareTranscriptAudio,
  potongProbeVideo,
  potongRenderVideo,
} from '../lib/videoEditor'
import {
  clampTrim,
  formatClock,
  makeSegment,
  segmentAtTime,
  segmentEffectiveSeconds,
  segmentOffsets,
  sourceTimeAt,
  splitSegmentAt,
  timelineDuration,
  timelineSignature,
  type EditorSegment,
  type EditorTransitionKind,
} from '../lib/videoEditorTimeline'
import type { AffiliateRenderResult } from '../lib/cinematicRenderer'
import '../components/textAnimation.css'
import './videoEditor.css'

const VIDEO_FILTERS = [
  { name: 'Video', extensions: ['mp4', 'mov', 'mkv', 'webm', 'avi', 'm4v'] },
]
const VIDEO_EXTENSIONS = VIDEO_FILTERS[0].extensions

const FALLBACK_PRESETS: CaptionPresetSummary[] = [
  ['stabilo-lime', 'Stabilo Lime', 3],
  ['kata-kotak-merah', 'Kata Kotak Merah', 1],
  ['stiker-putih', 'Stiker Putih', 1],
  ['neon-pink', 'Neon Pink', 3],
  ['kotak-kaca', 'Kotak Kaca', 3],
  ['outline-komik', 'Outline Komik', 1],
  ['kata-tebal-putih', 'Kata Tebal Putih', 1],
  ['baris-isi-kuning', 'Baris Isi Kuning', 3],
].map(([id, name, wordsPerLine]) => ({
  id: id as string,
  name: name as string,
  category: '',
  fontFamily: '',
  wordsPerLine: wordsPerLine as number,
}))

const FALLBACK_ANIMATIONS: TextAnimationPreset[] = [
  ['pop', 'Pop'],
  ['typewriter', 'Mesin Tik'],
  ['kinetik', 'Kinetik'],
  ['word-by-word', 'Muncul per Kata'],
  ['highlight-kata', 'Sorot Kata'],
  ['bounce', 'Memantul'],
  ['fade', 'Fade Halus'],
  ['pulse', 'Berdenyut'],
].map(([id, name]) => ({ id, name, description: '' }))

const BOX_ANIMATIONS = [
  { id: 'sorotan-berjalan', name: 'Sorotan Berjalan' },
  { id: 'sapuan-masuk', name: 'Sapuan Masuk' },
  { id: 'kotak-berdenyut', name: 'Kotak Berdenyut' },
  { id: 'kotak-memanjang', name: 'Kotak Memanjang' },
  { id: 'kotak-diam', name: 'Kotak Diam' },
]

function fileName(path: string): string {
  return path.split(/[/\\]/).filter(Boolean).pop() ?? path
}

function stemName(path: string): string {
  return fileName(path).replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ')
}

function isVideoPath(path: string): boolean {
  const ext = path.split('.').pop()?.toLowerCase() ?? ''
  return VIDEO_EXTENSIONS.includes(ext)
}

export function VideoEditorPage() {
  const [segments, setSegments] = useState<EditorSegment[]>([])
  const [selectedId, setSelectedId] = useState('')
  const [history, setHistory] = useState<EditorSegment[][]>([])
  const [playhead, setPlayhead] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [title, setTitle] = useState('')
  const [dragOver, setDragOver] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState('')

  // Transkrip
  const [useCaption, setUseCaption] = useState(true)
  const [transcript, setTranscript] = useState<TranscriptSegment[]>([])
  const [transcriptSignature, setTranscriptSignature] = useState('')
  const [audioPath, setAudioPath] = useState('')
  const [audioTime, setAudioTime] = useState(0)
  const [audioPlaying, setAudioPlaying] = useState(false)
  const [audioSpeed, setAudioSpeed] = useState(1)
  const [repeatUntil, setRepeatUntil] = useState<number | null>(null)
  const [proposals, setProposals] = useState<Record<string, string>>({})
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editText, setEditText] = useState('')
  const [whisperStatus, setWhisperStatus] = useState('')
  const [transcribePhase, setTranscribePhase] = useState('')
  const [transcribePercent, setTranscribePercent] = useState<number | null>(null)
  const [transcribeElapsed, setTranscribeElapsed] = useState(0)

  // Caption 2B
  const [presets, setPresets] = useState<CaptionPresetSummary[]>(FALLBACK_PRESETS)
  const [presetId, setPresetId] = useState('stabilo-lime')
  const [animations, setAnimations] = useState<TextAnimationPreset[]>(FALLBACK_ANIMATIONS)
  const [animationId, setAnimationId] = useState('pop')
  const [boxAnimationId, setBoxAnimationId] = useState('sorotan-berjalan')
  const [useModel, setUseModel] = useState(true)
  const [useAnimation, setUseAnimation] = useState(true)
  const [captionY, setCaptionY] = useState(58)
  const [captionX, setCaptionX] = useState(45)
  const [captionScale, setCaptionScale] = useState(100)
  const [captionAlign, setCaptionAlign] = useState<CaptionAlign>('tengah')

  // Render
  const [renderPercent, setRenderPercent] = useState<number | null>(null)
  const [renderPhase, setRenderPhase] = useState('')
  const [result, setResult] = useState<AffiliateRenderResult | null>(null)

  const videoRef = useRef<HTMLVideoElement | null>(null)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const segmentsRef = useRef<EditorSegment[]>([])
  const playheadRef = useRef(0)
  const playingRef = useRef(false)
  useEffect(() => {
    segmentsRef.current = segments
    playheadRef.current = playhead
    playingRef.current = playing
  }, [segments, playhead, playing])
  const lastHistoryPush = useRef(0)

  const total = timelineDuration(segments)
  const offsets = useMemo(() => segmentOffsets(segments), [segments])
  const selectedIndex = segments.findIndex((s) => s.id === selectedId)
  const selected = selectedIndex >= 0 ? segments[selectedIndex] : segments[0]
  const atPlayhead = segmentAtTime(segments, playhead)
  const previewSegment = atPlayhead ? segments[atPlayhead.index] : undefined
  const signature = timelineSignature(segments)
  const transcriptStale = transcript.length > 0 && transcriptSignature !== signature
  const activeLine =
    transcript.find((line) => audioTime >= line.start && audioTime < line.end) ?? null
  const previewLine =
    transcript.find((line) => playhead >= line.start && playhead < line.end) ??
    transcript[0] ??
    null
  const selectedPreset = presets.find((preset) => preset.id === presetId)
  const presetStyle = captionPresetStyle(presetId)

  useEffect(() => {
    listCaptionPresets()
      .then((loaded) => {
        if (loaded.length > 0) setPresets(loaded)
      })
      .catch(() => {})
    listTextAnimationPresets()
      .then((loaded) => {
        if (loaded.length > 0) setAnimations(loaded)
      })
      .catch(() => {})
    if (isTauri()) {
      clipperProbe()
        .then((probe) =>
          setWhisperStatus(
            probe.ready
              ? `Whisper lokal siap · model ${probe.whisperModel} tersimpan di komputer · tanpa internet`
              : `Whisper belum siap: ${probe.missing.join(', ') || 'model belum terunduh'}`,
          ),
        )
        .catch(() => setWhisperStatus('Status Whisper tidak terbaca'))
    }
  }, [])

  useEffect(() => {
    let unlisten: (() => void) | undefined
    onPotongProgress((progress) => {
      if (progress.phase === 'audio') {
        setTranscribePercent(progress.percent)
      } else {
        setRenderPercent(progress.percent)
        setRenderPhase(progress.phase)
      }
    }).then((fn) => {
      unlisten = fn
    })
    return () => unlisten?.()
  }, [])

  // Seret & letakkan file dari Explorer/Finder (path asli dari Tauri).
  useEffect(() => {
    if (!isTauri()) return
    let unlisten: (() => void) | undefined
    getCurrentWebview()
      .onDragDropEvent((event) => {
        if (event.payload.type === 'enter' || event.payload.type === 'over') {
          setDragOver(true)
        } else if (event.payload.type === 'leave') {
          setDragOver(false)
        } else if (event.payload.type === 'drop') {
          setDragOver(false)
          void addFiles(event.payload.paths)
        }
      })
      .then((fn) => {
        unlisten = fn
      })
      .catch(() => {})
    return () => unlisten?.()
    // addFiles memakai ref/state terbaru lewat segmentsRef.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function pushHistory() {
    const now = Date.now()
    if (now - lastHistoryPush.current < 600) return
    lastHistoryPush.current = now
    setHistory((current) => [...current.slice(-49), segmentsRef.current])
  }

  function mutate(next: EditorSegment[], record = true) {
    if (record) pushHistory()
    setSegments(next)
    setResult(null)
  }

  async function addFiles(paths: string[]) {
    const videos = paths.filter(isVideoPath)
    if (videos.length === 0) {
      if (paths.length > 0) setError('File yang dimasukkan bukan video yang dikenal.')
      return
    }
    setBusy('probe')
    setError('')
    try {
      const added: EditorSegment[] = []
      for (const path of videos) {
        const probe = await potongProbeVideo(path)
        added.push(makeSegment(path, fileName(path), probe.durationSeconds))
      }
      const next = [...segmentsRef.current, ...added]
      mutate(next)
      setSelectedId(added[0].id)
      if (!title.trim()) setTitle(stemName(videos[0]))
      setNotice(
        `${added.length} video masuk ke garis waktu. Potong di playhead, hapus bagian, atur trim/kecepatan/volume.`,
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy('')
    }
  }

  async function handlePick() {
    const paths = await pickFiles(VIDEO_FILTERS, { title: 'Masukkan video bahan' })
    if (paths.length > 0) await addFiles(paths)
  }

  function updateSelected(patch: Partial<EditorSegment>) {
    if (!selected) return
    mutate(
      segments.map((segment) =>
        segment.id === selected.id ? clampTrim(segment, patch) : segment,
      ),
    )
  }

  function handleSplit() {
    const at = segmentAtTime(segments, playhead)
    if (!at) return
    const next = splitSegmentAt(segments, at.index, playhead)
    if (!next) {
      setError('Playhead terlalu dekat tepi bagian. Geser sedikit lalu potong lagi.')
      return
    }
    setError('')
    mutate(next)
    setSelectedId(next[at.index + 1].id)
  }

  function handleDelete() {
    if (!selected) return
    const next = segments.filter((segment) => segment.id !== selected.id)
    mutate(next)
    setSelectedId(next[Math.min(selectedIndex, next.length - 1)]?.id ?? '')
    setPlayhead(0)
  }

  function handleDuplicate() {
    if (!selected) return
    const copy: EditorSegment = {
      ...selected,
      id: `${selected.id}-salinan-${Date.now().toString(36)}`,
    }
    const next = [...segments]
    next.splice(selectedIndex + 1, 0, copy)
    mutate(next)
    setSelectedId(copy.id)
  }

  function handleMove(direction: -1 | 1) {
    const target = selectedIndex + direction
    if (selectedIndex < 0 || target < 0 || target >= segments.length) return
    const next = [...segments]
    const [moved] = next.splice(selectedIndex, 1)
    next.splice(target, 0, moved)
    mutate(next)
  }

  function handleUndo() {
    setHistory((current) => {
      const previous = current[current.length - 1]
      if (previous) {
        setSegments(previous)
        setSelectedId(previous[0]?.id ?? '')
      }
      return current.slice(0, -1)
    })
  }

  function seekGlobal(time: number) {
    const clamped = Math.min(Math.max(0, time), total)
    setPlayhead(clamped)
    const at = segmentAtTime(segments, clamped)
    const video = videoRef.current
    if (at && video && previewSegment?.id === segments[at.index]?.id) {
      video.currentTime = sourceTimeAt(segments[at.index], at.localSeconds)
    }
  }

  function handleVideoTimeUpdate() {
    const video = videoRef.current
    const at = segmentAtTime(segmentsRef.current, playheadRef.current)
    if (!video || !at) return
    const segment = segmentsRef.current[at.index]
    if (!segment) return
    if (video.currentTime >= segment.endSeconds - 0.03) {
      const nextOffset = segmentOffsets(segmentsRef.current)[at.index + 1]
      if (nextOffset === undefined) {
        setPlaying(false)
        setPlayhead(timelineDuration(segmentsRef.current))
        video.pause()
      } else {
        setPlayhead(nextOffset)
        setSelectedId(segmentsRef.current[at.index + 1].id)
      }
      return
    }
    if (playingRef.current) {
      const offset = segmentOffsets(segmentsRef.current)[at.index]
      setPlayhead(offset + (video.currentTime - segment.startSeconds) / segment.speed)
    }
  }

  async function handleTranscribe() {
    if (segments.length === 0) return
    setBusy('transcribe')
    setError('')
    setNotice('')
    setProposals({})
    setTranscribePhase('audio')
    setTranscribePercent(0)
    setTranscribeElapsed(0)
    const started = Date.now()
    const timer = window.setInterval(
      () => setTranscribeElapsed(Math.round((Date.now() - started) / 1000)),
      500,
    )
    try {
      const audio = await potongPrepareTranscriptAudio(segments)
      setAudioPath(audio.audioPath)
      setAudioTime(0)
      setTranscribePhase('whisper')
      setTranscribePercent(null)
      const result = await clipperTranscribe(audio.audioPath)
      setTranscript(result.segments)
      setTranscriptSignature(signature)
      setNotice(
        `Transkrip selesai: ${result.segments.length} baris dari suara hasil potongan ` +
          `(${formatClock(audio.durationSeconds)}). Edit sambil dengar, lalu pilih model caption.`,
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      window.clearInterval(timer)
      setBusy('')
      setTranscribePhase('')
      setTranscribePercent(null)
    }
  }

  async function handleAiCorrect() {
    if (transcript.length === 0) return
    if (!hasGeminiApiKey()) {
      setError('API key AI belum diatur. Buka Pengaturan dulu, atau edit manual saja.')
      return
    }
    setBusy('ai')
    setError('')
    try {
      const corrections = await correctTranscriptWithGemini(
        transcript.map((line) => ({ id: line.id, text: line.text })),
      )
      const next: Record<string, string> = {}
      for (const correction of corrections) {
        const line = transcript.find((item) => item.id === correction.segmentId)
        if (line && line.text !== correction.correctedText) {
          next[correction.segmentId] = correction.correctedText
        }
      }
      setProposals(next)
      setNotice(
        Object.keys(next).length > 0
          ? `AI mengusulkan ${Object.keys(next).length} perbaikan. Kamu yang setujui per baris.`
          : 'AI tidak menemukan kata yang perlu dibetulkan.',
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy('')
    }
  }

  function applyProposal(id: string) {
    const text = proposals[id]
    if (!text) return
    setTranscript((current) =>
      current.map((line) => (line.id === id ? withCorrectedText(line, text) : line)),
    )
    setProposals((current) => {
      const next = { ...current }
      delete next[id]
      return next
    })
  }

  function seekAudio(time: number, play = false) {
    const audio = audioRef.current
    setAudioTime(time)
    seekGlobal(time)
    if (audio) {
      audio.currentTime = time
      audio.playbackRate = audioSpeed
      if (play) void audio.play()
    }
  }

  async function handleRender(withCaption: boolean) {
    if (segments.length === 0) return
    if (withCaption && transcript.length === 0) {
      setError('Transkrip belum ada. Jalankan Transkrip otomatis dulu.')
      return
    }
    if (withCaption && transcriptStale) {
      setError(
        'Garis waktu berubah setelah transkrip dibuat, timing caption tidak cocok lagi. ' +
          'Transkrip ulang, atau render tanpa caption.',
      )
      return
    }
    setBusy('render')
    setError('')
    setNotice('')
    setResult(null)
    setRenderPercent(0)
    setRenderPhase('render')
    try {
      const rendered = await potongRenderVideo({
        title: title.trim() || 'Potong Video',
        segments,
        useCaption: withCaption,
        wordsJson: withCaption ? segmentsToWordsJson(transcript) : '',
        presetId,
        useModel,
        useAnimation,
        animationId,
        boxAnimationId,
        xPercent: captionX,
        yPercent: captionY,
        align: captionAlign,
        scalePercent: captionScale,
        description: withCaption
          ? transcript.map((line) => line.text).join(' ').slice(0, 500)
          : '',
      })
      setResult(rendered)
      setNotice('Render selesai dan sudah masuk Hasil Produksi.')
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy('')
      setRenderPercent(null)
    }
  }

  const previewSrc =
    previewSegment && isTauri() ? convertFileSrc(previewSegment.sourcePath) : ''
  const audioSrc = audioPath && isTauri() ? convertFileSrc(audioPath) : ''
  const waveformBars = useMemo(() => {
    const bars = 72
    return Array.from({ length: bars }, (_, i) => {
      const t = total > 0 ? (i / bars) * total : 0
      const inLine = transcript.some((line) => t >= line.start && t < line.end)
      return inLine ? 55 + ((i * 37) % 45) : 18 + ((i * 13) % 20)
    })
  }, [total, transcript])

  return (
    <div className={`video-editor${dragOver ? ' video-editor-drag' : ''}`}>
      <div className="video-editor-head">
        <PageHeading
          eyebrow="Potong Video"
          title="Potong Video + Caption"
          description="Potong videonya, transkrip suaranya, kasih caption, render sekali jadi."
        />
        <div className="video-editor-head-actions">
          <span>atau seret &amp; letakkan file</span>
          <button
            type="button"
            className="button button-primary"
            onClick={() => void handlePick()}
            disabled={busy === 'probe'}
          >
            <Plus size={16} /> {busy === 'probe' ? 'Membaca video…' : 'Masukkan Video'}
          </button>
        </div>
      </div>

      <div className="video-editor-steps" aria-label="Langkah">
        <span className={segments.length > 0 ? 'done' : 'active'}>
          {segments.length > 0 ? <Check size={15} /> : <b>1</b>} 1 · Potong
          {segments.length > 0 &&
            ` — ${new Set(segments.map((s) => s.sourcePath)).size} file, ${segments.length} bagian, total ${formatClock(total)}`}
        </span>
        <span className={transcript.length > 0 && !transcriptStale ? 'done' : segments.length > 0 ? 'active' : ''}>
          {transcript.length > 0 && !transcriptStale ? <Check size={15} /> : <b>2</b>}{' '}
          Caption — transkrip dulu, lalu model &amp; animasi teks
        </span>
        <span className={result ? 'done' : ''}>
          {result ? <Check size={15} /> : <b>3</b>} 3 · Render — MP4 caption terbakar
        </span>
      </div>

      {error && (
        <p className="video-editor-alert video-editor-alert-error" role="alert">
          <TriangleAlert size={16} /> {error}
        </p>
      )}
      {notice && <p className="video-editor-alert">{notice}</p>}

      <div className="video-editor-grid">
        <section className="video-editor-preview panel" aria-label="Pratinjau">
          <h2>Pratinjau · 9:16</h2>
          <div className="video-editor-frame">
            {previewSegment && previewSrc ? (
              <video
                key={previewSegment.id}
                ref={videoRef}
                src={previewSrc}
                autoPlay={playing}
                playsInline
                onLoadedMetadata={(event) => {
                  const at = segmentAtTime(segmentsRef.current, playheadRef.current)
                  if (at) {
                    event.currentTarget.currentTime = sourceTimeAt(
                      segmentsRef.current[at.index],
                      at.localSeconds,
                    )
                  }
                  event.currentTarget.playbackRate = previewSegment.speed
                  event.currentTarget.volume = Math.min(1, previewSegment.volume)
                }}
                onTimeUpdate={handleVideoTimeUpdate}
                onPlay={() => setPlaying(true)}
                onPause={() => setPlaying(false)}
              />
            ) : (
              <div className="video-editor-frame-empty">
                <Scissors size={28} />
                <p>
                  {segments.length === 0
                    ? 'Masukkan video dulu, pratinjaunya tampil di sini.'
                    : 'Pratinjau hanya tampil di aplikasi desktop.'}
                </p>
              </div>
            )}
            <div className="video-editor-safe-line" aria-hidden="true">
              <span>zona keranjang — caption di atas garis ini</span>
            </div>
            {useCaption && previewLine && (
              <div
                className="video-editor-caption-overlay"
                style={{
                  top: `${captionY}%`,
                  left: `${captionX}%`,
                  transform: `translate(-50%, -50%) scale(${captionScale / 100})`,
                  textAlign:
                    captionAlign === 'kiri'
                      ? 'left'
                      : captionAlign === 'kanan'
                        ? 'right'
                        : 'center',
                  color: useModel ? presetStyle.textColor : '#ffffff',
                  background: useModel
                    ? (presetStyle.boxColor ?? 'transparent')
                    : 'transparent',
                  fontFamily: useModel ? presetStyle.fontFamily : undefined,
                  textTransform: useModel && presetStyle.uppercase ? 'uppercase' : 'none',
                }}
                aria-hidden="true"
              >
                {previewLine.words.length > 0
                  ? previewLine.words
                      .slice(
                        Math.floor(
                          Math.max(
                            0,
                            previewLine.words.findIndex(
                              (word) => playhead >= word.start && playhead < word.end,
                            ),
                          ) / Math.max(1, selectedPreset?.wordsPerLine ?? 3),
                        ) * Math.max(1, selectedPreset?.wordsPerLine ?? 3),
                        Math.floor(
                          Math.max(
                            0,
                            previewLine.words.findIndex(
                              (word) => playhead >= word.start && playhead < word.end,
                            ),
                          ) / Math.max(1, selectedPreset?.wordsPerLine ?? 3),
                        ) *
                          Math.max(1, selectedPreset?.wordsPerLine ?? 3) +
                          Math.max(1, selectedPreset?.wordsPerLine ?? 3),
                      )
                      .map((word, i) => (
                      <span
                        key={i}
                        className={
                          playhead >= word.start && playhead < word.end
                            ? 'video-editor-word-active'
                            : undefined
                        }
                        style={
                          playhead >= word.start && playhead < word.end && useModel
                            ? { background: presetStyle.highlightColor, color: '#111' }
                            : undefined
                        }
                      >
                        {word.word}{' '}
                      </span>
                    ))
                  : previewLine.text}
              </div>
            )}
          </div>
          <div className="video-editor-transport">
            <button
              type="button"
              className="button button-primary video-editor-play"
              disabled={segments.length === 0}
              onClick={() => {
                const video = videoRef.current
                if (!video) return
                if (playing) video.pause()
                else void video.play()
              }}
              aria-label={playing ? 'Jeda' : 'Putar'}
            >
              {playing ? <Pause size={16} /> : <Play size={16} />}
            </button>
            <span>
              {formatClock(playhead)} / {formatClock(total)}
            </span>
            <input
              type="range"
              min={0}
              max={Math.max(0.01, total)}
              step={0.01}
              value={Math.min(playhead, total)}
              disabled={segments.length === 0}
              aria-label="Playhead garis waktu"
              onChange={(event) => seekGlobal(Number(event.target.value))}
            />
          </div>
          <p className="video-editor-hint">
            Kata yang sedang diucapkan <strong>disorot</strong> mengikuti suara. Posisi
            caption <strong>{captionY <= 65 ? 'aman' : 'masuk zona keranjang'}</strong> ·
            selesai di atas garis 65%. Model {selectedPreset?.name ?? presetId}.
            Transisi tampil saat render.
          </p>
        </section>

        <div className="video-editor-main">
          <section className="panel video-editor-timeline" aria-label="Garis waktu">
            <div className="video-editor-section-head">
              <h2>Garis waktu hasil potongan</h2>
              <span>total hasil {formatClock(total)}</span>
            </div>
            {segments.length === 0 ? (
              <button
                type="button"
                className="video-editor-drop"
                onClick={() => void handlePick()}
              >
                <Plus size={18} /> Masukkan Video atau seret file ke sini
                <small>mp4 · mov · mkv · webm · avi — bisa beberapa file sekaligus</small>
              </button>
            ) : (
              <>
                <div className="video-editor-track" role="listbox" aria-label="Bagian video">
                  {segments.map((segment, index) => {
                    const width = total > 0 ? (segmentEffectiveSeconds(segment) / total) * 100 : 0
                    const isPlayheadHere = atPlayhead?.index === index
                    return (
                      <button
                        key={segment.id}
                        type="button"
                        role="option"
                        aria-selected={selected?.id === segment.id}
                        className={`video-editor-segment${
                          selected?.id === segment.id ? ' selected' : ''
                        }${isPlayheadHere ? ' playhead-here' : ''}`}
                        style={{ flexBasis: `${Math.max(9, width)}%` }}
                        onClick={() => {
                          setSelectedId(segment.id)
                          seekGlobal(offsets[index])
                        }}
                        title={segment.sourceName}
                      >
                        <strong>
                          Bagian {index + 1}
                          {selected?.id === segment.id ? ' terpilih' : ''}
                        </strong>
                        <small>
                          {segment.sourceName} · {formatClock(segment.startSeconds)}–
                          {formatClock(segment.endSeconds)}
                          {segment.speed !== 1 && ` · ${segment.speed}×`}
                        </small>
                        {index < segments.length - 1 &&
                          segment.transitionAfter !== 'none' && (
                            <small className="video-editor-transition-tag">
                              {TRANSITION_OPTIONS.find(
                                (option) => option.value === segment.transitionAfter,
                              )?.label ?? segment.transitionAfter}{' '}
                              {segment.transitionSeconds}s
                            </small>
                          )}
                      </button>
                    )
                  })}
                  <button
                    type="button"
                    className="video-editor-add-clip"
                    onClick={() => void handlePick()}
                  >
                    <Plus size={15} /> Tambah klip
                  </button>
                </div>
                <div className="video-editor-actions">
                  <button
                    type="button"
                    className="button button-primary"
                    onClick={handleSplit}
                  >
                    <Scissors size={15} /> Potong di sini · {formatClock(playhead)}
                  </button>
                  <button type="button" className="button" onClick={handleDelete}>
                    <Trash2 size={15} /> Hapus bagian
                  </button>
                  <button type="button" className="button" onClick={handleDuplicate}>
                    <Copy size={15} /> Duplikat
                  </button>
                  <button
                    type="button"
                    className="button"
                    onClick={handleUndo}
                    disabled={history.length === 0}
                  >
                    <Undo2 size={15} /> Urungkan
                  </button>
                  <button type="button" className="button" onClick={() => handleMove(-1)}>
                    ← Geser
                  </button>
                  <button type="button" className="button" onClick={() => handleMove(1)}>
                    Geser →
                  </button>
                </div>
                {selected && (
                  <div className="video-editor-segment-controls">
                    <label>
                      Trim mulai (dtk)
                      <input
                        type="number"
                        min={0}
                        max={selected.sourceDuration}
                        step={0.1}
                        value={Number(selected.startSeconds.toFixed(2))}
                        onChange={(event) =>
                          updateSelected({ startSeconds: Number(event.target.value) })
                        }
                      />
                    </label>
                    <label>
                      Trim selesai (dtk)
                      <input
                        type="number"
                        min={0}
                        max={selected.sourceDuration}
                        step={0.1}
                        value={Number(selected.endSeconds.toFixed(2))}
                        onChange={(event) =>
                          updateSelected({ endSeconds: Number(event.target.value) })
                        }
                      />
                    </label>
                    <label>
                      Kecepatan {selected.speed}×
                      <input
                        type="range"
                        min={0.25}
                        max={4}
                        step={0.25}
                        value={selected.speed}
                        onChange={(event) =>
                          updateSelected({ speed: Number(event.target.value) })
                        }
                      />
                    </label>
                    <label>
                      Volume {Math.round(selected.volume * 100)}%
                      <input
                        type="range"
                        min={0}
                        max={2}
                        step={0.05}
                        value={selected.volume}
                        onChange={(event) =>
                          updateSelected({ volume: Number(event.target.value) })
                        }
                      />
                    </label>
                    <label>
                      Transisi ke berikutnya
                      <select
                        value={selected.transitionAfter}
                        disabled={selectedIndex >= segments.length - 1}
                        onChange={(event) =>
                          updateSelected({
                            transitionAfter: event.target.value as EditorTransitionKind,
                          })
                        }
                      >
                        {TRANSITION_OPTIONS.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Durasi transisi (dtk)
                      <input
                        type="number"
                        min={0.1}
                        max={5}
                        step={0.1}
                        value={selected.transitionSeconds}
                        disabled={
                          selectedIndex >= segments.length - 1 ||
                          selected.transitionAfter === 'none'
                        }
                        onChange={(event) =>
                          updateSelected({
                            transitionSeconds: Number(event.target.value),
                          })
                        }
                      />
                    </label>
                  </div>
                )}
              </>
            )}
          </section>

          <section className="panel video-editor-transcript" aria-label="Transkrip">
            <div className="video-editor-section-head">
              <div>
                <small className="video-editor-eyebrow">Langkah 2A · Transkrip</small>
                <h2>Panel Transkrip — dari suara hasil potongan</h2>
              </div>
              <label className="video-editor-switch-label">
                Pakai caption
                <button
                  type="button"
                  role="switch"
                  aria-checked={useCaption}
                  aria-label="Pakai caption"
                  className={`video-editor-switch${useCaption ? ' on' : ''}`}
                  onClick={() => setUseCaption((value) => !value)}
                >
                  <span />
                </button>
              </label>
            </div>
            <div className="video-editor-flow">
              <span>
                <strong>1 · Klik tombol</strong> Transkrip otomatis
              </span>
              <span>
                <strong>2 · Whisper lokal mendengarkan</strong> suara gabungan{' '}
                {segments.length} bagian, di komputermu
              </span>
              <span>
                <strong>3 · Baris teks muncul di bawah</strong> edit sambil dengar, lalu
                pilih model caption
              </span>
            </div>
            <div className="video-editor-transcribe-row">
              <button
                type="button"
                className="button button-primary"
                disabled={segments.length === 0 || busy === 'transcribe' || !useCaption}
                onClick={() => void handleTranscribe()}
              >
                <Captions size={15} />{' '}
                {busy === 'transcribe' ? 'Sedang mentranskrip…' : 'Transkrip otomatis'}
              </button>
              <span className="video-editor-whisper">
                {whisperStatus || 'Whisper lokal · kata sinkron suara'}
              </span>
            </div>
            {busy === 'transcribe' && (
              <div className="video-editor-progress" aria-live="polite">
                <div
                  className={transcribePercent === null ? 'indeterminate' : ''}
                  style={
                    transcribePercent === null
                      ? undefined
                      : { width: `${transcribePercent}%` }
                  }
                />
                <span>
                  {transcribePhase === 'audio'
                    ? `Menyiapkan suara gabungan hasil potongan… ${Math.round(transcribePercent ?? 0)}%`
                    : `Whisper mendengarkan suara hasil potongan… ${transcribeElapsed} detik berjalan (tanpa persen palsu, selesai saat baris muncul)`}
                </span>
              </div>
            )}
            {transcriptStale && (
              <p className="video-editor-alert video-editor-alert-error">
                <TriangleAlert size={15} /> Garis waktu berubah setelah transkrip dibuat.
                Transkrip ulang supaya timing caption cocok lagi.
              </p>
            )}
            {audioSrc && (
              <audio
                ref={audioRef}
                src={audioSrc}
                preload="metadata"
                onTimeUpdate={(event) => {
                  const time = event.currentTarget.currentTime
                  setAudioTime(time)
                  if (repeatUntil !== null && time >= repeatUntil) {
                    event.currentTarget.pause()
                    setRepeatUntil(null)
                  }
                }}
                onPlay={() => setAudioPlaying(true)}
                onPause={() => setAudioPlaying(false)}
              />
            )}
            {transcript.length > 0 && (
              <>
                <div className="video-editor-waveform" aria-hidden="true">
                  {waveformBars.map((height, i) => (
                    <span
                      key={i}
                      className={
                        total > 0 && audioTime / total >= i / waveformBars.length
                          ? 'heard'
                          : ''
                      }
                      style={{ height: `${height}%` }}
                    />
                  ))}
                </div>
                <div className="video-editor-audio-row">
                  <button
                    type="button"
                    className="button button-primary video-editor-play"
                    onClick={() => {
                      const audio = audioRef.current
                      if (!audio) return
                      if (audioPlaying) audio.pause()
                      else {
                        audio.playbackRate = audioSpeed
                        void audio.play()
                      }
                    }}
                    aria-label={audioPlaying ? 'Jeda suara' : 'Putar suara'}
                  >
                    {audioPlaying ? <Pause size={15} /> : <Play size={15} />}
                  </button>
                  <span>
                    {formatClock(audioTime)} / {formatClock(total)} · suara hasil potongan
                  </span>
                  <label>
                    Kecepatan
                    <select
                      value={audioSpeed}
                      onChange={(event) => {
                        const speed = Number(event.target.value)
                        setAudioSpeed(speed)
                        if (audioRef.current) audioRef.current.playbackRate = speed
                      }}
                    >
                      {[0.5, 0.75, 1, 1.25].map((speed) => (
                        <option key={speed} value={speed}>
                          {speed}×
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    className="button"
                    disabled={!activeLine}
                    onClick={() => {
                      if (!activeLine) return
                      setRepeatUntil(activeLine.end)
                      seekAudio(activeLine.start, true)
                    }}
                  >
                    <RotateCcw size={14} /> Ulangi baris ini
                  </button>
                  <span className="video-editor-hint">klik baris = lompat ke detiknya</span>
                </div>
                <div className="video-editor-lines">
                  {transcript.map((line) => {
                    const proposal = proposals[line.id]
                    const isActive = activeLine?.id === line.id
                    return (
                      <div
                        key={line.id}
                        className={`video-editor-line${isActive ? ' active' : ''}`}
                      >
                        <button
                          type="button"
                          className="video-editor-line-main"
                          onClick={() => seekAudio(line.start, true)}
                        >
                          <span className="video-editor-line-time">
                            {formatTimestamp(line.start)}
                          </span>
                          <span>
                            {line.words.length > 0
                              ? line.words.map((word, i) => (
                                  <span
                                    key={i}
                                    className={
                                      isActive && audioTime >= word.start && audioTime < word.end
                                        ? 'video-editor-word-active'
                                        : undefined
                                    }
                                  >
                                    {word.word}{' '}
                                  </span>
                                ))
                              : line.text}
                          </span>
                          {isActive && <small>▶ sedang diputar</small>}
                        </button>
                        {editingId === line.id ? (
                          <span className="video-editor-line-edit">
                            <input
                              value={editText}
                              autoFocus
                              onChange={(event) => setEditText(event.target.value)}
                              aria-label="Edit baris transkrip"
                            />
                            <button
                              type="button"
                              className="button button-primary"
                              onClick={() => {
                                setTranscript((current) =>
                                  current.map((item) =>
                                    item.id === line.id
                                      ? withCorrectedText(item, editText)
                                      : item,
                                  ),
                                )
                                setEditingId(null)
                              }}
                            >
                              Simpan
                            </button>
                            <button
                              type="button"
                              className="button"
                              onClick={() => setEditingId(null)}
                            >
                              Batal
                            </button>
                          </span>
                        ) : (
                          <button
                            type="button"
                            className="video-editor-edit-link"
                            onClick={() => {
                              setEditingId(line.id)
                              setEditText(line.text)
                            }}
                          >
                            edit
                          </button>
                        )}
                        {proposal && (
                          <div className="video-editor-proposal">
                            <span>
                              {diffWords(line.text, proposal).map((part, i) => (
                                <span key={i} className={`video-editor-diff-${part.kind}`}>
                                  {part.text}{' '}
                                </span>
                              ))}
                            </span>
                            <button
                              type="button"
                              className="button button-primary"
                              onClick={() => applyProposal(line.id)}
                            >
                              Terima
                            </button>
                            <button
                              type="button"
                              className="button"
                              onClick={() =>
                                setProposals((current) => {
                                  const next = { ...current }
                                  delete next[line.id]
                                  return next
                                })
                              }
                            >
                              Tolak
                            </button>
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              </>
            )}
            <div className="video-editor-ai-row">
              <button
                type="button"
                className="button"
                disabled={transcript.length === 0 || busy === 'ai'}
                onClick={() => void handleAiCorrect()}
              >
                <Sparkles size={15} />{' '}
                {busy === 'ai' ? 'AI memeriksa…' : 'Perbaiki dengan AI'}
              </button>
              <span>
                aktif setelah transkrip selesai — betulkan kata yang salah dengar, kamu
                yang setujui
              </span>
              {Object.keys(proposals).length > 1 && (
                <button
                  type="button"
                  className="button"
                  onClick={() => Object.keys(proposals).forEach(applyProposal)}
                >
                  Terima semua usulan
                </button>
              )}
            </div>
          </section>

          <section className="panel video-editor-caption" aria-label="Model caption dan render">
            <div className="video-editor-section-head">
              <h2>2B · Model caption</h2>
              <label className="video-editor-check">
                <input
                  type="checkbox"
                  checked={useModel}
                  onChange={(event) => setUseModel(event.target.checked)}
                />{' '}
                Pakai model
              </label>
              <label className="video-editor-check">
                <input
                  type="checkbox"
                  checked={useAnimation}
                  onChange={(event) => setUseAnimation(event.target.checked)}
                />{' '}
                Pakai animasi
              </label>
            </div>
            <div className="video-editor-chips" role="listbox" aria-label="Model caption">
              {presets.map((preset) => {
                const style = captionPresetStyle(preset.id)
                return (
                  <button
                    key={preset.id}
                    type="button"
                    role="option"
                    aria-selected={presetId === preset.id}
                    className={`video-editor-chip${presetId === preset.id ? ' selected' : ''}`}
                    disabled={!useModel || !useCaption}
                    onClick={() => setPresetId(preset.id)}
                    title={preset.name}
                  >
                    <span
                      className="video-editor-chip-sample"
                      style={{
                        color: style.textColor,
                        background: style.boxColor ?? 'transparent',
                        fontFamily: style.fontFamily,
                        textTransform: style.uppercase ? 'uppercase' : 'none',
                      }}
                    >
                      {preset.name.split(' ')[0]}
                    </span>
                    <small>
                      {preset.name}
                      {presetId === preset.id ? ' ✓' : ''}
                    </small>
                  </button>
                )
              })}
            </div>
            <div className="video-editor-chips" role="listbox" aria-label="Animasi teks">
              {animations.map((animation) => (
                <button
                  key={animation.id}
                  type="button"
                  role="option"
                  aria-selected={animationId === animation.id}
                  className={`video-editor-chip video-editor-chip-anim${
                    animationId === animation.id ? ' selected' : ''
                  }`}
                  disabled={!useAnimation || !useCaption}
                  onClick={() => setAnimationId(animation.id)}
                  title={animation.description || animation.name}
                >
                  <span className={`ta-preview-text ta-anim-${animation.id}`}>
                    {animation.name}
                  </span>
                </button>
              ))}
            </div>
            <div className="video-editor-caption-controls">
              <label>
                Animasi kotak
                <select
                  value={boxAnimationId}
                  disabled={!useCaption}
                  onChange={(event) => setBoxAnimationId(event.target.value)}
                >
                  {BOX_ANIMATIONS.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Posisi Y {captionY}%{captionY > 65 ? ' — zona keranjang!' : ' — aman'}
                <input
                  type="range"
                  min={30}
                  max={72}
                  step={1}
                  value={captionY}
                  disabled={!useCaption}
                  onChange={(event) => setCaptionY(Number(event.target.value))}
                />
              </label>
              <label>
                Posisi X {captionX}%
                <input
                  type="range"
                  min={10}
                  max={80}
                  step={1}
                  value={captionX}
                  disabled={!useCaption}
                  onChange={(event) => setCaptionX(Number(event.target.value))}
                />
              </label>
              <label>
                Skala {captionScale}%
                <input
                  type="range"
                  min={50}
                  max={200}
                  step={5}
                  value={captionScale}
                  disabled={!useCaption}
                  onChange={(event) => setCaptionScale(Number(event.target.value))}
                />
              </label>
              <label>
                Perataan
                <select
                  value={captionAlign}
                  disabled={!useCaption}
                  onChange={(event) => setCaptionAlign(event.target.value as CaptionAlign)}
                >
                  <option value="kiri">Kiri</option>
                  <option value="tengah">Tengah</option>
                  <option value="kanan">Kanan</option>
                </select>
              </label>
            </div>
            <div className="video-editor-render-row">
              <label className="video-editor-title">
                Judul hasil produksi
                <input
                  value={title}
                  placeholder="mis. Tisu Pembersih Sepatu"
                  onChange={(event) => setTitle(event.target.value)}
                />
              </label>
              <button
                type="button"
                className="button button-primary"
                disabled={segments.length === 0 || busy === 'render' || !useCaption}
                onClick={() => void handleRender(true)}
              >
                {busy === 'render' ? 'Merender…' : 'Render MP4 + Caption'}
              </button>
              <button
                type="button"
                className="button"
                disabled={segments.length === 0 || busy === 'render'}
                onClick={() => void handleRender(false)}
              >
                Render tanpa caption
              </button>
            </div>
            {busy === 'render' && renderPercent !== null && (
              <div className="video-editor-progress" aria-live="polite">
                <div style={{ width: `${renderPercent}%` }} />
                <span>
                  {renderPhase === 'caption'
                    ? 'Membakar caption ke video…'
                    : 'Merender garis waktu hasil potongan…'}{' '}
                  {Math.round(renderPercent)}%
                </span>
              </div>
            )}
            <p className="video-editor-hint">
              Render sekali → MP4 sudah ada captionnya · masuk <strong>Hasil Produksi</strong>{' '}
              di folder pilihanmu · nama file otomatis judul-potong-video-durasi-tanggal-jam.
            </p>
            {result && (
              <div className="video-editor-result" role="status">
                <strong>{result.fileName}</strong>
                <span>
                  {result.width}×{result.height} · {formatClock(result.durationSeconds)} ·{' '}
                  {result.outputPath}
                </span>
                <span className="video-editor-result-actions">
                  <button
                    type="button"
                    className="button"
                    onClick={() => void openProductionFolder(result.outputDirectory)}
                  >
                    <FolderOpen size={14} /> Buka folder
                  </button>
                  <Link className="button" to="/hasil-produksi">
                    Lihat di Hasil Produksi
                  </Link>
                </span>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}
