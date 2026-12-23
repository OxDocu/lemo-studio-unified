import { useEffect, useMemo, useRef, useState } from 'react'
import { convertFileSrc, isTauri } from '@tauri-apps/api/core'
import { getCurrentWebview } from '@tauri-apps/api/webview'
import { Link } from 'react-router-dom'
import {
  Captions,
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
  Minus,
  Music,
  Type,
  Video,
  ChevronLeft,
  ChevronRight,
  Ellipsis,
  SkipBack,
  SkipForward,
  Square,
  X,
} from 'lucide-react'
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
import { pickFile, pickFiles } from '../lib/filePicker'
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
  potongClipAssets,
  type PotongClipAssets,
  potongPrepareTranscriptAudio,
  potongProbeVideo,
  potongRenderVideo,
} from '../lib/videoEditor'
import {
  clampExtraClip,
  clampTrim,
  extraClipEndAt,
  extraClipSeconds,
  formatTimecode,
  multitrackDuration,
  peaksSlice,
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
  type ExtraClip,
  type ExtraTrack,
  type ExtraTrackKind,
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
  const [step, setStep] = useState<1 | 2 | 3>(1)
  const [tracks, setTracks] = useState<ExtraTrack[]>([
    { id: 'jalur-teks', kind: 'teks', name: 'Teks / Caption' },
    { id: 'jalur-musik', kind: 'musik', name: 'Musik / Suara' },
  ])
  const [extras, setExtras] = useState<ExtraClip[]>([])
  const [selectedExtraId, setSelectedExtraId] = useState('')
  const [showTrackMenu, setShowTrackMenu] = useState(false)
  const [showMore, setShowMore] = useState(false)
  const [zoom, setZoom] = useState(1)
  const [assets, setAssets] = useState<Record<string, PotongClipAssets>>({})
  const [textDraft, setTextDraft] = useState('')
  const timelineScrollRef = useRef<HTMLDivElement | null>(null)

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

  const mainTotal = timelineDuration(segments)
  const total = multitrackDuration(segments, extras)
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
      for (const path of videos) void loadAssets(path)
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
    playheadRef.current = clamped
    setPlayhead(clamped)
    const at = segmentAtTime(segments, clamped)
    const video = videoRef.current
    if (at && video && previewSegment?.id === segments[at.index]?.id) {
      // Di akhir garis waktu (atau jalur tambahan lebih panjang dari utama)
      // tahan di frame terakhir bagian itu, jangan lewati akhir sumbernya.
      video.currentTime = Math.min(
        sourceTimeAt(segments[at.index], at.localSeconds),
        segments[at.index].endSeconds,
      )
    }
  }

  function togglePlay() {
    const video = videoRef.current
    if (!video || segments.length === 0) return
    if (playing) {
      video.pause()
      setPlaying(false)
      return
    }
    // Putar dari akhir = mulai lagi dari awal, seperti editor standar.
    if (playhead >= total - 0.05) seekGlobal(0)
    void video.play()
  }

  function transportStart() {
    if (segments.length === 0) return
    setSelectedId(segments[0].id)
    setSelectedExtraId('')
    seekGlobal(0)
  }

  function transportStop() {
    videoRef.current?.pause()
    setPlaying(false)
    transportStart()
  }

  function transportEnd() {
    if (segments.length === 0) return
    videoRef.current?.pause()
    setPlaying(false)
    setSelectedId(segments[segments.length - 1].id)
    setSelectedExtraId('')
    seekGlobal(total)
  }

  // Spasi = putar/jeda di langkah Potong, kecuali lagi mengetik di kolom.
  useEffect(() => {
    if (step !== 1) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code !== 'Space' || event.repeat) return
      const target = event.target as HTMLElement | null
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return
      if (segmentsRef.current.length === 0) return
      event.preventDefault()
      togglePlay()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
    // togglePlay membaca state terbaru lewat closure; daftar ulang tiap berubah.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, playing, playhead, total, segments])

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


  async function loadAssets(path: string) {
    if (!isTauri() || assets[path]) return
    try {
      const loaded = await potongClipAssets(path)
      setAssets((current) => ({ ...current, [path]: loaded }))
    } catch {
      // Filmstrip/waveform gagal: garis waktu tetap jalan tanpa thumbnail.
    }
  }

  const selectedExtra = extras.find((clip) => clip.id === selectedExtraId)

  function addTrack(kind: ExtraTrackKind) {
    const names = { video: 'Video tambahan', teks: 'Teks / Caption', musik: 'Musik / Suara' }
    const count = tracks.filter((track) => track.kind === kind).length
    const track: ExtraTrack = {
      id: `jalur-${kind}-${Date.now().toString(36)}`,
      kind,
      name: count > 0 ? `${names[kind]} ${count + 1}` : names[kind],
    }
    setTracks((current) => [...current, track])
    setShowTrackMenu(false)
    setNotice(`Jalur ${track.name} ditambah. Isi klipnya dari tombol + di jalur itu.`)
  }

  async function addExtraClip(track: ExtraTrack) {
    setError('')
    if (track.kind === 'teks') {
      const text = textDraft.trim()
      if (!text) {
        setError('Isi teksnya dulu di kolom teks jalur, lalu klik + Teks.')
        return
      }
      const clip = clampExtraClip({
        id: `teks-${Date.now().toString(36)}`, trackId: track.id, kind: 'teks',
        sourcePath: '', sourceName: text, sourceDuration: 0,
        startAtSeconds: playhead, startSeconds: 0, endSeconds: 3,
        speed: 1, volume: 1, text,
      })
      setExtras((current) => [...current, clip])
      setSelectedExtraId(clip.id)
      setTextDraft('')
      setResult(null)
      return
    }
    const filters = track.kind === 'video'
      ? VIDEO_FILTERS
      : [{ name: 'Audio', extensions: ['mp3', 'wav', 'm4a', 'aac', 'ogg', 'flac'] }]
    const path = await pickFile(filters, {
      title: track.kind === 'video' ? 'Pilih video jalur tambahan' : 'Pilih musik / suara',
    })
    if (!path) return
    setBusy('probe')
    try {
      let duration = 0
      if (track.kind === 'video') {
        duration = (await potongProbeVideo(path)).durationSeconds
      } else {
        duration = (await potongClipAssets(path)).durationSeconds
      }
      const clip = clampExtraClip({
        id: `${track.kind}-${Date.now().toString(36)}`, trackId: track.id, kind: track.kind,
        sourcePath: path, sourceName: fileName(path), sourceDuration: duration,
        startAtSeconds: playhead, startSeconds: 0,
        endSeconds: Math.min(duration || 5, Math.max(1, total - playhead || duration || 5)),
        speed: 1, volume: track.kind === 'musik' ? 0.18 : 1, text: '',
      })
      setExtras((current) => [...current, clip])
      setSelectedExtraId(clip.id)
      setResult(null)
      void loadAssets(path)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy('')
    }
  }

  function updateExtra(patch: Partial<ExtraClip>) {
    if (!selectedExtra) return
    setExtras((current) =>
      current.map((clip) =>
        clip.id === selectedExtra.id ? clampExtraClip({ ...clip, ...patch }) : clip,
      ),
    )
    setResult(null)
  }

  function startTrimDrag(
    event: React.PointerEvent,
    segment: EditorSegment,
    edge: 'start' | 'end',
  ) {
    event.preventDefault()
    event.stopPropagation()
    const lane = (event.currentTarget as HTMLElement).closest('.video-editor-lane')
    if (!lane || total <= 0) return
    const rect = lane.getBoundingClientRect()
    const origin = { start: segment.startSeconds, end: segment.endSeconds }
    pushHistory()
    const move = (ev: PointerEvent) => {
      const delta = ((ev.clientX - event.clientX) / rect.width) * total * segment.speed
      setSegments((current) =>
        current.map((item) =>
          item.id === segment.id
            ? clampTrim(item, edge === 'start'
                ? { startSeconds: origin.start + delta }
                : { endSeconds: origin.end + delta })
            : item,
        ),
      )
      setResult(null)
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  function frameStep(direction: -1 | 1) {
    seekGlobal(playhead + direction / 30)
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
        extraClips: extras,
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
    const bars: number[] = []
    for (const segment of segments) {
      const asset = assets[segment.sourcePath]
      if (!asset) continue
      const share = mainTotal > 0 ? Math.max(4, Math.round((segmentEffectiveSeconds(segment) / mainTotal) * 72)) : 12
      bars.push(...peaksSlice(asset.peaks, asset.durationSeconds, segment.startSeconds, segment.endSeconds, share))
    }
    return bars.map((peak) => Math.max(6, Math.round(peak * 100)))
  }, [segments, assets, mainTotal])

  return (
    <div className={`video-editor video-editor-step-${step}${dragOver ? ' video-editor-drag' : ''}`}>
      <div className="video-editor-head video-editor-head-compact">
        <div className="video-editor-brand"><strong>Lemo Studio</strong><span>Potong Video</span></div>
        <div className="video-editor-steps" aria-label="Langkah">
          {([
            [1, 'Potong'],
            [2, 'Caption'],
            [3, 'Render'],
          ] as const).map(([value, label]) => (
            <button key={value} type="button" aria-current={step === value ? 'step' : undefined}
              className={step === value ? 'active' : ''} onClick={() => setStep(value)}>
              <b>{value}</b> {label}
            </button>
          ))}
        </div>
        <div className="video-editor-head-actions">
          {segments[0] && <span className="video-editor-filename">{segments[0].sourceName}</span>}
          <button type="button" className="button" onClick={() => void handlePick()} disabled={busy === 'probe'}>
            <Plus size={15} /> {busy === 'probe' ? 'Membaca…' : 'Masukkan Video'}
          </button>
        </div>
      </div>

      {error && (
        <p className="video-editor-alert video-editor-alert-error" role="alert">
          <TriangleAlert size={16} /> {error}
        </p>
      )}
      {notice && <p className="video-editor-alert">{notice}</p>}

      <div className="video-editor-grid">
        <section className="video-editor-preview" aria-label="Pratinjau">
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
          {extras.filter((clip) => clip.kind === 'teks' && playhead >= clip.startAtSeconds && playhead < extraClipEndAt(clip)).map((clip) => (
            <div key={clip.id} className="video-editor-text-overlay">{clip.text}</div>
          ))}
            {segments.length > 0 && <span className="video-editor-duration-badge">{formatClock(total)}</span>}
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
          <div className="video-editor-transport" aria-label="Transport">
            <div className="video-editor-transport-time" aria-label="Waktu garis waktu">
              <span className="video-editor-time-now">{formatClock(playhead)}</span>
              <span className="video-editor-time-total">/ {formatClock(total)}</span>
            </div>
            <button
              type="button"
              className="video-editor-transport-btn"
              disabled={segments.length === 0}
              onClick={transportStart}
              aria-label="Ke awal"
              title="Ke awal"
            >
              <span className="video-editor-transport-icon"><SkipBack size={16} /></span>
              <span>Ke awal</span>
            </button>
            <button
              type="button"
              className="video-editor-transport-btn video-editor-play"
              disabled={segments.length === 0}
              onClick={togglePlay}
              aria-label={playing ? 'Jeda' : 'Putar'}
              title={playing ? 'Jeda (Spasi)' : 'Putar (Spasi)'}
            >
              <span className="video-editor-transport-icon">
                {playing ? <Pause size={16} /> : <Play size={16} />}
              </span>
              <span>Putar/Jeda</span>
            </button>
            <button
              type="button"
              className="video-editor-transport-btn"
              disabled={segments.length === 0}
              onClick={transportStop}
              aria-label="Berhenti"
              title="Berhenti"
            >
              <span className="video-editor-transport-icon">
                <Square size={14} fill="currentColor" />
              </span>
              <span>Berhenti</span>
            </button>
            <button
              type="button"
              className="video-editor-transport-btn"
              disabled={segments.length === 0}
              onClick={transportEnd}
              aria-label="Ke akhir"
              title="Ke akhir"
            >
              <span className="video-editor-transport-icon"><SkipForward size={16} /></span>
              <span>Ke akhir</span>
            </button>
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
          {step === 1 && (
          <section className="panel video-editor-timeline" aria-label="Garis waktu">
            {segments.length === 0 ? (
              <button type="button" className="video-editor-drop" onClick={() => void handlePick()}>
                <Plus size={18} /> Masukkan Video atau seret file ke sini
                <small>mp4 · mov · mkv · webm · avi — bisa beberapa file sekaligus</small>
              </button>
            ) : (
              <>
                <div className="video-editor-timeline-scroll" ref={timelineScrollRef}>
                  <div className="video-editor-timeline-inner" style={{ width: `${zoom * 100}%` }}>
                    <div className="video-editor-ruler" role="slider" aria-label="Penggaris waktu"
                      aria-valuemin={0} aria-valuemax={Math.round(total)} aria-valuenow={Math.round(playhead)}
                      tabIndex={0}
                      onClick={(event) => {
                        const rect = event.currentTarget.getBoundingClientRect()
                        seekGlobal(((event.clientX - rect.left) / rect.width) * total)
                      }}
                      onKeyDown={(event) => {
                        if (event.key === 'ArrowLeft') frameStep(-1)
                        if (event.key === 'ArrowRight') frameStep(1)
                      }}>
                      {Array.from({ length: Math.floor(total) + 1 }, (_, sec) => (
                        <span key={sec} className="video-editor-ruler-tick"
                          style={{ left: `${total > 0 ? (sec / total) * 100 : 0}%` }}>
                          {sec % (total > 90 ? 15 : total > 30 ? 5 : 1) === 0 ? formatClock(sec) : ''}
                        </span>
                      ))}
                    </div>
                    <div className="video-editor-lane-row video-editor-lane-row-main">
                      <div className="video-editor-lane video-editor-lane-main">
                        {segments.map((segment, index) => {
                          const asset = assets[segment.sourcePath]
                          const frames = asset?.framePaths ?? []
                          const frameIdx = frames.map((_, i) => i).filter((i) => {
                            const t = asset && frames.length > 0
                              ? ((i + 0.5) / frames.length) * asset.durationSeconds : 0
                            return t >= segment.startSeconds && t < segment.endSeconds
                          })
                          const shown = frameIdx.length > 0 ? frameIdx : frames.length > 0 ? [0] : []
                          const peaks = asset
                            ? peaksSlice(asset.peaks, asset.durationSeconds, segment.startSeconds, segment.endSeconds, 48)
                            : []
                          return (
                            <button key={segment.id} type="button"
                              aria-selected={selected?.id === segment.id}
                              className={`video-editor-segment${selected?.id === segment.id ? ' selected' : ''}`}
                              style={{
                                left: `${total > 0 ? (offsets[index] / total) * 100 : 0}%`,
                                width: `${total > 0 ? (segmentEffectiveSeconds(segment) / total) * 100 : 0}%`,
                              }}
                              onClick={() => { setSelectedId(segment.id); setSelectedExtraId(''); seekGlobal(offsets[index]) }}
                              title={`${segment.sourceName} ${formatClock(segment.startSeconds)}–${formatClock(segment.endSeconds)}`}>
                              <span className="video-editor-filmstrip" aria-hidden="true">
                                {shown.length > 0 && isTauri()
                                  ? shown.map((i) => (
                                      <img key={i} src={convertFileSrc(frames[i])} alt="" draggable={false} />
                                    ))
                                  : <span className="video-editor-filmstrip-empty">{segment.sourceName}</span>}
                              </span>
                              <span className="video-editor-segment-wave" aria-hidden="true">
                                {peaks.map((peak, i) => (
                                  <span key={i} style={{ height: `${Math.max(8, peak * 100)}%` }} />
                                ))}
                              </span>
                              {selected?.id === segment.id && <strong className="video-editor-selected-tag">Klip dipilih</strong>}
                              {selected?.id === segment.id && (<>
                                <span className="video-editor-trim-handle left" role="slider" aria-label="Geser awal klip"
                                  onPointerDown={(event) => startTrimDrag(event, segment, 'start')} />
                                <span className="video-editor-trim-handle right" role="slider" aria-label="Geser akhir klip"
                                  onPointerDown={(event) => startTrimDrag(event, segment, 'end')} />
                              </>)}
                            </button>
                          )
                        })}
                      </div>
                    </div>
                    {showMore && tracks.map((track) => (
                      <div className="video-editor-lane-row" key={track.id}>
                        <span className="video-editor-lane-label">
                          {track.kind === 'video' ? <Video size={14} /> : track.kind === 'teks' ? <Type size={14} /> : <Music size={14} />}
                          {track.name}
                        </span>
                        <div className={`video-editor-lane video-editor-lane-${track.kind}`}>
                          {track.kind === 'teks' && transcript.map((line) => (
                            <span key={line.id} className="video-editor-caption-block"
                              style={{
                                left: `${total > 0 ? (line.start / total) * 100 : 0}%`,
                                width: `${total > 0 ? ((line.end - line.start) / total) * 100 : 0}%`,
                              }} title={line.text}>{line.text}</span>
                          ))}
                          {extras.filter((clip) => clip.trackId === track.id).map((clip) => {
                            const asset = assets[clip.sourcePath]
                            const peaks = asset && clip.kind === 'musik'
                              ? peaksSlice(asset.peaks, asset.durationSeconds, clip.startSeconds, clip.endSeconds, 40)
                              : []
                            return (
                              <button key={clip.id} type="button"
                                aria-selected={selectedExtraId === clip.id}
                                className={`video-editor-extra-clip${selectedExtraId === clip.id ? ' selected' : ''}`}
                                style={{
                                  left: `${total > 0 ? (clip.startAtSeconds / total) * 100 : 0}%`,
                                  width: `${total > 0 ? (extraClipSeconds(clip) / total) * 100 : 0}%`,
                                }}
                                onClick={() => { setSelectedExtraId(clip.id); seekGlobal(clip.startAtSeconds) }}
                                title={clip.kind === 'teks' ? clip.text : clip.sourceName}>
                                {clip.kind === 'video' && asset?.framePaths[0] && isTauri() && (
                                  <img src={convertFileSrc(asset.framePaths[0])} alt="" draggable={false} />
                                )}
                                <span>{clip.kind === 'teks' ? clip.text : clip.sourceName}</span>
                                {peaks.length > 0 && (
                                  <span className="video-editor-segment-wave" aria-hidden="true">
                                    {peaks.map((peak, i) => (
                                      <span key={i} style={{ height: `${Math.max(8, peak * 100)}%` }} />
                                    ))}
                                  </span>
                                )}
                                <small>{formatClock(clip.startAtSeconds)} · {extraClipSeconds(clip).toFixed(1)} dtk
                                  {clip.kind === 'musik' && ` · vol ${Math.round(clip.volume * 100)}%`}</small>
                              </button>
                            )
                          })}
                          <button type="button" className="video-editor-lane-add"
                            onClick={() => void addExtraClip(track)}>
                            <Plus size={14} /> {track.kind === 'teks' ? 'Teks di playhead' : track.kind === 'video' ? 'Video' : 'Musik'}
                          </button>
                        </div>
                      </div>
                    ))}
                    <div className="video-editor-playhead" aria-hidden="true"
                      style={{ left: `${total > 0 ? (playhead / total) * 100 : 0}%` }} />
                  </div>
                </div>
                <div className="video-editor-toolbar" aria-label="Alat potong">
                  <button type="button" className="video-editor-tool active" onClick={handleSplit}>
                    <Scissors size={18} /><span>Potong</span>
                  </button>
                  <button type="button" className="video-editor-tool" onClick={handleDelete} disabled={!selected}>
                    <X size={18} /><span>Hapus</span>
                  </button>
                  <button type="button" className="video-editor-tool" onClick={handleDuplicate} disabled={!selected}>
                    <Plus size={18} /><span>Duplikat</span>
                  </button>
                  <button type="button" className="video-editor-tool" onClick={handleUndo} disabled={history.length === 0}>
                    <Undo2 size={18} /><span>Urungkan</span>
                  </button>
                  <button type="button" className={`video-editor-tool${showMore ? ' active' : ''}`}
                    aria-expanded={showMore} onClick={() => setShowMore((v) => !v)}>
                    <Ellipsis size={18} /><span>Lainnya</span>
                  </button>
                  <div className="video-editor-zoom">
                    <button type="button" aria-label="Zoom keluar" onClick={() => setZoom((z) => Math.max(1, z / 1.5))}><Minus size={14} /></button>
                    <input type="range" min={1} max={8} step={0.1} value={zoom} aria-label="Zoom garis waktu"
                      onChange={(event) => setZoom(Number(event.target.value))} />
                    <button type="button" aria-label="Zoom masuk" onClick={() => setZoom((z) => Math.min(8, z * 1.5))}><Plus size={14} /></button>
                    <span>Zoom</span>
                  </div>
                </div>
                {showMore && (
                <div className="video-editor-more" aria-label="Pengaturan lainnya">
                  <div className="video-editor-more-row">
                    <button type="button" className="button" onClick={() => frameStep(-1)}><ChevronLeft size={15} /> frame</button>
                    <span className="video-editor-timecode">{formatTimecode(playhead)}</span>
                    <button type="button" className="button" onClick={() => frameStep(1)}>frame <ChevronRight size={15} /></button>
                    <button type="button" className="button" onClick={() => handleMove(-1)}>← Geser klip</button>
                    <button type="button" className="button" onClick={() => handleMove(1)}>Geser klip →</button>
                    <button type="button" className="button" onClick={() => { setZoom(1); timelineScrollRef.current?.scrollTo({ left: 0 }) }}>Pas layar</button>
                  </div>
                <div className="video-editor-track-add-row">
                  <input value={textDraft} placeholder="Teks jalur tambahan, mis. Promo hari ini"
                    aria-label="Teks jalur tambahan" maxLength={120}
                    onChange={(event) => setTextDraft(event.target.value)} />
                  <button type="button" className="button" onClick={() => setShowTrackMenu((v) => !v)}>
                    <Plus size={15} /> Garis waktu
                  </button>
                  {showTrackMenu && (
                    <span className="video-editor-track-menu">
                      <button type="button" className="button" onClick={() => addTrack('video')}><Video size={14} /> Video</button>
                      <button type="button" className="button" onClick={() => addTrack('teks')}><Type size={14} /> Teks</button>
                      <button type="button" className="button" onClick={() => addTrack('musik')}><Music size={14} /> Musik/Suara</button>
                    </span>
                  )}
                  <button type="button" className="button" onClick={() => void handlePick()}>
                    <Plus size={15} /> Tambah klip utama
                  </button>
                </div>
                {selectedExtra ? (
                  <div className="video-editor-segment-controls" aria-label="Klip jalur tambahan terpilih">
                    <label>Mulai di garis waktu (dtk)
                      <input type="number" min={0} step={0.1} value={Number(selectedExtra.startAtSeconds.toFixed(2))}
                        onChange={(event) => updateExtra({ startAtSeconds: Number(event.target.value) })} />
                    </label>
                    {selectedExtra.kind === 'teks' ? (
                      <>
                        <label>Teks
                          <input value={selectedExtra.text} maxLength={120}
                            onChange={(event) => updateExtra({ text: event.target.value })} />
                        </label>
                        <label>Durasi tampil (dtk)
                          <input type="number" min={0.1} max={60} step={0.1} value={selectedExtra.endSeconds}
                            onChange={(event) => updateExtra({ endSeconds: Number(event.target.value) })} />
                        </label>
                      </>
                    ) : (
                      <>
                        <label>Trim mulai (dtk)
                          <input type="number" min={0} step={0.1} value={Number(selectedExtra.startSeconds.toFixed(2))}
                            onChange={(event) => updateExtra({ startSeconds: Number(event.target.value) })} />
                        </label>
                        <label>Trim selesai (dtk)
                          <input type="number" min={0} step={0.1} value={Number(selectedExtra.endSeconds.toFixed(2))}
                            onChange={(event) => updateExtra({ endSeconds: Number(event.target.value) })} />
                        </label>
                        <label>Volume {Math.round(selectedExtra.volume * 100)}%
                          <input type="range" min={0} max={2} step={0.01} value={selectedExtra.volume}
                            onChange={(event) => updateExtra({ volume: Number(event.target.value) })} />
                        </label>
                      </>
                    )}
                    <button type="button" className="button"
                      onClick={() => { setExtras((c) => c.filter((x) => x.id !== selectedExtra.id)); setSelectedExtraId('') }}>
                      <Trash2 size={15} /> Hapus klip jalur
                    </button>
                  </div>
                ) : selected && (
                  <div className="video-editor-segment-controls">
                    <label>Trim mulai (dtk)
                      <input type="number" min={0} max={selected.sourceDuration} step={0.1}
                        value={Number(selected.startSeconds.toFixed(2))}
                        onChange={(event) => updateSelected({ startSeconds: Number(event.target.value) })} />
                    </label>
                    <label>Trim selesai (dtk)
                      <input type="number" min={0} max={selected.sourceDuration} step={0.1}
                        value={Number(selected.endSeconds.toFixed(2))}
                        onChange={(event) => updateSelected({ endSeconds: Number(event.target.value) })} />
                    </label>
                    <label>Kecepatan {selected.speed}×
                      <input type="range" min={0.25} max={4} step={0.25} value={selected.speed}
                        onChange={(event) => updateSelected({ speed: Number(event.target.value) })} />
                    </label>
                    <label>Volume {Math.round(selected.volume * 100)}%
                      <input type="range" min={0} max={2} step={0.05} value={selected.volume}
                        onChange={(event) => updateSelected({ volume: Number(event.target.value) })} />
                    </label>
                    <label>Transisi ke berikutnya
                      <select value={selected.transitionAfter}
                        disabled={selectedIndex >= segments.length - 1}
                        onChange={(event) => updateSelected({ transitionAfter: event.target.value as EditorTransitionKind })}>
                        {TRANSITION_OPTIONS.map((option) => (
                          <option key={option.value} value={option.value}>{option.label}</option>
                        ))}
                      </select>
                    </label>
                    <label>Durasi transisi (dtk)
                      <input type="number" min={0.1} max={5} step={0.1} value={selected.transitionSeconds}
                        disabled={selectedIndex >= segments.length - 1 || selected.transitionAfter === 'none'}
                        onChange={(event) => updateSelected({ transitionSeconds: Number(event.target.value) })} />
                    </label>
                  </div>
                )}
                </div>
                )}
                <div className="video-editor-step-nav">
                  <span />
                  <button type="button" className="button button-primary" onClick={() => setStep(2)}>
                    Lanjut ke Caption →
                  </button>
                </div>
              </>
            )}
          </section>
          )}

          {step === 2 && (<>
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
            <div className="video-editor-step-nav">
              <button type="button" className="button" onClick={() => setStep(1)}>← Kembali potong</button>
              <button type="button" className="button button-primary" onClick={() => setStep(3)}>
                Lanjut ke Render →
              </button>
            </div>
          </section>
          </>)}
          {step === 3 && (
          <section className="panel video-editor-render" aria-label="Render">
            <div className="video-editor-section-head"><h2>3 · Render</h2><span>{segments.length} bagian utama · {extras.length} klip jalur tambahan · {formatClock(total)}</span></div>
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
            <div className="video-editor-step-nav">
              <button type="button" className="button" onClick={() => setStep(2)}>← Kembali caption</button>
            </div>
          </section>
          )}
        </div>
      </div>
    </div>
  )
}
