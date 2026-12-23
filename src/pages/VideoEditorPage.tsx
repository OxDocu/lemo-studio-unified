import { useEffect, useMemo, useRef, useState } from 'react'
import { convertFileSrc, isTauri } from '@tauri-apps/api/core'
import { getCurrentWebview } from '@tauri-apps/api/webview'
import { Link, useLocation } from 'react-router-dom'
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
  Mic,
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
  Volume2,
  VolumeX,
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
  potongSaveVoiceRecording,
  potongRenderVideo,
} from '../lib/videoEditor'
import {
  clampExtraClip,
  clampTrim,
  DEFAULT_NATIVE_AUDIO,
  nativeAudioGain,
  extraClipEndAt,
  extraClipSeconds,
  formatTimecode,
  multitrackDuration,
  peaksSlice,
  formatClock,
  formatScrubTime,
  playheadTimeFromX,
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
  type NativeAudioSettings,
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
  const location = useLocation()
  const incomingVoiceOverRef = useRef('')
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
    { id: 'jalur-voiceover', kind: 'voiceover', name: 'Voice Over' },
    { id: 'jalur-musik', kind: 'musik', name: 'Musik' },
  ])
  // Jalur Suara bawaan terpisah: bisu / hapus / volume.
  const [nativeAudio, setNativeAudio] = useState<NativeAudioSettings>(DEFAULT_NATIVE_AUDIO)
  const [showVoiceMenu, setShowVoiceMenu] = useState(false)
  const [recording, setRecording] = useState(false)
  const [recordSeconds, setRecordSeconds] = useState(0)
  const [extras, setExtras] = useState<ExtraClip[]>([])
  const [selectedExtraId, setSelectedExtraId] = useState('')
  const [showTrackMenu, setShowTrackMenu] = useState(false)
  const [showMore, setShowMore] = useState(false)
  const [zoom, setZoom] = useState(1)
  const [scrubbing, setScrubbing] = useState(false)
  const [assets, setAssets] = useState<Record<string, PotongClipAssets>>({})
  const [textDraft, setTextDraft] = useState('')
  const timelineScrollRef = useRef<HTMLDivElement | null>(null)
  const timelineInnerRef = useRef<HTMLDivElement | null>(null)

  // Transkrip
  const [useCaption, setUseCaption] = useState(true)
  const [transcript, setTranscript] = useState<TranscriptSegment[]>([])
  const [transcriptSignature, setTranscriptSignature] = useState('')
  const [audioPath, setAudioPath] = useState('')
  const [audioTime, setAudioTime] = useState(0)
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
  const previewAudioRefs = useRef<Record<string, HTMLAudioElement | null>>({})
  const recorderRef = useRef<MediaRecorder | null>(null)
  const recordStreamRef = useRef<MediaStream | null>(null)
  const recordChunksRef = useRef<Blob[]>([])
  const recordStartAtRef = useRef(0)
  const recordTimerRef = useRef<number | null>(null)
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

  const total = multitrackDuration(segments, extras)
  const offsets = useMemo(() => segmentOffsets(segments), [segments])
  const selectedIndex = segments.findIndex((s) => s.id === selectedId)
  const selected = selectedIndex >= 0 ? segments[selectedIndex] : segments[0]
  const atPlayhead = segmentAtTime(segments, playhead)
  const previewSegment = atPlayhead ? segments[atPlayhead.index] : undefined
  const signature = timelineSignature(segments, nativeAudio, extras)
  const transcriptStale = transcript.length > 0 && transcriptSignature !== signature
  const activeLine =
    transcript.find((line) => audioTime >= line.start && audioTime < line.end) ?? null
  const activeLineIndex = activeLine
    ? transcript.findIndex((line) => line.id === activeLine.id)
    : -1
  const prevLine =
    activeLineIndex > 0
      ? transcript[activeLineIndex - 1]
      : activeLineIndex === 0
        ? null
        : ([...transcript].reverse().find((line) => line.end <= audioTime) ?? null)
  const nextLine =
    activeLineIndex >= 0
      ? (transcript[activeLineIndex + 1] ?? null)
      : (transcript.find((line) => line.start > audioTime) ?? null)
  const voiceoverClips = extras.filter((clip) => clip.kind === 'voiceover')
  const musicClips = extras.filter((clip) => clip.kind === 'musik')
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

  // Pratinjau mix: voice over + musik diputar sinkron playhead,
  // suara bawaan lewat elemen video (volume x gain jalur Suara bawaan).
  function syncPreviewAudio(time: number, shouldPlay: boolean) {
    for (const clip of extras) {
      if (clip.kind !== 'voiceover' && clip.kind !== 'musik') continue
      const element = previewAudioRefs.current[clip.id]
      if (!element) continue
      const active = time >= clip.startAtSeconds && time < extraClipEndAt(clip)
      if (active) {
        const sourceTime = clip.startSeconds + (time - clip.startAtSeconds) * clip.speed
        if (Math.abs(element.currentTime - sourceTime) > 0.35) {
          element.currentTime = sourceTime
        }
        element.playbackRate = clip.speed
        element.volume = Math.min(1, clip.volume)
        if (shouldPlay && element.paused) void element.play().catch(() => {})
        if (!shouldPlay && !element.paused) element.pause()
      } else if (!element.paused) {
        element.pause()
      }
    }
  }

  function pausePreviewAudio() {
    for (const element of Object.values(previewAudioRefs.current)) {
      element?.pause()
    }
  }

  function seekGlobal(time: number) {
    const clamped = Math.min(Math.max(0, time), total)
    playheadRef.current = clamped
    setPlayhead(clamped)
    const at = segmentAtTime(segments, clamped)
    const video = videoRef.current
    if (at && video && video.dataset.segmentId === segments[at.index]?.id) {
      // Di akhir garis waktu (atau jalur tambahan lebih panjang dari utama)
      // tahan di frame terakhir bagian itu, jangan lewati akhir sumbernya.
      video.currentTime = Math.min(
        sourceTimeAt(segments[at.index], at.localSeconds),
        segments[at.index].endSeconds,
      )
    }
    syncPreviewAudio(clamped, playingRef.current)
  }

  function togglePlay() {
    const video = videoRef.current
    if (!video || segments.length === 0) return
    if (playing) {
      video.pause()
      pausePreviewAudio()
      setPlaying(false)
      return
    }
    // Putar dari akhir = mulai lagi dari awal, seperti editor standar.
    const from = playhead >= total - 0.05 ? 0 : playhead
    if (from === 0 && playhead !== 0) seekGlobal(0)
    syncPreviewAudio(from, true)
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
    pausePreviewAudio()
    setPlaying(false)
    transportStart()
  }

  function transportEnd() {
    if (segments.length === 0) return
    videoRef.current?.pause()
    pausePreviewAudio()
    setPlaying(false)
    setSelectedId(segments[segments.length - 1].id)
    setSelectedExtraId('')
    seekGlobal(total)
  }

  // Spasi = putar/jeda, panah kiri/kanan = geser 1 frame (Shift = 1 detik)
  // di langkah Potong, kecuali lagi mengetik / menggeser slider.
  useEffect(() => {
    if (step !== 1) return
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return
      if (segmentsRef.current.length === 0) return
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault()
        const direction = event.key === 'ArrowLeft' ? -1 : 1
        seekGlobal(playheadRef.current + direction * (event.shiftKey ? 1 : 1 / 30))
        return
      }
      if (event.code !== 'Space' || event.repeat) return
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
        pausePreviewAudio()
      } else {
        setPlayhead(nextOffset)
        setSelectedId(segmentsRef.current[at.index + 1].id)
      }
      return
    }
    if (playingRef.current) {
      const offset = segmentOffsets(segmentsRef.current)[at.index]
      const now = offset + (video.currentTime - segment.startSeconds) / segment.speed
      setPlayhead(now)
      syncPreviewAudio(now, true)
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
    const names = { video: 'Video tambahan', teks: 'Teks / Caption', musik: 'Musik', voiceover: 'Voice Over' }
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
      title: track.kind === 'video' ? 'Pilih video jalur tambahan' : track.kind === 'voiceover' ? 'Pilih file voice over' : 'Pilih file musik',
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

  const AUDIO_FILTERS = [
    { name: 'Audio', extensions: ['wav', 'mp3', 'm4a', 'aac', 'ogg', 'flac', 'webm'] },
  ]

  /** Masukkan klip voice over / musik ke jalurnya di posisi playhead. */
  async function addAudioClip(
    kind: 'voiceover' | 'musik',
    path: string,
    startAt: number,
  ) {
    const asset = await potongClipAssets(path)
    const duration = asset.durationSeconds
    if (!(duration > 0)) throw new Error('Durasi audio tidak terbaca.')
    const clip = clampExtraClip({
      id: `${kind}-${Date.now().toString(36)}`,
      trackId: kind === 'voiceover' ? 'jalur-voiceover' : 'jalur-musik',
      kind,
      sourcePath: path,
      sourceName: fileName(path),
      sourceDuration: duration,
      startAtSeconds: startAt,
      startSeconds: 0,
      endSeconds: duration,
      speed: 1,
      volume: kind === 'musik' ? 0.18 : 1,
      text: '',
    })
    setAssets((current) => ({ ...current, [path]: asset }))
    setExtras((current) => [...current, clip])
    setSelectedExtraId(clip.id)
    setResult(null)
    return clip
  }

  // Hasil halaman Audio dikirim ke sini sebagai voice over: langsung
  // masuk jalur Voice Over di awal garis waktu, sekali saja.
  useEffect(() => {
    const incoming = (location.state as { voiceOverPath?: string } | null)?.voiceOverPath
    if (!incoming || incomingVoiceOverRef.current === incoming) return
    incomingVoiceOverRef.current = incoming
    addAudioClip('voiceover', incoming, 0)
      .then((clip) => {
        setNotice(
          `Voice over ${clip.sourceName} dari Bersihkan Audio masuk jalur Voice Over. ` +
            'Masukkan videonya, suara bawaan bisa dibisukan/diturunkan dari jalurnya.',
        )
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : String(err))
      })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.state])

  async function pickAudioClip(kind: 'voiceover' | 'musik') {
    setError('')
    setShowVoiceMenu(false)
    const path = await pickFile(AUDIO_FILTERS, {
      title: kind === 'voiceover' ? 'Pilih file voice over' : 'Pilih file musik',
    })
    if (!path) return
    setBusy('probe')
    try {
      const clip = await addAudioClip(kind, path, playhead)
      setNotice(
        kind === 'voiceover'
          ? `Voice over ${clip.sourceName} masuk jalur Voice Over di ${formatClock(playhead)}. Suara bawaan bisa dibisukan/diturunkan dari jalurnya.`
          : `Musik ${clip.sourceName} masuk jalur Musik (volume 18%).`,
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy('')
    }
  }

  /** Rekam voice over langsung dari mic sambil video diputar. */
  async function startRecording() {
    setError('')
    setShowVoiceMenu(false)
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError('Rekam mic tidak tersedia di aplikasi ini. Pakai Pilih file audio saja.')
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const mimeType = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg']
        .find((mime) => MediaRecorder.isTypeSupported(mime))
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined)
      recordChunksRef.current = []
      recordStartAtRef.current = playhead >= total - 0.05 ? 0 : playhead
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) recordChunksRef.current.push(event.data)
      }
      recorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop())
        void finishRecording(recorder.mimeType || mimeType || 'audio/webm')
      }
      recorderRef.current = recorder
      recordStreamRef.current = stream
      recorder.start(250)
      setRecording(true)
      setRecordSeconds(0)
      const started = Date.now()
      recordTimerRef.current = window.setInterval(
        () => setRecordSeconds(Math.floor((Date.now() - started) / 1000)),
        500,
      )
      if (!playing) togglePlay()
      setNotice('Merekam voice over… bicara sekarang, klik Berhenti rekam kalau selesai.')
    } catch (err) {
      setError(
        'Mic tidak bisa dibuka. Izinkan akses mikrofon untuk Lemo Studio, ' +
          `atau pakai Pilih file audio. (${err instanceof Error ? err.message : String(err)})`,
      )
    }
  }

  function stopRecording() {
    if (recordTimerRef.current !== null) {
      window.clearInterval(recordTimerRef.current)
      recordTimerRef.current = null
    }
    videoRef.current?.pause()
    pausePreviewAudio()
    setPlaying(false)
    setRecording(false)
    recorderRef.current?.stop()
    recorderRef.current = null
  }

  async function finishRecording(mimeType: string) {
    const blob = new Blob(recordChunksRef.current, { type: mimeType })
    recordChunksRef.current = []
    if (blob.size === 0) {
      setError('Rekaman kosong. Coba rekam lagi.')
      return
    }
    setBusy('probe')
    try {
      const bytes = new Uint8Array(await blob.arrayBuffer())
      let binary = ''
      for (let i = 0; i < bytes.length; i += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
      }
      const saved = await potongSaveVoiceRecording(btoa(binary), mimeType)
      const clip = await addAudioClip('voiceover', saved.path, recordStartAtRef.current)
      setNotice(
        `Voice over hasil rekaman (${extraClipSeconds(clip).toFixed(1)} detik) masuk jalur ` +
          `Voice Over di ${formatClock(recordStartAtRef.current)}.`,
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy('')
    }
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

  // Seret pegangan playhead / klik+seret ruler: area jalur mulai setelah
  // label jalur 150px + celah 8px. Preview ikut lewat seekGlobal.
  function startPlayheadDrag(event: React.PointerEvent<HTMLElement>) {
    if (event.button !== 0 || segments.length === 0 || total <= 0) return
    const inner = timelineInnerRef.current
    if (!inner) return
    event.preventDefault()
    const wasPlaying = playingRef.current
    if (wasPlaying) {
      videoRef.current?.pause()
      pausePreviewAudio()
      setPlaying(false)
    }
    setScrubbing(true)
    const seekFromX = (clientX: number) => {
      const rect = inner.getBoundingClientRect()
      const time = playheadTimeFromX(clientX, rect.left + 158, rect.width - 158, total)
      seekGlobal(time)
      const at = segmentAtTime(segments, time)
      if (at) {
        setSelectedId(segments[at.index].id)
        setSelectedExtraId('')
      }
    }
    seekFromX(event.clientX)
    const move = (ev: PointerEvent) => {
      // Zoom besar: dekat tepi area gulir, garis waktu ikut bergeser.
      const scroller = timelineScrollRef.current
      if (scroller) {
        const box = scroller.getBoundingClientRect()
        if (ev.clientX < box.left + 48) scroller.scrollLeft -= 14
        else if (ev.clientX > box.right - 48) scroller.scrollLeft += 14
      }
      seekFromX(ev.clientX)
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      setScrubbing(false)
      if (wasPlaying) {
        syncPreviewAudio(playheadRef.current, true)
        void videoRef.current?.play().catch(() => {})
      }
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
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
      const audio = await potongPrepareTranscriptAudio(segments, extras, nativeAudio)
      setAudioPath(audio.audioPath)
      setAudioTime(0)
      setTranscribePhase('whisper')
      setTranscribePercent(null)
      const result = await clipperTranscribe(audio.audioPath)
      setTranscript(result.segments)
      setTranscriptSignature(signature)
      setNotice(
        `Transkrip selesai: ${result.segments.length} baris dari ` +
          `${voiceoverClips.length > 0 ? 'voice over' : 'suara bawaan hasil potongan'} ` +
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
        title: title.trim() || 'Edit Video',
        segments,
        extraClips: extras,
        nativeAudio,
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

  useEffect(() => {
    const video = videoRef.current
    if (video && previewSegment) {
      video.volume = Math.min(1, previewSegment.volume * nativeAudioGain(nativeAudio))
      video.muted = nativeAudioGain(nativeAudio) === 0
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nativeAudio, previewSegment?.id, previewSegment?.volume])

  const previewSrc =
    previewSegment && isTauri() ? convertFileSrc(previewSegment.sourcePath) : ''
  const audioSrc = audioPath && isTauri() ? convertFileSrc(audioPath) : ''
  const captionAsset = segments[0] ? assets[segments[0].sourcePath] : undefined
  const captionPeaks = captionAsset && segments[0]
    ? peaksSlice(captionAsset.peaks, captionAsset.durationSeconds, segments[0].startSeconds, segments[0].endSeconds, 72)
    : []

  const renderAudioLane = (
    kind: 'voiceover' | 'musik',
    clips: typeof extras,
    label: string,
    hint: string,
  ) => (
    <div className="video-editor-lane-row">
      <span className="video-editor-lane-label">
        {label}
        <small>{hint}</small>
      </span>
      <div className={`video-editor-lane video-editor-lane-${kind}`}>
        {clips.map((clip) => {
          const asset = assets[clip.sourcePath]
          const peaks = asset
            ? peaksSlice(asset.peaks, asset.durationSeconds, clip.startSeconds, clip.endSeconds, 72)
            : []
          return (
            <button key={clip.id} type="button"
              aria-selected={selectedExtraId === clip.id}
              className={`video-editor-extra-clip video-editor-audio-clip${selectedExtraId === clip.id ? ' selected' : ''}`}
              style={{
                left: `${total > 0 ? (clip.startAtSeconds / total) * 100 : 0}%`,
                width: `${total > 0 ? (extraClipSeconds(clip) / total) * 100 : 0}%`,
              }}
              onClick={() => {
                setSelectedExtraId(clip.id)
                setShowMore(true)
                seekGlobal(clip.startAtSeconds)
              }}
              title={`${clip.sourceName} · vol ${Math.round(clip.volume * 100)}%`}>
              <span>{clip.sourceName}</span>
              <span className="video-editor-segment-wave" aria-hidden="true">
                {(peaks.length > 0 ? peaks : [0.3, 0.6, 0.4, 0.8, 0.5]).map((peak, i) => (
                  <span key={i} style={{ height: `${Math.max(10, peak * 100)}%` }} />
                ))}
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )

  return (
    <div className={`video-editor video-editor-step-${step}${dragOver ? ' video-editor-drag' : ''}`}>
      <div className="video-editor-head video-editor-head-compact">
        <div className="video-editor-brand"><strong>Lemo Studio</strong><span>Edit Video</span></div>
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
                data-segment-id={previewSegment.id}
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
                  event.currentTarget.volume = Math.min(1, previewSegment.volume * nativeAudioGain(nativeAudio))
                  event.currentTarget.muted = nativeAudioGain(nativeAudio) === 0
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
          {extras
            .filter((clip) => clip.kind === 'voiceover' || clip.kind === 'musik')
            .map((clip) => (
              <audio
                key={clip.id}
                ref={(element) => {
                  previewAudioRefs.current[clip.id] = element
                }}
                src={isTauri() ? convertFileSrc(clip.sourcePath) : undefined}
                preload="auto"
                aria-hidden="true"
              />
            ))}
          <div className="video-editor-transport" aria-label="Transport">
            <span className="video-editor-frame-hint" title="Panah kiri/kanan geser 1 frame, Shift+panah geser 1 detik">
              ← → 1 frame
            </span>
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
                  <div className="video-editor-timeline-inner" ref={timelineInnerRef} style={{ width: `${zoom * 100}%` }}>
                    <div className="video-editor-ruler" role="slider" aria-label="Penggaris waktu"
                      aria-valuemin={0} aria-valuemax={Math.round(total)} aria-valuenow={Math.round(playhead)}
                      tabIndex={0}
                      title="Klik atau seret untuk lompat ke waktu itu"
                      onPointerDown={startPlayheadDrag}>
                      {Array.from({ length: Math.floor(total) + 1 }, (_, sec) => (
                        <span key={sec} className="video-editor-ruler-tick"
                          style={{ left: `${total > 0 ? (sec / total) * 100 : 0}%` }}>
                          {sec % (total > 90 ? 15 : total > 30 ? 5 : 1) === 0 ? formatClock(sec) : ''}
                        </span>
                      ))}
                    </div>
                    <div className="video-editor-lane-row video-editor-lane-row-main">
                      <span className="video-editor-lane-label video-editor-lane-label-audio">
                        <strong>Video</strong>
                      </span>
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
                    <div className="video-editor-lane-row">
                      <span className="video-editor-lane-label video-editor-lane-label-audio video-editor-native-label">
                        <span className="video-editor-native-label-head">
                          <strong>Suara bawaan</strong>
                          <button type="button"
                            className="video-editor-native-delete"
                            aria-label={nativeAudio.removed ? 'Pulihkan suara' : 'Hapus suara'}
                            title={nativeAudio.removed ? 'Pulihkan suara' : 'Hapus suara'}
                            onClick={() => {
                              setNativeAudio((current) => current.removed
                                ? { ...current, removed: false }
                                : { ...current, removed: true, muted: false })
                              setResult(null)
                            }}>
                            {nativeAudio.removed ? <RotateCcw size={13} /> : <Trash2 size={13} />}
                          </button>
                        </span>
                        <span className="video-editor-native-actions">
                          <button type="button"
                            className={nativeAudio.muted ? 'active' : ''}
                            aria-pressed={nativeAudio.muted}
                            onClick={() => {
                              setNativeAudio((current) => ({ ...current, muted: !current.muted, removed: false }))
                              setResult(null)
                            }}>
                            {nativeAudio.muted ? <VolumeX size={12} /> : <Volume2 size={12} />}
                            {nativeAudio.muted ? 'Bunyikan' : 'Bisu'}
                          </button>
                          <span className="video-editor-native-volume-label">Volume</span>
                        </span>
                        <label className="video-editor-native-volume">
                          <input type="range" min={0} max={1} step={0.01} value={nativeAudio.volume}
                            aria-label="Volume suara bawaan"
                            title="Turunkan kalau pakai voice over sendiri"
                            onChange={(event) => {
                              setNativeAudio((current) => ({
                                ...current,
                                volume: Number(event.target.value),
                                removed: false,
                              }))
                              setResult(null)
                            }} />
                          <strong>{Math.round(nativeAudio.volume * 100)}%</strong>
                        </label>
                      </span>
                      <div className={`video-editor-lane video-editor-lane-native${nativeAudioGain(nativeAudio) === 0 ? ' silenced' : ''}`}>
                        {segments.map((segment, index) => {
                          const asset = assets[segment.sourcePath]
                          const peaks = asset
                            ? peaksSlice(asset.peaks, asset.durationSeconds, segment.startSeconds, segment.endSeconds, 72)
                            : []
                          return (
                            <button key={`native-${segment.id}`} type="button"
                              className="video-editor-native-clip"
                              aria-label={`Suara bawaan ${segment.sourceName}`}
                              style={{
                                left: `${total > 0 ? (offsets[index] / total) * 100 : 0}%`,
                                width: `${total > 0 ? (segmentEffectiveSeconds(segment) / total) * 100 : 0}%`,
                              }}
                              onClick={() => seekGlobal(offsets[index])}
                              title="Suara bawaan — atur bisu, hapus, dan volume di kiri jalur">
                              <span className="video-editor-segment-wave" aria-hidden="true">
                                {(peaks.length > 0 ? peaks : [0.3, 0.6, 0.4, 0.8, 0.5, 0.7, 0.35]).map((peak, i) => (
                                  <span key={i} style={{ height: `${Math.max(10, peak * 100)}%` }} />
                                ))}
                              </span>
                            </button>
                          )
                        })}
                        {nativeAudio.removed && (
                          <span className="video-editor-native-removed">Suara bawaan dihapus</span>
                        )}
                      </div>
                    </div>
                    {voiceoverClips.length > 0 &&
                      renderAudioLane('voiceover', voiceoverClips, 'Voice Over', 'Rekam mic / file')}
                    {musicClips.length > 0 &&
                      renderAudioLane('musik', musicClips, 'Musik', 'Volume kecil di bawah suara')}
                    {showMore && tracks.filter((track) => track.kind === 'teks' || track.kind === 'video').map((track) => (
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
                    <div
                      className={`video-editor-playhead${scrubbing ? ' scrubbing' : ''}`}
                      role="slider"
                      aria-label="Playhead, seret untuk geser waktu"
                      aria-valuemin={0}
                      aria-valuemax={Math.round(total)}
                      aria-valuenow={Math.round(playhead)}
                      title="Seret untuk geser waktu"
                      onPointerDown={startPlayheadDrag}
                      style={{ left: `calc(158px + (100% - 158px) * ${total > 0 ? playhead / total : 0} - 14px)` }}
                    >
                      <span className="video-editor-playhead-line" aria-hidden="true" />
                      <span className="video-editor-playhead-handle" aria-hidden="true">•••</span>
                      {scrubbing && (
                        <span
                          className={`video-editor-playhead-tooltip${total > 0 && playhead / total < 0.18 ? ' right' : ''}`}
                          aria-hidden="true"
                        >
                          {formatScrubTime(playhead)}
                        </span>
                      )}
                    </div>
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
                  {recording ? (
                    <button type="button" className="video-editor-tool video-editor-tool-recording"
                      onClick={stopRecording}>
                      <Square size={16} fill="currentColor" />
                      <span>Berhenti rekam {formatClock(recordSeconds)}</span>
                    </button>
                  ) : (
                    <button type="button" className="video-editor-tool video-editor-tool-voice"
                      aria-expanded={showVoiceMenu}
                      onClick={() => setShowVoiceMenu((v) => !v)}>
                      <Mic size={18} /><span>+ Voice Over</span>
                    </button>
                  )}
                  <button type="button" className="video-editor-tool"
                    onClick={() => void pickAudioClip('musik')}>
                    <Music size={18} /><span>+ Musik</span>
                  </button>
                  <div className="video-editor-zoom">
                    <button type="button" aria-label="Zoom keluar" onClick={() => setZoom((z) => Math.max(1, z / 1.5))}><Minus size={14} /></button>
                    <input type="range" min={1} max={8} step={0.1} value={zoom} aria-label="Zoom garis waktu"
                      onChange={(event) => setZoom(Number(event.target.value))} />
                    <button type="button" aria-label="Zoom masuk" onClick={() => setZoom((z) => Math.min(8, z * 1.5))}><Plus size={14} /></button>
                    <span>Zoom</span>
                  </div>
                </div>
                {showVoiceMenu && !recording && (
                  <div className="video-editor-voice-menu" aria-label="Tambah voice over">
                    <button type="button" className="button button-primary"
                      onClick={() => void startRecording()}>
                      <Mic size={15} /> Rekam mic sekarang
                    </button>
                    <button type="button" className="button"
                      onClick={() => void pickAudioClip('voiceover')}>
                      <FolderOpen size={15} /> Pilih file audio
                    </button>
                    <small>
                      Masuk di posisi playhead {formatClock(playhead)} · WAV / MP3 / M4A / AAC.
                      Rekam mic sambil video diputar supaya pas.
                    </small>
                  </div>
                )}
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
                      <button type="button" className="button" onClick={() => addTrack('musik')}><Music size={14} /> Musik</button>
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
                    <label>Volume klip ini {Math.round(selected.volume * 100)}%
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
                    Lanjut ke Teks Otomatis →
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
                <p className="video-editor-eyebrow">LANGKAH 2A · TRANSKRIP</p>
                <h2>Panel Transkrip — dari {voiceoverClips.length > 0 ? 'voice over' : 'suara bawaan'}</h2>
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
              <span><strong>1 · Klik tombol</strong>Transkrip otomatis</span>
              <span><strong>2 · Whisper lokal mendengarkan</strong>{voiceoverClips.length > 0 ? 'voice over di posisinya' : 'suara bawaan hasil potongan'} {voiceoverClips.length || 1} bagian, di komputermu</span>
              <span><strong>3 · Baris teks muncul di bawah</strong>edit sambil dengar, lalu pilih model caption</span>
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
              />
            )}
            {transcript.length > 0 && (
              <>
                <div className="video-editor-waveform" aria-hidden="true">
                  {(captionPeaks.length > 0 ? captionPeaks : Array.from({ length: 72 }, (_, i) => 0.25 + ((i * 37) % 10) / 16)).map((peak, i) => (
                    <span
                      key={i}
                      className={total > 0 && i / 72 <= audioTime / total ? 'heard' : undefined}
                      style={{ height: `${Math.max(12, Math.min(100, peak * 100))}%` }}
                    />
                  ))}
                </div>
                <div className="video-editor-audio-row">
                  <button
                    type="button"
                    className="button"
                    disabled={!prevLine}
                    onClick={() => {
                      if (!prevLine) return
                      setRepeatUntil(null)
                      seekAudio(prevLine.start, true)
                    }}
                  >
                    <SkipBack size={14} /> Sebelumnya
                  </button>
                  <button
                    type="button"
                    className="button button-primary"
                    aria-label="Putar suara hasil potongan"
                    onClick={() => {
                      const audio = audioRef.current
                      if (!audio) return
                      if (audio.paused) { audio.playbackRate = audioSpeed; void audio.play() } else audio.pause()
                    }}
                  >
                    <Play size={15} />
                  </button>
                  <button
                    type="button"
                    className="button"
                    disabled={!nextLine}
                    onClick={() => {
                      if (!nextLine) return
                      setRepeatUntil(null)
                      seekAudio(nextLine.start, true)
                    }}
                  >
                    Berikutnya <SkipForward size={14} />
                  </button>
                  <span>{formatClock(audioTime)} / {formatClock(total)} · suara hasil potongan</span>
                  <label>Kecepatan
                    <select
                      value={audioSpeed}
                      onChange={(event) => {
                        const speed = Number(event.target.value)
                        setAudioSpeed(speed)
                        if (audioRef.current) audioRef.current.playbackRate = speed
                      }}
                    >
                      <option value={0.5}>0,5×</option>
                      <option value={0.75}>0,75×</option>
                      <option value={1}>1×</option>
                      <option value={1.25}>1,25×</option>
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
                </div>
                <p className="video-editor-hint">klik baris = lompat ke detiknya</p>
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
                        {editingId !== line.id && (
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
                        {editingId === line.id && (
                          <div className="video-editor-line-edit">
                            <textarea
                              value={editText}
                              autoFocus
                              rows={3}
                              onChange={(event) => setEditText(event.target.value)}
                              aria-label="Edit baris transkrip"
                            />
                            <div className="video-editor-line-edit-actions">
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
                            </div>
                          </div>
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
                {busy === 'ai' ? 'Memeriksa…' : 'Perbaiki dengan AI'}
              </button>
              <span>aktif setelah transkrip selesai — betulkan kata yang salah dengar, kamu yang setujui</span>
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
          <section className="panel video-editor-caption-model" aria-label="Model caption">
            <div className="video-editor-section-head">
              <h2>2B · Model caption</h2>
              <div className="video-editor-more-checks">
                <label className="video-editor-check">
                  <input type="checkbox" checked={useModel}
                    onChange={(event) => setUseModel(event.target.checked)} /> Pakai model
                </label>
                <label className="video-editor-check">
                  <input type="checkbox" checked={useAnimation}
                    onChange={(event) => setUseAnimation(event.target.checked)} /> Pakai animasi
                </label>
              </div>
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
            <h3 className="video-editor-anim-head">Animasi teks</h3>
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
