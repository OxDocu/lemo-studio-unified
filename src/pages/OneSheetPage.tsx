import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { convertFileSrc, isTauri } from '@tauri-apps/api/core'
import {
  Copy,
  Clapperboard,
  Eye,
  EyeOff,
  FileAudio,
  Film,
  FlipHorizontal2,
  FlipVertical2,
  FolderOpen,
  Hand,
  ImagePlus,
  Lock,
  LockOpen,
  Magnet,
  Maximize2,
  Minus,
  MousePointer2,
  Music,
  Pause,
  Play,
  Plus,
  Redo2,
  RotateCcw,
  Scissors,
  SkipBack,
  SkipForward,
  Square,
  Trash2,
  Undo2,
  WandSparkles,
  X,
  ZoomIn,
} from 'lucide-react'
import { analyzeAudio } from '../lib/audio'
import {
  waveformBarsFromSegments,
  waveformBarsSlice,
  waveformFilledPath,
  waveformMirrorPath,
  waveformRmsPeaks,
  type WaveformStyle,
} from '../lib/waveform'
import {
  clipsDuration,
  clipsToProcessSegments,
  compactLevels,
  deleteClipsRange,
  detectSilences,
} from '../lib/audioEdit'
import {
  listCaptionPresets,
  listTextAnimationPresets,
  type CaptionAlign,
} from '../lib/captions'
import { captionPresetStyle } from '../lib/captionPresetStyles'
import {
  boxPulseScale,
  boxSweepProgress,
  boxTrailOpacity,
  captionAnimTransform,
  presetPopScale,
} from '../lib/captionPreview'
import { clipperTranscribe } from '../lib/clipper'
import { pickFile, pickFolder } from '../lib/filePicker'
import {
  getProductionLibrary,
  openProductionFolder,
  setProductionOutputFolder,
} from '../lib/productionLibrary'
import type { AffiliateRenderResult } from '../lib/cinematicRenderer'
import { oneSheetPrepareTranscriptAudio, oneSheetRender } from '../lib/oneSheet'
import {
  ONE_SHEET_FRAME_SECONDS,
  ONE_SHEET_SHUTTLE_SECONDS,
  resolveOneSheetTimelineKey,
} from '../lib/oneSheetKeyboard'
import {
  activeCaptionSegment,
  applyProjectEdit,
  captionChunkAtTime,
  captionChunks,
  createOneSheetProject,
  deleteNativeClips,
  deleteVoiceOverClips,
  duplicateCaptionClip,
  duplicateMusicClip,
  duplicateNativeClip,
  duplicateVoiceOverClip,
  loadMusic,
  loadVideo,
  loadVoiceOver,
  oneSheetDuration,
  setPlayhead,
  setTranscript,
  splitCaptionAt,
  splitMusicAt,
  splitNativeAt,
  splitVoiceOverAt,
  transcriptPiecesFor,
  trimCaptionClip,
  trimMusicClip,
  trimNativeClip,
  trimVoiceOverClip,
  voiceOverPlan,
  voiceOverTimelineClips,
  voiceOverWorkingSeconds,
  type CaptionStyleState,
  type OneSheetProject,
  type OneSheetSelection,
  type VoiceOverCleanSettings,
} from '../lib/oneSheetProject'
import { withCorrectedText } from '../lib/transcript'
import {
  onPotongProgress,
  potongClipAssets,
  potongProbeVideo,
  type PotongClipAssets,
} from '../lib/videoEditor'
import {
  clampExtraClip,
  DEFAULT_VIDEO_ADJUST,
  formatClock,
  formatScrubTime,
  nativeAudioGain,
  newSegmentId,
  normalizeVideoAdjust,
  segmentAtTime,
  segmentOffsets,
  sourceTimeAt,
  splitSegmentAt,
  type VideoAdjust,
} from '../lib/videoEditorTimeline'
import './oneSheet.css'

/**
 * Waveform dengan pilihan bentuk: Audacity (default — latar gelap
 * tema app, peak biru terang, RMS biru tua di tengah, garis nol,
 * tanpa angka skala dB), isi penuh, garis cermin, batang, RMS+peak.
 * Semua dari puncak asli yang sama, jadi posisinya tidak berubah
 * antar gaya.
 */
const FilledWave = memo(function FilledWave({ peaks, style = 'audacity' }: { peaks: number[]; style?: WaveformStyle }) {
  if (peaks.length === 0) return null
  if (style === 'audacity') {
    return (
      <span className="one-sheet-audacity-wave" aria-hidden="true">
        <svg
          className="one-sheet-filled-wave style-audacity"
          viewBox="0 0 1000 100"
          preserveAspectRatio="none"
        >
          <path className="audacity-peak" d={waveformFilledPath(peaks)} />
          <path className="audacity-rms" d={waveformFilledPath(waveformRmsPeaks(peaks))} />
          <line x1="0" y1="50" x2="1000" y2="50" />
        </svg>
      </span>
    )
  }
  if (style === 'batang') {
    return (
      <span className="one-sheet-wave-bars" aria-hidden="true">
        {peaks.map((peak, i) => (
          <i key={i} style={{ height: `${Math.max(8, Math.min(1, peak) * 100)}%` }} />
        ))}
      </span>
    )
  }
  return (
    <svg
      className={`one-sheet-filled-wave style-${style}`}
      viewBox="0 0 1000 100"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      {style === 'rms' && (
        <>
          <path className="wave-peak" d={waveformFilledPath(peaks)} />
          <path className="wave-rms" d={waveformFilledPath(waveformRmsPeaks(peaks))} />
        </>
      )}
      {style === 'cermin' && <path className="wave-mirror" d={waveformMirrorPath(peaks)} />}
      {style === 'isi' && <path d={waveformFilledPath(peaks)} />}
      <line x1="0" y1="50" x2="1000" y2="50" />
    </svg>
  )
})


const BOX_ANIMATIONS = [
  { id: 'sorotan-berjalan', name: 'Sorotan Berjalan' },
  { id: 'kotak-berdenyut', name: 'Kotak Berdenyut' },
  { id: 'sapuan-masuk', name: 'Sapuan Masuk' },
  { id: 'kotak-memanjang', name: 'Kotak Memanjang' },
  { id: 'kotak-diam', name: 'Kotak Diam' },
]

type CaptionChunkLike = {
  start: number
  end: number
  words: { word: string; start: number; end: number }[]
}

/**
 * Transform overlay caption pada detik tertentu, meniru tag ASS
 * render: animasi teks (pop dari 40%, geser, memantul, dst.) dan
 * pop bawaan preset kata-per-kata. Dihitung dari playhead supaya
 * pratinjau yang dijeda di tengah intro sama dengan frame render.
 */
function captionOverlayMotion(
  style: OneSheetProject['captionStyle'],
  visual: ReturnType<typeof captionPresetStyle>,
  chunk: CaptionChunkLike,
  timeSeconds: number,
): { transform: string; opacity: number; underline: number } {
  const alignX = style.align === 'kiri' ? '0%' : style.align === 'kanan' ? '-100%' : '-50%'
  const durationMs = Math.max(1, (chunk.end - chunk.start) * 1000)
  const elapsedMs = Math.max(0, (timeSeconds - chunk.start) * 1000)
  let motion = captionAnimTransform(
    style.useAnimation ? style.animationId : null, elapsedMs, durationMs,
  )
  if (style.useAnimation && style.animationId === 'kinetik') {
    const active = chunk.words.find(
      (word) => timeSeconds >= word.start && timeSeconds < word.end,
    ) ?? chunk.words[chunk.words.length - 1]
    const segEnd = chunk.words[chunk.words.indexOf(active) + 1]?.start ?? chunk.end
    motion = captionAnimTransform(
      'kinetik',
      Math.max(0, (timeSeconds - active.start) * 1000),
      Math.max(1, (segEnd - active.start) * 1000),
    )
  } else if (!style.useAnimation && visual.pop && chunk.words.length === 1) {
    motion = { ...motion, scale: presetPopScale(elapsedMs, durationMs) }
  }
  return {
    transform: `translate(${alignX}, -50%) translate(${motion.translateXCqw}cqw, ${motion.translateYCqw}cqw) rotate(${motion.rotateDeg}deg) scale(${motion.scale})`,
    opacity: motion.opacity,
    underline: motion.underline,
  }
}

/** Bayangan/outline pratinjau dari gaya preset, skala em mengikuti font. */
function captionTextShadow(visual: ReturnType<typeof captionPresetStyle>): string | undefined {
  const parts: string[] = []
  if (visual.outlineWidth > 0 && !visual.boxColor) {
    const w = (visual.outlineWidth * 0.04).toFixed(3)
    const c = visual.outlineColor
    parts.push(
      `${w}em 0 0 ${c}`, `-${w}em 0 0 ${c}`,
      `0 ${w}em 0 ${c}`, `0 -${w}em 0 ${c}`,
      `${w}em ${w}em 0 ${c}`, `-${w}em ${w}em 0 ${c}`,
      `${w}em -${w}em 0 ${c}`, `-${w}em -${w}em 0 ${c}`,
    )
  }
  if (visual.shadowOffset > 0) {
    const o = (visual.shadowOffset * 0.035).toFixed(3)
    parts.push(`${o}em ${o}em 0 ${visual.shadowColor ?? 'rgba(0,0,0,0.55)'}`)
  }
  if (visual.glowColor) {
    parts.push(`0 0 0.35em ${visual.glowColor}`, `0 0 0.7em ${visual.glowColor}`)
  }
  return parts.join(', ') || undefined
}

/**
 * Galeri model caption sebagai gambar contoh. Di-memo supaya tick
 * playhead tidak menggambar ulang 18 kartu + bayangannya 20x/detik;
 * hanya berubah saat daftar model atau pilihan berubah.
 */
const CaptionModelGrid = memo(function CaptionModelGrid({
  presets,
  selectedId,
  onSelect,
}: {
  presets: { id: string; name: string }[]
  selectedId: string
  onSelect: (presetId: string) => void
}) {
  return (
    <div className="one-sheet-caption-models" data-testid="caption-models">
      {presets.map((preset) => {
        const style = captionPresetStyle(preset.id)
        const selected = selectedId === preset.id
        const shadows: string[] = []
        if (style.outlineWidth > 0) {
          const w = style.outlineWidth
          shadows.push(
            `${w}px 0 0 ${style.outlineColor}`,
            `-${w}px 0 0 ${style.outlineColor}`,
            `0 ${w}px 0 ${style.outlineColor}`,
            `0 -${w}px 0 ${style.outlineColor}`,
          )
        }
        if (style.shadowOffset > 0) {
          shadows.push(
            `${style.shadowOffset}px ${style.shadowOffset}px 0 ${style.shadowColor ?? 'rgba(0,0,0,0.55)'}`,
          )
        }
        if (style.glowColor) shadows.push(`0 0 10px ${style.glowColor}`)
        const highlightStyle: React.CSSProperties = {
          color: style.emphasis === 'none' ? undefined : style.highlightColor,
          textDecoration: style.emphasis === 'underline_active'
            ? `underline ${style.highlightColor} 3px` : undefined,
          display: 'inline-block',
          transform: style.emphasis === 'scale_active'
            ? `scale(${style.emphasisScale})` : undefined,
        }
        return (
          <button
            key={preset.id} type="button"
            data-testid={`caption-model-${preset.id}`}
            aria-pressed={selected}
            title={preset.name}
            className={selected
              ? 'one-sheet-caption-model selected'
              : 'one-sheet-caption-model'}
            onClick={() => onSelect(preset.id)}
          >
            <span className="one-sheet-caption-model-preview">
              <span
                className="one-sheet-caption-model-sample"
                style={{
                  fontFamily: style.fontFamily,
                  fontWeight: style.fontWeight,
                  fontSize: `${Math.round(14 * style.sizeScale)}px`,
                  letterSpacing: `${style.letterSpacing}px`,
                  textTransform: style.uppercase ? 'uppercase' : 'none',
                  color: style.textColor,
                  background: style.boxColor ?? 'transparent',
                  textShadow: shadows.join(', ') || undefined,
                }}
              >
                Cukur <span style={highlightStyle}>gampang</span>
              </span>
            </span>
            <span className="one-sheet-caption-model-name">
              {selected ? '✓ ' : ''}{preset.name}
            </span>
          </button>
        )
      })}
    </div>
  )
})

const WAVE_STYLE_KEY = 'lemo-one-sheet-wave-style'
const TIMELINE_SCALE_KEY = 'lemo-one-sheet-timeline-scale'
const OUTPUT_ROOT_KEY = 'lemo-one-sheet-output-root'
/** Tinggi dasar semua lane (tanpa penggaris): 28+50+30+46+30. */
const TIMELINE_LANES_BASE = 184
const TIMELINE_SCALE_MIN = 0.7
const TIMELINE_SCALE_MAX = 2.4
const TIMELINE_SCALE_DEFAULT = 1.3
const clampTimelineScale = (value: number) =>
  Math.min(TIMELINE_SCALE_MAX, Math.max(TIMELINE_SCALE_MIN, value))
const WAVE_STYLES: { id: WaveformStyle; label: string; title: string }[] = [
  { id: 'audacity', label: 'Audacity', title: 'Biru Audacity: peak terang, RMS biru tua di tengah' },
  { id: 'isi', label: 'Isi penuh', title: 'Gelombang isi penuh satu warna' },
  { id: 'cermin', label: 'Garis cermin', title: 'Amplop atas-bawah sebagai garis saja' },
  { id: 'batang', label: 'Batang', title: 'Batang garis seperti sebelumnya' },
  { id: 'rms', label: 'RMS+peak', title: 'Isi terang = puncak, isi gelap di tengah = perkiraan energi (RMS)' },
]

/**
 * Kerja Satu Lembar: video + suara bawaan + voice over (bersihkan di
 * tempat) + musik + caption dalam satu state proyek, satu playhead,
 * edit di memori tanpa render per operasi, render final satu encode.
 * Halaman lama (Edit Video/Bersihkan Audio/Teks Otomatis) tetap ada.
 *
 * Untuk screenshot mock di luar Tauri, script uji bisa menyuntik
 * window.__LEMO_ONE_SHEET_MOCK__ berisi metadata + URL media lokal.
 */
interface OneSheetMock {
  video: { path: string; name: string; duration: number; url: string; frames?: string[]; peaks?: number[] }
  voiceOver: {
    path: string
    name: string
    duration: number
    url: string
    peaks: number[]
    levelsDb: number[]
    frameSeconds: number
  }
  transcript: { id: string; start: number; end: number; text: string }[]
  music?: { path: string; name: string; duration: number; volume?: number; peaks?: number[] }
}

declare global {
  interface Window {
    __LEMO_ONE_SHEET_MOCK__?: OneSheetMock
  }
}

const VIDEO_FILTERS = [
  { name: 'Video', extensions: ['mp4', 'mov', 'mkv', 'webm', 'avi', 'm4v'] },
]
const AUDIO_FILTERS = [
  { name: 'Audio', extensions: ['wav', 'mp3', 'm4a', 'aac', 'ogg', 'flac', 'webm'] },
]
const IMAGE_FILTERS = [
  { name: 'Gambar', extensions: ['jpg', 'jpeg', 'png', 'webp', 'bmp'] },
]

function fileName(path: string): string {
  return path.split(/[\\/]/).pop() || path
}

/**
 * Timeline pola Premiere Pro: header jalur V2/V1/A1/A2/A3 dengan
 * kunci/mata/bisu/solo, alat di kiri, timecode, meter audio,
 * playhead biru, trim + snapping. Pemetaan jalur mengikuti Premiere:
 * caption di V2, video V1, suara bawaan (audio terhubung video) A1,
 * voice over A2, musik A3.
 */
type TrackId = 'caption' | 'video' | 'native' | 'voiceover' | 'music'
interface TrackState {
  locked: boolean
  hidden: boolean
  muted: boolean
  solo: boolean
}
type TimelineTool = 'selection' | 'blade' | 'trim' | 'hand' | 'zoom'

const TRACK_ORDER: { id: TrackId; code: string; name: string; kind: 'video' | 'audio' }[] = [
  { id: 'caption', code: 'V2', name: 'Caption', kind: 'video' },
  { id: 'video', code: 'V1', name: 'Video', kind: 'video' },
  { id: 'native', code: 'A1', name: 'Suara bawaan', kind: 'audio' },
  { id: 'voiceover', code: 'A2', name: 'Voice Over', kind: 'audio' },
  { id: 'music', code: 'A3', name: 'Musik', kind: 'audio' },
]

function emptyTrackState(): Record<TrackId, TrackState> {
  const base = { locked: false, hidden: false, muted: false, solo: false }
  return {
    caption: { ...base }, video: { ...base }, native: { ...base },
    voiceover: { ...base }, music: { ...base },
  }
}

/** Timecode gaya Premiere HH:MM:SS:FF pada 30fps. */
function formatTimecode(seconds: number): string {
  const safe = Math.max(0, seconds)
  const totalFrames = Math.floor(safe * 30)
  const frames = totalFrames % 30
  const totalSeconds = Math.floor(totalFrames / 30)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(Math.floor(totalSeconds / 3600))}:${pad(Math.floor(totalSeconds / 60) % 60)}:${pad(totalSeconds % 60)}:${pad(frames)}`
}

const CLEAN_PRESETS: {
  id: NonNullable<VoiceOverCleanSettings['presetId']>
  name: string
  apply: Partial<VoiceOverCleanSettings>
}[] = [
  {
    id: 'bersih',
    name: 'Bersihkan suara',
    apply: {
      humRemoval: true, noiseReduction: true, breathReduction: true,
      mastering: false, eqPreset: 'affiliate_shorts', compressorPreset: '',
    },
  },
  {
    id: 'keras',
    name: 'Keras standar posting',
    apply: {
      humRemoval: true, noiseReduction: true, breathReduction: false,
      mastering: true, targetLufs: -14,
      eqPreset: 'affiliate_shorts', compressorPreset: 'affiliate',
    },
  },
  {
    id: 'lembut',
    name: 'Lembut',
    apply: {
      humRemoval: true, noiseReduction: false, breathReduction: false,
      mastering: true, targetLufs: -16,
      eqPreset: 'storytelling', compressorPreset: 'storytelling',
    },
  },
]


function AdjustSlider({
  label, value, min, max, step = 1, unit = '', testId, onChange, onStart,
}: {
  label: string
  value: number
  min: number
  max: number
  step?: number
  unit?: string
  testId: string
  onChange: (value: number) => void
  onStart: () => void
}) {
  return (
    <label className="one-sheet-adjust-row">
      <span>{label}</span>
      <input
        type="range" min={min} max={max} step={step} value={value}
        data-testid={testId}
        onPointerDown={onStart}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <span className="one-sheet-adjust-number">
        <input
          type="number" min={min} max={max} step={step} value={Math.round(value * 100) / 100}
          aria-label={`${label} angka`}
          onFocus={onStart}
          onChange={(e) => onChange(Number(e.target.value))}
        />
        {unit && <small>{unit}</small>}
      </span>
    </label>
  )
}

export function OneSheetPage() {
  const [project, setProject] = useState<OneSheetProject>(() => createOneSheetProject())
  const [playing, setPlaying] = useState(false)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [progress, setProgress] = useState<number | null>(null)
  const [outputRoot, setOutputRoot] = useState(() => {
    try { return window.localStorage.getItem(OUTPUT_ROOT_KEY) ?? '' } catch { return '' }
  })
  const [renderResult, setRenderResult] = useState<AffiliateRenderResult | null>(null)
  // Notif render selesai ringkas di baris atas dan hilang sendiri;
  // path hasil tetap bisa dibuka selama notif tampil.
  useEffect(() => {
    if (!renderResult) return
    const timer = window.setTimeout(() => setRenderResult(null), 8000)
    return () => window.clearTimeout(timer)
  }, [renderResult])
  const [materialTab, setMaterialTab] = useState<'bahan' | 'audio' | 'teks' | 'caption' | 'efek'>('bahan')
  const [settingsTab, setSettingsTab] = useState<'video' | 'audio' | 'caption' | 'transkrip'>('caption')
  const [captionPresets, setCaptionPresets] = useState<{ id: string; name: string }[]>([
    { id: 'kata-tebal-putih', name: 'Kata Tebal Putih' },
    { id: 'kata-anton-kuning', name: 'Kata Anton Kuning' },
    { id: 'kata-bangers', name: 'Kata Bangers' },
    { id: 'kata-kotak-merah', name: 'Kata Kotak Merah' },
    { id: 'baris-isi-kuning', name: 'Baris Isi Kuning' },
    { id: 'baris-kotak-hitam', name: 'Baris Kotak Hitam' },
    { id: 'baris-kotak-kuning', name: 'Baris Kotak Kuning' },
    { id: 'baris-neon-mint', name: 'Baris Neon Mint' },
    { id: 'stiker-putih', name: 'Stiker Putih' },
    { id: 'kotak-kaca', name: 'Kotak Kaca' },
    { id: 'stabilo-lime', name: 'Stabilo Lime' },
    { id: 'neon-pink', name: 'Neon Pink' },
    { id: 'bayangan-pop', name: 'Bayangan Pop' },
    { id: 'outline-komik', name: 'Outline Komik' },
    { id: 'tekan-warna-kuning', name: 'Tekan Warna Kuning' },
    { id: 'tekan-besar', name: 'Tekan Besar' },
    { id: 'tekan-garis-bawah', name: 'Tekan Garis Bawah' },
    { id: 'tekan-ungu-kotak-gelap', name: 'Tekan Ungu Kotak Gelap' },
  ])
  const [animations, setAnimations] = useState<{ id: string; name: string }[]>([
    { id: 'pop', name: 'Pop' },
  ])
  const [assets, setAssets] = useState<Record<string, PotongClipAssets>>({})
  const [history, setHistory] = useState<OneSheetProject[]>([])
  const [future, setFuture] = useState<OneSheetProject[]>([])
  const [viewportWidth, setViewportWidth] = useState(900)
  const timelineRef = useRef<HTMLDivElement | null>(null)
  const timelineInnerRef = useRef<HTMLDivElement | null>(null)
  const [scrubbing, setScrubbing] = useState(false)
  const scrubRef = useRef<{ time: number; raf: number; lastSync: number } | null>(null)
  const playheadRef = useRef<HTMLSpanElement | null>(null)
  const captionOverlayRef = useRef<HTMLDivElement | null>(null)
  const playheadTooltipRef = useRef<HTMLSpanElement | null>(null)
  const clockRef = useRef<HTMLSpanElement | null>(null)
  const sequenceTimeRef = useRef<HTMLElement | null>(null)
  const playbackRef = useRef({ time: 0, lastFrame: 0, lastCommit: 0, segmentIndex: -1, captionKey: '' })
  const piecesCacheRef = useRef<{
    voiceOver: OneSheetProject['voiceOver']
    videoSegments: OneSheetProject['videoSegments']
    pieces: ReturnType<typeof transcriptPiecesFor>
  } | null>(null)
  const waveAnchorRef = useRef<number | null>(null)
  const [mockUrls, setMockUrls] = useState<{ video: string; voiceOver: string } | null>(null)
  const [coverPreviewUrl, setCoverPreviewUrl] = useState('')
  const [showCoverPreview, setShowCoverPreview] = useState(false)
  const [coverTextDraft, setCoverTextDraft] = useState('')
  const [transcriptDraft, setTranscriptDraft] = useState<{ id: string; text: string } | null>(null)
  const [coverPanelOpen, setCoverPanelOpen] = useState(false)
  const [tracks, setTracks] = useState<Record<TrackId, TrackState>>(emptyTrackState)
  const [tool, setTool] = useState<TimelineTool>('selection')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [timelineScroll, setTimelineScroll] = useState(0)
  const [snapping, setSnapping] = useState(true)
  const [waveStyle, setWaveStyle] = useState<WaveformStyle>(() => {
    try {
      const saved = window.localStorage.getItem(WAVE_STYLE_KEY)
      // 'isi' adalah default lama, bukan pilihan sadar: naikkan ke
      // Audacity. Pilihan lain yang pernah diganti tetap dihormati.
      return saved && saved !== 'isi'
        && WAVE_STYLES.some((item) => item.id === saved)
        ? (saved as WaveformStyle) : 'audacity'
    } catch { return 'audacity' }
  })
  const chooseWaveStyle = (style: WaveformStyle) => {
    setWaveStyle(style)
    try { window.localStorage.setItem(WAVE_STYLE_KEY, style) } catch { /* abaikan */ }
  }
  // Timeline elastis gaya CapCut: seret pembatas di atas timeline
  // naik/turun, lane membesar/mengecil, preview menyesuaikan.
  // Ukuran tersimpan; selama seret hanya variabel CSS yang digeser
  // (tanpa render ulang halaman), state di-commit saat dilepas.
  const oneSheetRef = useRef<HTMLDivElement | null>(null)
  const [timelineScale, setTimelineScale] = useState<number>(() => {
    try {
      const saved = Number(window.localStorage.getItem(TIMELINE_SCALE_KEY))
      return Number.isFinite(saved) && saved > 0
        ? clampTimelineScale(saved) : TIMELINE_SCALE_DEFAULT
    } catch { return TIMELINE_SCALE_DEFAULT }
  })
  const applyTimelineScale = (scale: number, commit: boolean) => {
    const next = clampTimelineScale(scale)
    const root = oneSheetRef.current
    if (root) {
      root.style.setProperty('--tl-scale', String(next))
      root.style.setProperty('--tl-extra', `${(next - 1) * TIMELINE_LANES_BASE}px`)
    }
    if (commit) {
      setTimelineScale(next)
      try { window.localStorage.setItem(TIMELINE_SCALE_KEY, String(next)) } catch { /* abaikan */ }
    }
    return next
  }
  const startTimelineResize = (event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault()
    const startY = event.clientY
    const startScale = timelineScale
    let current = startScale
    let raf = 0
    const move = (e: PointerEvent) => {
      current = clampTimelineScale(startScale + (startY - e.clientY) / TIMELINE_LANES_BASE)
      if (!raf) {
        raf = window.requestAnimationFrame(() => {
          raf = 0
          applyTimelineScale(current, false)
        })
      }
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      if (raf) window.cancelAnimationFrame(raf)
      applyTimelineScale(current, true)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }
  const tracksRef = useRef(tracks)
  tracksRef.current = tracks
  const toolRef = useRef(tool)
  toolRef.current = tool
  const snappingRef = useRef(snapping)
  snappingRef.current = snapping
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const voiceRef = useRef<HTMLAudioElement | null>(null)
  const musicRef = useRef<HTMLAudioElement | null>(null)
  const nativeClipRef = useRef<HTMLAudioElement | null>(null)
  const projectRef = useRef(project)
  projectRef.current = project
  const playingRef = useRef(false)

  const total = oneSheetDuration(project)
  const vo = project.voiceOver
  const voPlan = useMemo(() => (vo ? voiceOverPlan(vo) : null), [vo])
  const activeLine = activeCaptionSegment(project)
  // Caption pendek sesuai pilihan kata: satu sumber kebenaran untuk
  // preview, blok timeline, dan render ASS di backend.
  const captionChunkList = useMemo(
    () => captionChunks(project.transcript, project.captionStyle.wordsPerCaption),
    [project.transcript, project.captionStyle.wordsPerCaption],
  )
  const activeChunk = captionChunkAtTime(captionChunkList, project.playheadSeconds)
  const captionChunkListRef = useRef(captionChunkList)
  captionChunkListRef.current = captionChunkList
  const captionTimelineBlocks = useMemo(() => {
    const lineFor = (seconds: number) => project.transcript.find(
      (line) => seconds >= line.start && seconds < line.end,
    ) ?? project.transcript.find((line) => seconds < line.end) ?? null
    const blocks = captionChunkList.map((chunk) => ({
      chunk,
      lineId: lineFor(chunk.start)?.id ?? chunk.id,
      isFirst: false,
      isLast: false,
    }))
    blocks.forEach((block, index) => {
      block.isFirst = index === 0 || blocks[index - 1].lineId !== block.lineId
      block.isLast = index === blocks.length - 1
        || blocks[index + 1].lineId !== block.lineId
    })
    return blocks
  }, [captionChunkList, project.transcript])
  const captionVisual = captionPresetStyle(
    project.captionStyle.useModel ? project.captionStyle.presetId : 'polos',
  )
  const zoom = Math.min(40, Math.max(1, project.zoom))
  const viewDuration = total > 0 ? total / zoom : 0

  // Folder tujuan render = folder Hasil Produksi aktif. Pilihan di
  // sini disimpan backend (production-settings.json) + localStorage,
  // jadi render berikutnya dan halaman Hasil Produksi sama tujuannya.
  useEffect(() => {
    if (!isTauri()) return
    let alive = true
    getProductionLibrary()
      .then((library) => {
        if (!alive || !library.outputRoot) return
        setOutputRoot(library.outputRoot)
        try { window.localStorage.setItem(OUTPUT_ROOT_KEY, library.outputRoot) } catch { /* abaikan */ }
      })
      .catch(() => { /* pilihan tersimpan lokal tetap tampil */ })
    return () => { alive = false }
  }, [])

  async function chooseOutputRoot() {
    const folder = await pickFolder({
      title: 'Pilih folder tujuan hasil render',
      defaultPath: outputRoot || undefined,
    })
    if (!folder) return
    setError('')
    try {
      const library = await setProductionOutputFolder(folder, false)
      setOutputRoot(library.outputRoot)
      try { window.localStorage.setItem(OUTPUT_ROOT_KEY, library.outputRoot) } catch { /* abaikan */ }
      setRenderResult(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  // Mock screenshot: muat metadata media asli tanpa Tauri.
  useEffect(() => {
    const mock = window.__LEMO_ONE_SHEET_MOCK__
    if (!mock) return
    let next = createOneSheetProject()
    next = loadVoiceOver(next, {
      sourcePath: mock.voiceOver.path,
      sourceName: mock.voiceOver.name,
      sourceDuration: mock.voiceOver.duration,
      peaks: mock.voiceOver.peaks,
      levelsDb: mock.voiceOver.levelsDb,
      frameSeconds: mock.voiceOver.frameSeconds,
    })
    next = loadVideo(next, mock.video.path, mock.video.name, mock.video.duration)
    if (mock.music) {
      next = loadMusic(next, clampExtraClip({
        id: 'musik-mock', trackId: 'jalur-musik', kind: 'musik',
        sourcePath: mock.music.path, sourceName: mock.music.name,
        sourceDuration: mock.music.duration, startAtSeconds: 0,
        startSeconds: 0, endSeconds: mock.music.duration, speed: 1,
        volume: mock.music.volume ?? 0.18, text: '',
      }))
    }
    next = setTranscript(
      next,
      mock.transcript.map((line) => ({
        ...line,
        words: line.text.split(/\s+/).filter(Boolean).map((word, i, all) => ({
          word,
          start: line.start + ((line.end - line.start) * i) / all.length,
          end: line.start + ((line.end - line.start) * (i + 1)) / all.length,
        })),
      })),
    )
    setMockUrls({ video: mock.video.url, voiceOver: mock.voiceOver.url })
    if (mock.video.frames || mock.video.peaks || mock.music?.peaks) {
      const mockAssets: Record<string, PotongClipAssets> = {
        [mock.video.path]: {
          durationSeconds: mock.video.duration,
          hasAudio: true,
          framePaths: mock.video.frames ?? [],
          peaks: mock.video.peaks ?? [],
        },
      }
      if (mock.music?.peaks) {
        mockAssets[mock.music.path] = {
          durationSeconds: mock.music.duration,
          hasAudio: true,
          framePaths: [],
          peaks: mock.music.peaks,
        }
      }
      setAssets(mockAssets)
    }
    setProject(next)
  }, [])

  useEffect(() => {
    if (!isTauri()) return
    listCaptionPresets()
      .then((list) => list.length && setCaptionPresets(list))
      .catch(() => {})
    listTextAnimationPresets()
      .then((list) => list.length && setAnimations(list))
      .catch(() => {})
    let unlisten: (() => void) | undefined
    let disposed = false
    onPotongProgress((item) => setProgress(item.percent)).then((fn) => {
      // Halaman bisa sudah ditutup sebelum listener terdaftar;
      // tanpa ini listener-nya bocor seumur aplikasi.
      if (disposed) fn()
      else unlisten = fn
    }).catch(() => {})
    return () => { disposed = true; unlisten?.() }
  }, [])

  const previewSegment = useMemo(() => {
    const at = segmentAtTime(project.videoSegments, project.playheadSeconds)
    return at ? project.videoSegments[at.index] : null
  }, [project.videoSegments, project.playheadSeconds])

  const videoSrc = mockUrls?.video
    ?? (previewSegment && isTauri() ? convertFileSrc(previewSegment.sourcePath) : '')
  const voiceSrc = mockUrls?.voiceOver
    ?? (vo && isTauri() ? convertFileSrc(vo.sourcePath) : '')
  const musicSrc = project.musicClips[0] && isTauri()
    ? convertFileSrc(project.musicClips[0].sourcePath)
    : ''

  /** Jalur audio terdengar: bisu mati; bila ada solo, hanya solo yang bunyi. */
  function trackAudible(id: TrackId): boolean {
    const state = tracksRef.current
    if (state[id].muted) return false
    const anySolo = (['native', 'voiceover', 'music'] as TrackId[])
      .some((track) => state[track].solo)
    return !anySolo || state[id].solo
  }

  function toggleTrack(id: TrackId, key: keyof TrackState) {
    setTracks((current) => ({
      ...current,
      [id]: { ...current[id], [key]: !current[id][key] },
    }))
  }

  // Bisu/solo/mata langsung terasa di preview tanpa menunggu seek.
  useEffect(() => {
    syncMedia(projectRef.current.playheadSeconds, playingRef.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tracks])

  function setMediaPlaying(element: HTMLMediaElement, shouldPlay: boolean) {
    if (shouldPlay) {
      if (element.paused) void element.play().catch(() => {})
    } else if (!element.paused) {
      element.pause()
    }
  }

  function setMediaRateVolume(element: HTMLMediaElement, rate: number, volume: number) {
    if (Math.abs(element.playbackRate - rate) > 0.001) element.playbackRate = rate
    const safeVolume = Math.min(1, Math.max(0, volume))
    if (Math.abs(element.volume - safeVolume) > 0.001) element.volume = safeVolume
  }

  /** Samakan preview video + VO + musik ke satu playhead yang sama. */
  function syncMedia(time: number, shouldPlay: boolean) {
    const current = projectRef.current
    const video = videoRef.current
    const at = segmentAtTime(current.videoSegments, time)
    if (video && at) {
      const segment = current.videoSegments[at.index]
      const sourceTime = sourceTimeAt(segment, at.localSeconds)
      if (Math.abs(video.currentTime - sourceTime) > 0.35) {
        video.currentTime = sourceTime
      }
      setMediaRateVolume(
        video,
        segment.speed,
        nativeAudioGain(current.nativeAudio) * segment.volume
          * (trackAudible('native') ? 1 : 0),
      )
      setMediaPlaying(video, shouldPlay)
    } else if (video) {
      video.pause()
    }
    const voice = voiceRef.current
    if (voice && current.voiceOver) {
      // Potongan waktu hanya berubah saat VO/segmen berubah; tanpa
      // cache ini tiap tick memindai ulang rencana buang hening.
      const cached = piecesCacheRef.current
      const pieces = cached
        && cached.voiceOver === current.voiceOver
        && cached.videoSegments === current.videoSegments
        ? cached.pieces
        : transcriptPiecesFor(current)
      if (!cached || cached.pieces !== pieces) {
        piecesCacheRef.current = {
          voiceOver: current.voiceOver,
          videoSegments: current.videoSegments,
          pieces,
        }
      }
      const piece = pieces.find((item) => {
        const end = item.timelineStart
          + (item.sourceEnd - item.sourceStart) / (item.speed || 1)
        return time >= item.timelineStart && time < end
      })
      if (piece) {
        const sourceTime = piece.sourceStart
          + (time - piece.timelineStart) * (piece.speed || 1)
        if (Math.abs(voice.currentTime - sourceTime) > 0.35) {
          voice.currentTime = sourceTime
        }
        setMediaRateVolume(
          voice,
          piece.speed || 1,
          current.voiceOver.placement.volume
            * (trackAudible('voiceover') ? 1 : 0),
        )
        setMediaPlaying(voice, shouldPlay)
      } else {
        voice.pause()
      }
    }
    // Musik + duplikat suara bawaan lepas: putar klip yang kena
    // playhead (hasil potong/duplikat tetap bunyi, bukan cuma klip
    // pertama), ganti sumber elemen bila klipnya beda file.
    const syncExtra = (
      element: HTMLAudioElement | null,
      clips: typeof current.musicClips,
      audible: boolean,
    ) => {
      if (!element) return
      const clip = clips.find((item) => {
        const local = time - item.startAtSeconds
        return local >= 0
          && local < (item.endSeconds - item.startSeconds) / item.speed
      })
      if (!clip) {
        element.pause()
        return
      }
      if (isTauri() && element.dataset.sourcePath !== clip.sourcePath) {
        element.dataset.sourcePath = clip.sourcePath
        element.src = convertFileSrc(clip.sourcePath)
      }
      const sourceTime = clip.startSeconds
        + (time - clip.startAtSeconds) * clip.speed
      if (Math.abs(element.currentTime - sourceTime) > 0.35) {
        element.currentTime = sourceTime
      }
      setMediaRateVolume(element, clip.speed, clip.volume * (audible ? 1 : 0))
      setMediaPlaying(element, shouldPlay)
    }
    syncExtra(musicRef.current, current.musicClips, trackAudible('music'))
    syncExtra(
      nativeClipRef.current,
      current.nativeClips ?? [],
      trackAudible('native'),
    )
  }

  /** Geser garis playhead + jam langsung di DOM, tanpa render halaman. */
  function paintPlayhead(time: number) {
    const duration = oneSheetDuration(projectRef.current)
    if (playheadRef.current && duration > 0) {
      playheadRef.current.style.left = `${(time / duration) * 100}%`
    }
    if (playheadTooltipRef.current) {
      playheadTooltipRef.current.textContent = formatTimecode(time)
    }
    if (clockRef.current) {
      clockRef.current.textContent =
        `${formatScrubTime(time)} / ${formatClock(duration)}`
    }
    if (sequenceTimeRef.current) {
      sequenceTimeRef.current.textContent = formatTimecode(time)
    }
  }

  function seek(time: number) {
    const next = setPlayhead(projectRef.current, time)
    playbackRef.current.time = next.playheadSeconds
    setProject(next)
    paintPlayhead(next.playheadSeconds)
    syncMedia(next.playheadSeconds, playingRef.current)
  }

  function stopPlayback(atTime?: number) {
    const wasPlaying = playingRef.current
    playingRef.current = false
    setPlaying(false)
    if (atTime !== undefined) seek(atTime)
    else if (wasPlaying) seek(playbackRef.current.time)
    else syncMedia(projectRef.current.playheadSeconds, false)
  }

  function togglePlay() {
    if (playingRef.current) {
      stopPlayback()
      return
    }
    if (total <= 0) return
    const startTime = projectRef.current.playheadSeconds >= total - 0.05
      ? 0
      : projectRef.current.playheadSeconds
    if (startTime === 0) seek(0)
    playingRef.current = true
    setPlaying(true)
    syncMedia(startTime, true)
    playbackRef.current = {
      time: startTime,
      lastFrame: performance.now(),
      lastCommit: 0,
      segmentIndex: segmentAtTime(projectRef.current.videoSegments, startTime)?.index ?? -1,
      captionKey: '',
    }
    const tick = (now: number) => {
      if (!playingRef.current) return
      const playback = playbackRef.current
      const dt = Math.max(0, (now - playback.lastFrame) / 1000)
      playback.lastFrame = now
      const duration = oneSheetDuration(projectRef.current)
      const nextTime = Math.min(duration, playback.time + dt)
      playback.time = nextTime
      // Garis + jam bergerak tiap frame lewat DOM. State React hanya
      // di-commit saat kata/chunk caption atau klip video berganti,
      // plus denyut lambat 250ms untuk meter. Commit 20x/detik dulu
      // menggambar ulang halaman besar dan memanggil syncMedia terus;
      // sync lama bahkan mem-pause media yang sedang jalan, sehingga
      // suara terdengar putus-putus.
      paintPlayhead(nextTime)
      // Animasi caption digeser langsung lewat DOM tiap frame,
      // tanpa commit state React: pratinjau bergerak sehalus render
      // tetapi halaman besar tidak digambar ulang 60x/detik.
      const overlay = captionOverlayRef.current
      if (overlay) {
        const liveChunk = captionChunkAtTime(captionChunkListRef.current, nextTime)
        if (liveChunk) {
          const liveStyle = projectRef.current.captionStyle
          const liveVisual = captionPresetStyle(
            liveStyle.useModel ? liveStyle.presetId : 'polos',
          )
          const motion = captionOverlayMotion(liveStyle, liveVisual, liveChunk, nextTime)
          overlay.style.transform = motion.transform
          overlay.style.opacity = String(motion.opacity)
        }
      }
      if (nextTime >= duration) {
        stopPlayback(duration)
        return
      }
      const segmentIndex = segmentAtTime(
        projectRef.current.videoSegments, nextTime,
      )?.index ?? -1
      const chunk = captionChunkAtTime(captionChunkListRef.current, nextTime)
      const wordIndex = chunk
        ? chunk.words.findIndex((word) => nextTime >= word.start && nextTime < word.end)
        : -1
      const captionKey = chunk ? `${chunk.id}:${wordIndex}` : ''
      if (now - playback.lastCommit >= 250
        || segmentIndex !== playback.segmentIndex
        || captionKey !== playback.captionKey) {
        playback.lastCommit = now
        playback.segmentIndex = segmentIndex
        playback.captionKey = captionKey
        setProject((current) => setPlayhead(current, nextTime))
        syncMedia(nextTime, true)
      }
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  }

  useEffect(() => () => {
    playingRef.current = false
  }, [])

  function edit(patch: Partial<OneSheetProject>) {
    setProject((current) => applyProjectEdit(current, patch))
  }

  const updateCaptionStyle = useCallback((patch: Partial<CaptionStyleState>) => {
    setProject((current) => applyProjectEdit(current, {
      captionStyle: { ...current.captionStyle, ...patch },
    }))
  }, [])
  const selectCaptionPreset = useCallback((presetId: string) => {
    updateCaptionStyle({ presetId })
  }, [updateCaptionStyle])

  type SelectionKind = NonNullable<OneSheetSelection['kind']>
  const selectionKey = (kind: SelectionKind, id: string) => `${kind}:${id}`
  const primarySelectionKey = project.selection.kind && project.selection.id
    ? selectionKey(project.selection.kind, project.selection.id)
    : null
  const effectiveSelectedKeys = selectedKeys.length > 0
    ? selectedKeys
    : primarySelectionKey ? [primarySelectionKey] : []
  const isClipSelected = (kind: SelectionKind, id: string) =>
    effectiveSelectedKeys.includes(selectionKey(kind, id))

  /** Klik klip gaya Premiere: biasa = satu, Shift = tambah/lepas. */
  function selectClip(
    kind: SelectionKind, id: string, shiftKey: boolean, time?: number,
  ) {
    const key = selectionKey(kind, id)
    const current = selectedKeys.length > 0
      ? selectedKeys
      : primarySelectionKey ? [primarySelectionKey] : []
    let next: string[]
    let primary: OneSheetSelection
    if (shiftKey && current.includes(key)) {
      next = current.filter((k) => k !== key)
      const last = next[next.length - 1]
      primary = last
        ? { kind: last.slice(0, last.indexOf(':')) as SelectionKind, id: last.slice(last.indexOf(':') + 1), range: null }
        : { kind: null, id: null, range: null }
    } else if (shiftKey) {
      next = [...current, key]
      primary = { kind, id, range: null }
    } else {
      next = [key]
      primary = { kind, id, range: null }
    }
    setSelectedKeys(next)
    setProject((cur) => applyProjectEdit(
      time === undefined ? cur : setPlayhead(cur, time),
      { selection: primary },
    ))
    if (time !== undefined) syncMedia(time, playingRef.current)
  }

  function clearSelection(time?: number) {
    setSelectedKeys([])
    setProject((cur) => applyProjectEdit(
      time === undefined ? cur : setPlayhead(cur, time),
      { selection: { kind: null, id: null, range: null } },
    ))
    if (time !== undefined) syncMedia(time, playingRef.current)
  }

  function editVoiceOver(patch: Partial<NonNullable<OneSheetProject['voiceOver']>>) {
    if (!vo) return
    edit({ voiceOver: { ...vo, ...patch } })
  }

  async function pickVideo() {
    setError('')
    const path = await pickFile(VIDEO_FILTERS, { title: 'Pilih video bahan' })
    if (!path) return
    setBusy('video')
    try {
      const probe = await potongProbeVideo(path)
      setProject((current) => loadVideo(current, path, fileName(path), probe.durationSeconds))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy('')
    }
  }

  async function pickVoiceOver() {
    setError('')
    const path = await pickFile(AUDIO_FILTERS, { title: 'Pilih file voice over' })
    if (!path) return
    setBusy('voiceover')
    try {
      const analysis = await analyzeAudio(path)
      setProject((current) =>
        loadVoiceOver(current, {
          sourcePath: path,
          sourceName: fileName(path),
          sourceDuration: analysis.durationSeconds,
          peaks: analysis.peaks,
          levelsDb: analysis.levelsDb,
          frameSeconds: analysis.frameSeconds,
        }),
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy('')
    }
  }

  async function pickMusic() {
    setError('')
    const path = await pickFile(AUDIO_FILTERS, { title: 'Pilih file musik' })
    if (!path) return
    setBusy('musik')
    try {
      const asset = await potongClipAssets(path)
      const clip = clampExtraClip({
        id: `musik-${Date.now().toString(36)}`,
        trackId: 'jalur-musik',
        kind: 'musik',
        sourcePath: path,
        sourceName: fileName(path),
        sourceDuration: asset.durationSeconds,
        startAtSeconds: 0,
        startSeconds: 0,
        endSeconds: asset.durationSeconds,
        speed: 1,
        volume: 0.18,
        text: '',
      })
      setProject((current) => loadMusic(current, clip))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy('')
    }
  }

  async function captureCoverFrame() {
    const at = segmentAtTime(project.videoSegments, project.playheadSeconds)
    if (!at) {
      setError('Geser playhead ke frame yang mau jadi cover dulu.')
      return
    }
    const segment = project.videoSegments[at.index]
    const frameSeconds = sourceTimeAt(segment, at.localSeconds)
    const video = videoRef.current
    if (video && Math.abs(video.currentTime - frameSeconds) > 0.35) {
      await new Promise<void>((resolve) => {
        const done = () => resolve()
        video.addEventListener('seeked', done, { once: true })
        window.setTimeout(done, 1200)
        video.currentTime = frameSeconds
      })
    }
    if (video && video.videoWidth > 0) {
      try {
        // Pratinjau cover cukup 540px lebar: canvas resolusi penuh
        // 1440x2560 + dataURL-nya menahan belasan MB di state.
        const scale = Math.min(1, 540 / video.videoWidth)
        const canvas = document.createElement('canvas')
        canvas.width = Math.round(video.videoWidth * scale)
        canvas.height = Math.round(video.videoHeight * scale)
        canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height)
        setCoverPreviewUrl(canvas.toDataURL('image/jpeg', 0.85))
      } catch {
        setCoverPreviewUrl('')
      }
    }
    pushHistory()
    edit({
      cover: {
        source: 'frame',
        sourcePath: segment.sourcePath,
        sourceName: segment.sourceName,
        frameSeconds,
        text: project.cover?.text ?? coverTextDraft,
      },
    })
    setShowCoverPreview(true)
    setError('')
  }

  async function pickCoverImage() {
    const path = await pickFile(IMAGE_FILTERS, { title: 'Pilih gambar cover' })
    if (!path) return
    pushHistory()
    setCoverPreviewUrl('')
    edit({
      cover: {
        source: 'image',
        sourcePath: path,
        sourceName: fileName(path),
        frameSeconds: 0,
        text: project.cover?.text ?? coverTextDraft,
      },
    })
    setShowCoverPreview(true)
    setError('')
  }

  function openCover() {
    setCoverPanelOpen(true)
    setShowCoverPreview(true)
    seek(0)
  }

  async function handleTranscribe() {
    if (project.videoSegments.length === 0 && !vo) {
      setError('Muat voice over atau video dulu, transkrip mengikuti garis waktu gabungan.')
      return
    }
    setBusy('transkrip')
    setError('')
    try {
      const audio = await oneSheetPrepareTranscriptAudio(project)
      const result = await clipperTranscribe(audio.audioPath)
      setProject((current) => setTranscript(current, result.segments))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy('')
    }
  }

  async function handleRender() {
    if (project.videoSegments.length === 0) {
      setError('Muat video dulu sebelum render final.')
      return
    }
    if (project.transcriptStale && project.captionStyle.useCaption) {
      setError('Caption basi sesudah edit. Transkrip ulang dulu, atau matikan caption.')
      return
    }
    if (!isTauri()) {
      setError('Render final hanya jalan di aplikasi desktop Lemo, bukan di browser.')
      return
    }
    stopPlayback()
    setRenderResult(null)
    setBusy('render')
    setError('')
    setProgress(0)
    try {
      // Bisu/solo jalur audio + mata caption ikut ke render final,
      // seperti Premiere: yang tidak terdengar/terlihat di timeline
      // tidak masuk hasil. Mata V1 (video) hanya preview, render
      // tetap memakai video (tidak ada render layar hitam).
      const renderProject: OneSheetProject = {
        ...project,
        nativeAudio: trackAudible('native')
          ? project.nativeAudio
          : { ...project.nativeAudio, muted: true },
        voiceOver: project.voiceOver && !trackAudible('voiceover')
          ? {
              ...project.voiceOver,
              placement: { ...project.voiceOver.placement, volume: 0 },
            }
          : project.voiceOver,
        musicClips: trackAudible('music')
          ? project.musicClips
          : project.musicClips.map((clip) => ({ ...clip, volume: 0 })),
        nativeClips: trackAudible('native')
          ? project.nativeClips
          : (project.nativeClips ?? []).map((clip) => ({ ...clip, volume: 0 })),
        captionStyle: tracks.caption.hidden
          ? { ...project.captionStyle, useCaption: false }
          : project.captionStyle,
      }
      if (outputRoot.trim()) {
        const library = await setProductionOutputFolder(outputRoot.trim(), false)
        setOutputRoot(library.outputRoot)
      }
      const result = await oneSheetRender(renderProject, outputRoot)
      setRenderResult(result)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy('')
      setProgress(null)
    }
  }

  // Seret playhead RINGAN: selama seret, posisi garis + tooltip
  // digeser langsung lewat DOM (requestAnimationFrame), TANPA
  // setProject/render ulang halaman dan tanpa seek media tiap
  // gerakan mouse. State proyek + sinkron media baru di-commit
  // sekali pas pointer dilepas; pratinjau media disinkron paling
  // sering tiap 150ms selama seret. Ukuran pegangan tetap wajar,
  // area seret tidak diperbesar.
  /** Titik snap: tepi klip video, caption, voice over, musik, ujung. */
  function snapPoints(): number[] {
    const current = projectRef.current
    const points = [0, oneSheetDuration(current)]
    const offs = segmentOffsets(current.videoSegments)
    current.videoSegments.forEach((segment, index) => {
      points.push(offs[index])
      points.push(
        offs[index] + (segment.endSeconds - segment.startSeconds) / segment.speed,
      )
    })
    for (const line of current.transcript) points.push(line.start, line.end)
    for (const group of voiceOverTimelineClips(current)) {
      points.push(group.startAtSeconds, group.endAtSeconds)
    }
    for (const clip of [...current.musicClips, ...(current.nativeClips ?? [])]) {
      points.push(clip.startAtSeconds)
      points.push(
        clip.startAtSeconds + (clip.endSeconds - clip.startSeconds) / clip.speed,
      )
    }
    return points
  }

  /** Snapping gaya Premiere: nempel ke titik terdekat dalam ~8px. */
  function snapTime(time: number): number {
    if (!snappingRef.current || total <= 0) return time
    const pxPerSecond = (viewportWidth * zoom) / total
    const threshold = pxPerSecond > 0 ? 8 / pxPerSecond : 0
    let best = time
    let bestDistance = threshold
    for (const point of snapPoints()) {
      const distance = Math.abs(point - time)
      if (distance <= bestDistance) {
        best = point
        bestDistance = distance
      }
    }
    return best
  }

  function scrubTimeAt(clientX: number): number {
    const inner = timelineInnerRef.current
    if (!inner || total <= 0) return 0
    const rect = inner.getBoundingClientRect()
    const ratio = rect.width > 0
      ? Math.min(1, Math.max(0, (clientX - rect.left) / rect.width))
      : 0
    return snapTime(ratio * total)
  }

  function paintScrub(time: number) {
    const el = playheadRef.current
    if (el && total > 0) el.style.left = `${(time / total) * 100}%`
    const tip = playheadTooltipRef.current
    if (tip) tip.textContent = formatScrubTime(time)
  }

  function beginScrub(event: React.PointerEvent<HTMLElement>) {
    if (total <= 0 || event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    const time = scrubTimeAt(event.clientX)
    scrubRef.current = { time, raf: 0, lastSync: 0 }
    setScrubbing(true)
    paintScrub(time)
  }

  function moveScrub(event: React.PointerEvent<HTMLElement>) {
    const scrub = scrubRef.current
    if (!scrub) return
    const viewport = timelineRef.current
    if (viewport) {
      const rect = viewport.getBoundingClientRect()
      if (event.clientX < rect.left + 36) viewport.scrollLeft -= 18
      else if (event.clientX > rect.right - 36) viewport.scrollLeft += 18
    }
    scrub.time = scrubTimeAt(event.clientX)
    if (!scrub.raf) {
      scrub.raf = requestAnimationFrame(() => {
        scrub.raf = 0
        paintScrub(scrub.time)
        const now = performance.now()
        if (now - scrub.lastSync > 150) {
          scrub.lastSync = now
          syncMedia(scrub.time, false)
        }
      })
    }
  }

  function endScrub(event: React.PointerEvent<HTMLElement>) {
    const scrub = scrubRef.current
    if (!scrub) return
    if (scrub.raf) cancelAnimationFrame(scrub.raf)
    scrubRef.current = null
    setScrubbing(false)
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    // Commit sekali: state + media sinkron ke posisi akhir seret.
    seek(scrub.time)
  }

  type LaneKind = 'video' | 'suara-bawaan' | 'voiceover' | 'musik' | 'caption'
  const laneTrack: Record<LaneKind, TrackId> = {
    video: 'video',
    'suara-bawaan': 'native',
    voiceover: 'voiceover',
    musik: 'music',
    caption: 'caption',
  }

  /**
   * Razor (C): potong klip tepat di titik klik pada lane yang
   * diklik — video, suara bawaan, voice over, musik, atau caption.
   */
  function bladeAt(time: number, lane: LaneKind = 'video') {
    if (tracksRef.current[laneTrack[lane]].locked) {
      setError('Jalur itu terkunci. Buka kuncinya di header jalur dulu.')
      return
    }
    const current = projectRef.current
    let next: OneSheetProject | null = null
    if (lane === 'voiceover') next = splitVoiceOverAt(current, time)
    else if (lane === 'musik') next = splitMusicAt(current, time)
    else if (lane === 'suara-bawaan') next = splitNativeAt(current, time)
    else if (lane === 'caption') next = splitCaptionAt(current, time)
    else {
      const segs = current.videoSegments
      const at = segmentAtTime(segs, time)
      const split = at ? splitSegmentAt(segs, at.index, time) : null
      if (split) {
        next = applyProjectEdit(current, {
          videoSegments: split,
          selection: { kind: 'video', id: split[(at?.index ?? 0) + 1].id, range: null },
        })
      }
    }
    if (!next) {
      setError('Titik potong terlalu dekat tepi klip atau di luar klip, klik sedikit lebih ke tengah.')
      return
    }
    setError('')
    pushHistory()
    // Satu commit: edit lalu seek terpisah akan menimpa hasil potong
    // dengan state lama dari projectRef.
    const committed = setPlayhead(next, time)
    setSelectedKeys(
      committed.selection.kind && committed.selection.id
        ? [selectionKey(committed.selection.kind, committed.selection.id)]
        : [],
    )
    setProject(committed)
    syncMedia(time, playingRef.current)
  }

  /** Scrollbar horizontal besar di bawah timeline: seret thumb/track. */
  function beginHScroll(event: React.PointerEvent<HTMLDivElement>) {
    const viewport = timelineRef.current
    if (!viewport || viewport.scrollWidth <= viewport.clientWidth) return
    event.preventDefault()
    const track = event.currentTarget.getBoundingClientRect()
    const thumbRatio = viewport.clientWidth / viewport.scrollWidth
    const apply = (clientX: number) => {
      const ratio = Math.min(1, Math.max(0,
        (clientX - track.left) / track.width - thumbRatio / 2))
      viewport.scrollLeft = (ratio / Math.max(0.01, 1 - thumbRatio))
        * (viewport.scrollWidth - viewport.clientWidth)
    }
    apply(event.clientX)
    const onMove = (move: PointerEvent) => apply(move.clientX)
    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  function laneSeek(event: React.PointerEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect()
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width))
    const time = ratio * total
    // Alat Premiere: Hand (H) seret geser timeline, Zoom (Z) klik
    // perbesar (Alt perkecil), Razor (C) potong di titik klik.
    if (toolRef.current === 'hand') {
      const viewport = timelineRef.current
      if (!viewport) return
      const startX = event.clientX
      const startScroll = viewport.scrollLeft
      const onMove = (move: PointerEvent) => {
        viewport.scrollLeft = startScroll - (move.clientX - startX)
      }
      const onUp = () => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
      }
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
      return
    }
    if (toolRef.current === 'zoom') {
      setZoom(zoom * (event.altKey ? 1 / 1.5 : 1.5), time)
      return
    }
    const lane = event.currentTarget.dataset.testid
    if (toolRef.current === 'blade') {
      const laneKind: LaneKind = lane === 'lane-native'
        ? 'suara-bawaan'
        : lane === 'lane-voiceover'
          ? 'voiceover'
          : lane === 'lane-music'
            ? 'musik'
            : lane === 'lane-caption'
              ? 'caption'
              : 'video'
      bladeAt(snapTime(time), laneKind)
      return
    }
    // Alat Selection/Trim: klik klip di lane mana pun memilihnya
    // (Shift menambah), klik area kosong membatalkan pilihan.
    const proj = projectRef.current
    if (lane === 'lane-native') {
      const detached = (proj.nativeClips ?? []).find((c) =>
        time >= c.startAtSeconds
        && time <= c.startAtSeconds + (c.endSeconds - c.startSeconds) / c.speed)
      if (detached) { selectClip('suara-bawaan', detached.id, event.shiftKey, time); return }
    }
    if (lane === 'lane-video' || lane === 'lane-native') {
      const segs = proj.videoSegments
      const at = segmentAtTime(segs, time)
      const seg = at ? segs[at.index] : null
      if (seg) {
        selectClip(lane === 'lane-video' ? 'video' : 'suara-bawaan', seg.id, event.shiftKey, time)
        return
      }
    } else if (lane === 'lane-caption') {
      const line = proj.transcript.find((l) => time >= l.start && time <= l.end)
      if (line) { selectClip('caption', line.id, event.shiftKey, time); return }
    } else if (lane === 'lane-voiceover' && proj.voiceOver) {
      const group = voiceOverTimelineClips(proj).find(
        (item) => time >= item.startAtSeconds && time <= item.endAtSeconds,
      )
      if (group) {
        selectClip('voiceover', group.id, event.shiftKey, time)
        return
      }
    } else if (lane === 'lane-music') {
      const clip = proj.musicClips.find((c) =>
        time >= c.startAtSeconds
        && time <= c.startAtSeconds + (c.endSeconds - c.startSeconds) / c.speed)
      if (clip) { selectClip('musik', clip.id, event.shiftKey, time); return }
    }
    if (toolRef.current === 'selection' && !event.shiftKey) {
      clearSelection(time)
      return
    }
    seek(time)
  }

  function percent(time: number): string {
    if (total <= 0) return '0%'
    return `${(time / total) * 100}%`
  }

  // Label nama/volume hanya di SATU klip pertama yang cukup lebar,
  // berapa pun zoom-nya: potongan berikutnya tampil nyambung tanpa
  // label berulang (perbaikan audit 29 Des: klip lebar >=260px dulu
  // memunculkan label lagi di tiap potongan).
  const showAudioClipName = (firstWide: boolean, seconds: number) => {
    const widthPx = seconds * ((viewportWidth * zoom) / Math.max(total, 0.001))
    return firstWide && widthPx >= 72
  }
  const firstWideIndex = (durations: number[]) => durations.findIndex(
    (seconds) => seconds * ((viewportWidth * zoom) / Math.max(total, 0.001)) >= 72,
  )
  function widthPercent(seconds: number): string {
    if (total <= 0) return '0%'
    return `${(seconds / total) * 100}%`
  }

  function setZoom(nextZoom: number, anchorTime?: number, anchorX?: number) {
    const clamped = Math.min(40, Math.max(1, nextZoom))
    setProject((c) => ({ ...c, zoom: clamped }))
    if (anchorTime !== undefined && total > 0) {
      requestAnimationFrame(() => {
        const el = timelineRef.current
        if (!el) return
        const innerWidth = el.clientWidth * clamped
        el.scrollLeft = Math.max(
          0,
          (anchorTime / total) * innerWidth - (anchorX ?? el.clientWidth / 2),
        )
      })
    }
  }

  function fitTimeline() {
    setZoom(1)
    requestAnimationFrame(() => {
      if (timelineRef.current) timelineRef.current.scrollLeft = 0
    })
  }

  function pushHistory() {
    setHistory((h) => [...h.slice(-29), projectRef.current])
    setFuture([])
  }

  function undo() {
    setHistory((h) => {
      const prev = h[h.length - 1]
      if (!prev) return h
      setFuture((f) => [projectRef.current, ...f].slice(0, 30))
      setSelectedKeys([])
      setProject({ ...prev, zoom: projectRef.current.zoom })
      return h.slice(0, -1)
    })
  }

  function redo() {
    setFuture((f) => {
      const next = f[0]
      if (!next) return f
      setHistory((h) => [...h.slice(-29), projectRef.current])
      setSelectedKeys([])
      setProject({ ...next, zoom: projectRef.current.zoom })
      return f.slice(1)
    })
  }

  const selectedIndex = project.selection.kind === 'video'
    ? project.videoSegments.findIndex((seg) => seg.id === project.selection.id)
    : -1

  /** S: potong klip terpilih di playhead; tanpa pilihan, klip video. */
  function cutAtPlayhead() {
    const kind = project.selection.kind
    const lane: LaneKind = kind === 'suara-bawaan'
      || kind === 'voiceover' || kind === 'musik' || kind === 'caption'
      ? kind
      : 'video'
    bladeAt(project.playheadSeconds, lane)
  }

  function deleteSelected() {
    const keys = effectiveSelectedKeys
    if (keys.length === 0) return
    const idsOf = (kind: SelectionKind) => new Set(
      keys.filter((k) => k.startsWith(`${kind}:`)).map((k) => k.slice(kind.length + 1)),
    )
    const lockedKinds: [SelectionKind, TrackId][] = [
      ['video', 'video'],
      ['suara-bawaan', 'native'],
      ['voiceover', 'voiceover'],
      ['musik', 'music'],
      ['caption', 'caption'],
    ]
    for (const [kind, track] of lockedKinds) {
      if (idsOf(kind).size > 0 && tracksRef.current[track].locked) {
        setError('Jalur klip terpilih terkunci. Buka kuncinya di header jalur dulu.')
        return
      }
    }
    setError('')
    pushHistory()
    // Berurutan satu-satu supaya pemetaan caption tiap edit benar
    // (hapus caption + voice over sekaligus tidak saling menimpa).
    let next = project
    const captionIds = idsOf('caption')
    if (captionIds.size > 0) {
      next = applyProjectEdit(next, {
        transcript: next.transcript.filter((line) => !captionIds.has(line.id)),
        selection: { kind: null, id: null, range: null },
      })
    }
    const musicIds = idsOf('musik')
    if (musicIds.size > 0) {
      next = applyProjectEdit(next, {
        musicClips: next.musicClips.filter((clip) => !musicIds.has(clip.id)),
        selection: { kind: null, id: null, range: null },
      })
    }
    next = deleteVoiceOverClips(next, idsOf('voiceover'))
    next = deleteNativeClips(next, idsOf('suara-bawaan'))
    const videoIds = idsOf('video')
    if (videoIds.size > 0) {
      next = applyProjectEdit(next, {
        videoSegments: next.videoSegments.filter((seg) => !videoIds.has(seg.id)),
        selection: { kind: null, id: null, range: null },
      })
    }
    setProject(next)
    setSelectedKeys([])
  }

  /** Ctrl+D: duplikat semua klip terpilih, audio/caption/video. */
  function duplicateSelected() {
    const keys = effectiveSelectedKeys
    if (keys.length === 0) return
    for (const key of keys) {
      const kind = key.slice(0, key.indexOf(':')) as SelectionKind
      if (tracksRef.current[laneTrack[kind]].locked) {
        setError('Jalur klip terpilih terkunci. Buka kuncinya di header jalur dulu.')
        return
      }
    }
    setError('')
    pushHistory()
    let next = project
    const newKeys: string[] = []
    for (const key of keys) {
      const kind = key.slice(0, key.indexOf(':')) as SelectionKind
      const id = key.slice(key.indexOf(':') + 1)
      let duplicated: OneSheetProject | null = null
      if (kind === 'voiceover') duplicated = duplicateVoiceOverClip(next, id)
      else if (kind === 'musik') duplicated = duplicateMusicClip(next, id)
      else if (kind === 'suara-bawaan') duplicated = duplicateNativeClip(next, id)
      else if (kind === 'caption') duplicated = duplicateCaptionClip(next, id)
      else {
        const index = next.videoSegments.findIndex((seg) => seg.id === id)
        if (index >= 0) {
          const copy = { ...next.videoSegments[index], id: newSegmentId() }
          const segments = [...next.videoSegments]
          segments.splice(index + 1, 0, copy)
          duplicated = applyProjectEdit(next, {
            videoSegments: segments,
            selection: { kind: 'video', id: copy.id, range: null },
          })
        }
      }
      if (duplicated) {
        next = duplicated
        if (next.selection.kind && next.selection.id) {
          newKeys.push(selectionKey(next.selection.kind, next.selection.id))
        }
      }
    }
    setProject(next)
    setSelectedKeys(newKeys)
  }

  /**
   * Trim gaya Premiere: seret tepi kiri/kanan klip video.
   * Model satu lembar berurutan tanpa celah, jadi trim menggeser
   * klip sesudahnya (ripple), bukan meninggalkan lubang.
   * Tepi akhir klip nempel (snapping) ke playhead/tepi lain.
   */
  function beginTrim(
    event: React.PointerEvent<HTMLElement>,
    index: number,
    edge: 'left' | 'right',
    kind: 'video' | 'suara-bawaan' = 'video',
  ) {
    event.preventDefault()
    event.stopPropagation()
    if (tracksRef.current[laneTrack[kind]].locked) {
      setError('Jalur itu terkunci. Buka kuncinya di header jalur dulu.')
      return
    }
    const segment = projectRef.current.videoSegments[index]
    if (!segment || total <= 0) return
    setError('')
    pushHistory()
    const startX = event.clientX
    const pxPerSecond = (viewportWidth * zoom) / total
    const offs = segmentOffsets(projectRef.current.videoSegments)
    const clipStart = offs[index]
    let raf = 0
    const onMove = (move: PointerEvent) => {
      if (raf) return
      raf = requestAnimationFrame(() => {
        raf = 0
        const deltaTimeline = pxPerSecond > 0
          ? (move.clientX - startX) / pxPerSecond
          : 0
        const minSource = 0.2 * segment.speed
        let nextStart = segment.startSeconds
        let nextEnd = segment.endSeconds
        if (edge === 'left') {
          nextStart = Math.min(
            segment.endSeconds - minSource,
            Math.max(0, segment.startSeconds + deltaTimeline * segment.speed),
          )
        } else {
          nextEnd = Math.max(
            segment.startSeconds + minSource,
            Math.min(
              segment.sourceDuration || segment.endSeconds,
              segment.endSeconds + deltaTimeline * segment.speed,
            ),
          )
          // Snap tepi akhir klip ke titik terdekat.
          const endTime = clipStart + (nextEnd - segment.startSeconds) / segment.speed
          const snapped = snapTime(endTime)
          if (snapped !== endTime) {
            nextEnd = Math.max(
              segment.startSeconds + minSource,
              segment.startSeconds + (snapped - clipStart) * segment.speed,
            )
          }
        }
        setProject((current) => applyProjectEdit(current, {
          videoSegments: current.videoSegments.map((seg, i) =>
            i === index
              ? { ...seg, startSeconds: nextStart, endSeconds: nextEnd }
              : seg),
          selection: { kind, id: segment.id, range: null },
        }))
      })
    }
    const onUp = () => {
      if (raf) cancelAnimationFrame(raf)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  /**
   * Trim tepi klip audio/caption: voice over, musik, suara bawaan
   * lepas, caption. Dihitung dari snapshot awal seret supaya
   * pemetaan caption tidak bergeser berulang tiap gerakan mouse.
   */
  function beginClipTrim(
    event: React.PointerEvent<HTMLElement>,
    kind: 'voiceover' | 'musik' | 'suara-bawaan' | 'caption',
    id: string,
    edge: 'left' | 'right',
  ) {
    event.preventDefault()
    event.stopPropagation()
    if (tracksRef.current[laneTrack[kind]].locked) {
      setError('Jalur itu terkunci. Buka kuncinya di header jalur dulu.')
      return
    }
    if (total <= 0) return
    setError('')
    pushHistory()
    const snapshot = projectRef.current
    const startX = event.clientX
    const pxPerSecond = (viewportWidth * zoom) / total
    let raf = 0
    const onMove = (move: PointerEvent) => {
      if (raf) return
      raf = requestAnimationFrame(() => {
        raf = 0
        const delta = pxPerSecond > 0 ? (move.clientX - startX) / pxPerSecond : 0
        let next: OneSheetProject | null = null
        if (kind === 'voiceover') next = trimVoiceOverClip(snapshot, id, edge, delta)
        else if (kind === 'musik') next = trimMusicClip(snapshot, id, edge, delta)
        else if (kind === 'suara-bawaan') next = trimNativeClip(snapshot, id, edge, delta)
        else next = trimCaptionClip(snapshot, id, edge, delta)
        if (next) {
          setSelectedKeys([selectionKey(kind, id)])
          setProject({ ...next, playheadSeconds: projectRef.current.playheadSeconds })
        }
      })
    }
    const onUp = () => {
      if (raf) cancelAnimationFrame(raf)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  const selectedSegment = selectedIndex >= 0 ? project.videoSegments[selectedIndex] : null
  const videoAdjust = normalizeVideoAdjust(selectedSegment?.adjust)
  const previewAdjust = normalizeVideoAdjust(previewSegment?.adjust)

  function editSelectedSegment(patch: Partial<NonNullable<typeof selectedSegment>>) {
    if (selectedIndex < 0) return
    edit({
      videoSegments: project.videoSegments.map((segment, index) =>
        index === selectedIndex ? { ...segment, ...patch } : segment),
    })
  }

  function editVideoAdjust(patch: Partial<VideoAdjust>) {
    if (!selectedSegment) return
    let next = { ...videoAdjust, ...patch }
    if (patch.uniformScale && next.uniformScale) next.scaleYPercent = next.scaleXPercent
    if (next.uniformScale && patch.scaleXPercent !== undefined) {
      next.scaleYPercent = patch.scaleXPercent
    }
    if (next.uniformScale && patch.scaleYPercent !== undefined && patch.scaleXPercent === undefined) {
      next.scaleXPercent = patch.scaleYPercent
    }
    next = normalizeVideoAdjust(next)
    editSelectedSegment({ adjust: next })
  }

  function resetVideoAdjust(patch?: Partial<VideoAdjust>) {
    pushHistory()
    editVideoAdjust(patch ?? { ...DEFAULT_VIDEO_ADJUST })
  }

  const offsets = segmentOffsets(project.videoSegments)
  const silences = useMemo(() => {
    if (!vo || vo.mode !== 'otomatis') return []
    const levels = compactLevels(
      vo.levelsDb,
      vo.frameSeconds,
      vo.committedSegments ?? [{ start: 0, end: vo.sourceDuration }],
    )
    return detectSilences(
      levels,
      vo.frameSeconds,
      voiceOverWorkingSeconds(vo),
      vo.silence.sensitivity,
    )
  }, [vo])

  // Klip voice over di lane A2 + waveform per klip dari segmen
  // HASIL editnya (buang hening/manual/potong timeline), tiap batang
  // puncak maks rentangnya: selaras klip, anggaran node global.
  // Hanya VO yang menentukan klip ini. Dependensi [project] lama
  // membuat waveform A2 dihitung ulang pada tiap tick playhead.
  const voTimelineClips = useMemo(
    () => voiceOverTimelineClips(project),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [vo],
  )
  const materialVoBars = useMemo(
    () => (vo
      ? waveformBarsSlice(vo.peaks, vo.sourceDuration, 0, vo.sourceDuration, 120)
      : []),
    [vo],
  )
  const voPanelBars = useMemo(() => {
    if (!vo) return []
    const segments = vo.mode === 'manual'
      ? vo.manualClips.map((clip) => ({
          start: clip.sourceStart,
          end: clip.sourceEnd,
          gain: clip.gain,
          silence: clip.silence,
        }))
      : vo.committedSegments ?? [{ start: 0, end: vo.sourceDuration }]
    return waveformBarsFromSegments(vo.peaks, vo.sourceDuration, segments, 320)
  }, [vo])
  const voClipBars = useMemo(() => {
    const map = new Map<string, number[]>()
    if (!vo || vo.peaks.length === 0) return map
    const base = vo.committedSegments ?? [{ start: 0, end: vo.sourceDuration }]
    const totalEdited = voTimelineClips.reduce(
      (sum, group) => sum + (group.editedEnd - group.editedStart), 0,
    ) || 1
    const budget = Math.min(1200, Math.max(120, Math.round(420 * zoom)))
    for (const group of voTimelineClips) {
      const share = (group.editedEnd - group.editedStart) / totalEdited
      const bars = Math.max(4, Math.round(budget * share))
      map.set(group.id, waveformBarsFromSegments(
        vo.peaks,
        vo.sourceDuration,
        clipsToProcessSegments(group.clips, base, vo.sourceDuration),
        bars,
      ))
    }
    return map
  }, [vo, voTimelineClips, zoom])


  // Filmstrip + waveform suara bawaan per klip, dihitung sekali per
  // perubahan klip/aset/zoom (bukan tiap render playhead), dengan
  // anggaran node GLOBAL dibagi antar klip. Sebelumnya batas 56 gambar
  // + 420 batang berlaku PER klip: 20 klip hasil potong = 1.120 <img>
  // + 8.400 node waveform yang dialokasi ulang 30x/detik saat memutar.
  const timelineMedia = useMemo(() => {
    const segments = project.videoSegments
    const durations = segments.map(
      (seg) => Math.max(0.01, (seg.endSeconds - seg.startSeconds) / seg.speed),
    )
    const totalDuration = durations.reduce((sum, d) => sum + d, 0) || 1
    const frameBudget = Math.min(96, Math.max(segments.length, Math.round(18 * zoom)))
    const barBudget = Math.min(1200, Math.max(segments.length * 4, Math.round(320 * zoom)))
    return segments.map((segment, index) => {
      const share = durations[index] / totalDuration
      const asset = assets[segment.sourcePath]
      const frames = asset?.framePaths ?? []
      const shown = frames.filter((_, i) => {
        const t = asset && frames.length > 0
          ? ((i + 0.5) / frames.length) * asset.durationSeconds : 0
        return t >= segment.startSeconds && t < segment.endSeconds
      })
      const frameCount = Math.max(1, Math.round(frameBudget * share))
      const filmstrip = shown.length > 0
        ? Array.from({ length: frameCount }, (_, i) =>
            shown[Math.min(shown.length - 1, Math.floor((i / frameCount) * shown.length))])
        : []
      const peaks = asset?.peaks ?? []
      const assetDuration = asset?.durationSeconds ?? 0
      const barCount = Math.max(4, Math.round(barBudget * share))
      const bars = peaks.length > 0 && assetDuration > 0
        ? waveformBarsSlice(
            peaks, assetDuration,
            segment.startSeconds, segment.endSeconds, barCount,
          )
        : []
      return { filmstrip, bars }
    })
  }, [project.videoSegments, assets, zoom])

  // Waveform musik per klip dari peaks asli file-nya, dipotong
  // persis rentang klip (start-end sumber).
  const musicBars = useMemo(() => {
    const map = new Map<string, number[]>()
    for (const clip of [...project.musicClips, ...(project.nativeClips ?? [])]) {
      const asset = assets[clip.sourcePath]
      if (!asset || asset.peaks.length === 0 || asset.durationSeconds <= 0) continue
      const bars = Math.min(900, Math.max(48, Math.round(260 * zoom)))
      map.set(clip.id, waveformBarsSlice(
        asset.peaks, asset.durationSeconds,
        clip.startSeconds, clip.endSeconds, bars,
      ))
    }
    return map
  }, [project.musicClips, project.nativeClips, assets, zoom])

  // Filmstrip + waveform suara bawaan dari cache backend.
  // Cache hanya untuk file yang masih dipakai proyek ini: ganti
  // video/proyek membuang aset lama, dan permintaan yang sama tidak
  // ditembak berulang selagi masih berjalan.
  const assetsInFlightRef = useRef(new Set<string>())
  const coverSourcePath = project.cover?.sourcePath
  useEffect(() => {
    if (!isTauri()) return
    const needed = new Set(project.videoSegments.map((seg) => seg.sourcePath))
    for (const clip of [...project.musicClips, ...(project.nativeClips ?? [])]) {
      needed.add(clip.sourcePath)
    }
    if (coverSourcePath) needed.add(coverSourcePath)
    setAssets((current) => {
      const stale = Object.keys(current).filter((path) => !needed.has(path))
      if (stale.length === 0) return current
      const next = { ...current }
      for (const path of stale) delete next[path]
      return next
    })
    for (const path of needed) {
      if (assets[path] || assetsInFlightRef.current.has(path)) continue
      assetsInFlightRef.current.add(path)
      potongClipAssets(path)
        .then((loaded) =>
          setAssets((c) => ({ ...c, [path]: loaded })))
        .catch(() => {})
        .finally(() => assetsInFlightRef.current.delete(path))
    }
  }, [project.videoSegments, project.musicClips, project.nativeClips, assets, coverSourcePath])

  // Lebar viewport timeline untuk penggaris + Ctrl+scroll zoom.
  useEffect(() => {
    const el = timelineRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setViewportWidth(el.clientWidth))
    ro.observe(el)
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return
      event.preventDefault()
      const rect = el.getBoundingClientRect()
      const x = event.clientX - rect.left
      const innerWidth = el.clientWidth * zoom
      const anchorTime = total > 0
        ? ((el.scrollLeft + x) / innerWidth) * total
        : 0
      setZoom(zoom * Math.exp(-event.deltaY * 0.0016), anchorTime, x)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      ro.disconnect()
      el.removeEventListener('wheel', onWheel)
    }
  }, [zoom, total])

  // Playhead mengikuti: saat memutar, geser timeline bila playhead keluar layar.
  useEffect(() => {
    const el = timelineRef.current
    if (!el || !playing || total <= 0) return
    const innerWidth = el.clientWidth * zoom
    const x = (project.playheadSeconds / total) * innerWidth
    if (x < el.scrollLeft + 40 || x > el.scrollLeft + el.clientWidth - 40) {
      el.scrollLeft = Math.max(0, x - el.clientWidth * 0.25)
    }
  }, [project.playheadSeconds, playing, total, zoom])

  // Shortcut standar timeline lengkap (Spasi/K putar-jeda, J/L,
  // panah frame, Shift+panah 1 dtk, Home/End, S/C potong, Delete,
  // Ctrl+D/Z/Y, +/- zoom, 0 pas layar): daftar sekali, aksi terbaru
  // lewat ref, supaya tidak pasang-lepas listener tiap render
  // playhead. Mengetik di input/textarea/select/contentEditable
  // tidak diganggu sama sekali.
  const seekRelative = (delta: number) =>
    seek(projectRef.current.playheadSeconds + delta)
  const zoomBy = (factor: number) =>
    setZoom(zoom * factor, projectRef.current.playheadSeconds)
  const keyActionsRef = useRef({
    togglePlay, seek, seekRelative, cutAtPlayhead, deleteSelected,
    duplicateSelected, undo, redo, zoomBy, fitTimeline,
    total, coverPanelOpen, setCoverPanelOpen,
  })
  keyActionsRef.current = {
    togglePlay, seek, seekRelative, cutAtPlayhead, deleteSelected,
    duplicateSelected, undo, redo, zoomBy, fitTimeline,
    total, coverPanelOpen, setCoverPanelOpen,
  }
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const actions = keyActionsRef.current
      const target = event.target as HTMLElement | null
      const isTyping = Boolean(target?.closest(
        'input, textarea, select, [contenteditable="true"], [role="textbox"]',
      ))
      // Panel Cover terbuka: Esc menutup (termasuk saat fokus di
      // input teks cover), shortcut timeline diam dulu.
      if (actions.coverPanelOpen) {
        if (event.key === 'Escape') actions.setCoverPanelOpen(false)
        return
      }
      if (isTyping) return
      if (event.key === 'Escape') { clearSelection(); return }
      // Alat Premiere: V Selection, C Razor, T Trim, H Hand, Z Zoom.
      // S tetap potong di playhead (kebiasaan lama tetap jalan).
      if (!event.ctrlKey && !event.metaKey && !event.altKey) {
        const toolKeys: Record<string, TimelineTool> = {
          v: 'selection', c: 'blade', t: 'trim', h: 'hand', z: 'zoom',
        }
        const nextTool = toolKeys[event.key.toLowerCase()]
        if (nextTool) {
          event.preventDefault()
          setTool(nextTool)
          return
        }
      }
      const action = resolveOneSheetTimelineKey(event, false)
      if (!action) return
      // Spasi di tombol terfokus harus putar-jeda, bukan mengklik
      // tombol itu; panah/Home/End jangan ikut menggeser halaman.
      event.preventDefault()
      switch (action) {
        case 'toggle-play': actions.togglePlay(); break
        case 'seek-back-5': actions.seekRelative(-ONE_SHEET_SHUTTLE_SECONDS); break
        case 'seek-forward-5': actions.seekRelative(ONE_SHEET_SHUTTLE_SECONDS); break
        case 'frame-back': actions.seekRelative(-ONE_SHEET_FRAME_SECONDS); break
        case 'frame-forward': actions.seekRelative(ONE_SHEET_FRAME_SECONDS); break
        case 'second-back': actions.seekRelative(-1); break
        case 'second-forward': actions.seekRelative(1); break
        case 'seek-start': actions.seek(0); break
        case 'seek-end': actions.seek(actions.total); break
        case 'cut': actions.cutAtPlayhead(); break
        case 'delete': actions.deleteSelected(); break
        case 'duplicate': actions.duplicateSelected(); break
        case 'undo': actions.undo(); break
        case 'redo': actions.redo(); break
        case 'zoom-in': actions.zoomBy(1.5); break
        case 'zoom-out': actions.zoomBy(1 / 1.5); break
        case 'fit': actions.fitTimeline(); break
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])


  const pxPerSecond = total > 0 ? (viewportWidth * zoom) / total : 0
  const voFirstNameIndex = firstWideIndex(voTimelineClips.map((g) => g.endAtSeconds - g.startAtSeconds))
  const nativeFirstNameIndex = firstWideIndex(project.videoSegments.map((seg) => (seg.endSeconds - seg.startSeconds) / seg.speed))
  const detachedFirstNameIndex = firstWideIndex((project.nativeClips ?? []).map((c) => (c.endSeconds - c.startSeconds) / c.speed))
  const musicFirstNameIndex = firstWideIndex(project.musicClips.map((c) => (c.endSeconds - c.startSeconds) / c.speed))
  const rulerStep = [1, 2, 5, 10, 15, 30, 60, 120].find(
    (step) => step * pxPerSecond >= 72,
  ) ?? 120
  const rulerTicks = total > 0
    ? Array.from(
        { length: Math.floor(total / rulerStep) + 1 },
        (_, i) => i * rulerStep,
      )
    : []

  const cover = project.cover
  const coverImageSrc = cover
    ? cover.source === 'image'
      ? (isTauri() ? convertFileSrc(cover.sourcePath) : coverPreviewUrl)
      : coverPreviewUrl
        || (() => {
            const frames = assets[cover.sourcePath]?.framePaths ?? []
            const duration = assets[cover.sourcePath]?.durationSeconds ?? 0
            if (frames.length === 0 || duration <= 0) return ''
            const frame = frames[Math.min(
              frames.length - 1,
              Math.max(0, Math.floor((cover.frameSeconds / duration) * frames.length)),
            )]
            return frame.startsWith('http') || frame.startsWith('blob:') || frame.startsWith('/')
              ? frame
              : isTauri() ? convertFileSrc(frame) : frame
          })()
    : ''
  const coverVisible = Boolean(cover && (showCoverPreview || project.playheadSeconds < 0.04))

  // Meter audio kanan timeline: level dari peaks asli voice over,
  // suara bawaan, dan musik di posisi playhead (dipetakan lewat
  // segmen hasil edit). Hanya bergerak saat memutar, seperti Premiere.
  const meterLevel = (() => {
    if (!playing) return 0
    let level = 0
    if (vo && vo.peaks.length > 0 && voPlan && trackAudible('voiceover')) {
      const speed = vo.placement.speed > 0 ? vo.placement.speed : 1
      const local = (project.playheadSeconds - vo.placement.startAtSeconds) * speed
      let cursor = 0
      for (const seg of voPlan.processSegments) {
        const length = Math.max(0, seg.end - seg.start)
        if (local >= cursor && local < cursor + length) {
          const sourceTime = seg.start + (local - cursor)
          const peak = vo.peaks[Math.min(
            vo.peaks.length - 1,
            Math.max(0, Math.floor((sourceTime / vo.sourceDuration) * vo.peaks.length)),
          )] ?? 0
          level = Math.max(level, peak * Math.min(1, vo.placement.volume))
          break
        }
        cursor += length
      }
    }
    if (trackAudible('music')) {
      for (const clip of project.musicClips) {
        const clipSeconds = (clip.endSeconds - clip.startSeconds) / clip.speed
        const local = project.playheadSeconds - clip.startAtSeconds
        if (local < 0 || local >= clipSeconds) continue
        const asset = assets[clip.sourcePath]
        if (!asset || asset.peaks.length === 0 || asset.durationSeconds <= 0) continue
        const sourceTime = clip.startSeconds + local * clip.speed
        const peak = asset.peaks[Math.min(
          asset.peaks.length - 1,
          Math.max(0, Math.floor((sourceTime / asset.durationSeconds) * asset.peaks.length)),
        )] ?? 0
        level = Math.max(level, peak * clip.volume)
      }
    }
    const at = segmentAtTime(project.videoSegments, project.playheadSeconds)
    if (at && trackAudible('native')) {
      const segment = project.videoSegments[at.index]
      const asset = assets[segment.sourcePath]
      if (asset && asset.peaks.length > 0 && asset.durationSeconds > 0) {
        const sourceTime = sourceTimeAt(segment, at.localSeconds)
        const peak = asset.peaks[
          Math.min(
            asset.peaks.length - 1,
            Math.floor((sourceTime / asset.durationSeconds) * asset.peaks.length),
          )
        ] ?? 0
        level = Math.max(
          level,
          peak * nativeAudioGain(project.nativeAudio) * segment.volume,
        )
      }
    }
    return Math.min(1, level)
  })()

  return (
    <div
      className="one-sheet" data-testid="one-sheet" ref={oneSheetRef}
      style={{
        '--tl-scale': timelineScale,
        '--tl-extra': `${(timelineScale - 1) * TIMELINE_LANES_BASE}px`,
      } as React.CSSProperties}
    >
      <div className="one-sheet-toolbar">
        <input
          className="one-sheet-title"
          value={project.title}
          placeholder="Judul video"
          onChange={(e) => setProject((c) => ({ ...c, title: e.target.value }))}
        />
        {renderResult ? (
          <div className="one-sheet-render-result" role="status" data-testid="render-result-path">
            <span>Render selesai:</span>
            <code title={renderResult.outputPath}>{renderResult.outputPath}</code>
            <button
              type="button"
              className="button"
              onClick={() => void openProductionFolder(renderResult.outputDirectory).catch((err) => setError(err instanceof Error ? err.message : String(err)))}
            >
              <FolderOpen size={13} /> Buka folder
            </button>
            <button
              type="button"
              className="button"
              aria-label="Tutup notif render"
              onClick={() => setRenderResult(null)}
            >
              <X size={13} />
            </button>
          </div>
        ) : (
          <span className="one-sheet-spacer" />
        )}
        <div className="one-sheet-output" data-testid="render-output-folder">
          <span>Folder hasil</span>
          <code title={outputRoot || 'Folder Hasil Produksi aktif'}>
            {outputRoot || 'Folder Hasil Produksi aktif'}
          </code>
          <button
            type="button"
            className="button"
            data-testid="choose-output-folder"
            onClick={() => void chooseOutputRoot()}
            disabled={busy !== ''}
            title="Pilih folder tujuan sebelum render. Pilihan diingat untuk render berikutnya."
          >
            <FolderOpen size={15} /> Pilih folder
          </button>
        </div>
        <button
          type="button"
          className="button button-primary"
          data-testid="render-final"
          onClick={() => void handleRender()}
          disabled={busy !== '' || project.videoSegments.length === 0}
        >
          <Clapperboard size={16} />
          {busy === 'render'
            ? `Render ${progress !== null ? `${Math.round(progress)}%` : '…'}`
            : 'Render Final Sekali'}
        </button>
      </div>

      {error && <div className="one-sheet-error" role="alert">{error}</div>}
      {project.transcriptStale && (
        <div className="one-sheet-error" data-testid="transcript-stale">
          Caption basi sesudah edit terakhir dan tidak bisa dipetakan aman.
          Transkrip ulang supaya sinkron lagi.
        </div>
      )}

      <div className="one-sheet-main">
        <aside className="one-sheet-materials" data-testid="materials-panel">
          <div className="one-sheet-material-tabs" role="tablist" aria-label="Bahan">
            {([
              ['bahan', 'Bahan'], ['audio', 'Audio'], ['teks', 'Teks'],
              ['caption', 'Caption'], ['efek', 'Efek'],
            ] as const).map(([id, label]) => (
              <button
                key={id} type="button" role="tab"
                aria-selected={materialTab === id}
                className={materialTab === id ? 'active' : ''}
                data-testid={`material-tab-${id}`}
                onClick={() => {
                  setMaterialTab(id)
                  if (id === 'audio') setSettingsTab('audio')
                  if (id === 'teks') setSettingsTab('transkrip')
                  if (id === 'caption' || id === 'efek') setSettingsTab('caption')
                }}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="one-sheet-material-actions">
            <button type="button" className="button" data-testid="import-video" onClick={() => void pickVideo()} disabled={busy !== ''}>
              <Plus size={15} /> Impor Video
            </button>
            <button type="button" className="button" data-testid="import-voiceover" onClick={() => void pickVoiceOver()} disabled={busy !== ''}>
              <FileAudio size={15} /> {busy === 'voiceover' ? 'Memuat…' : 'Impor Audio / Voice Over'}
            </button>
            <button type="button" className="button" data-testid="import-music" onClick={() => void pickMusic()} disabled={busy !== ''}>
              <Music size={15} /> {busy === 'musik' ? 'Memuat…' : 'Impor Musik'}
            </button>
          </div>
          <div className="one-sheet-material-list">
            {materialTab === 'bahan' && [...new Map(project.videoSegments.map((seg) => [seg.sourcePath, seg])).values()].map((seg) => {
              const frame = assets[seg.sourcePath]?.framePaths?.[0]
              const frameSrc = frame
                ? (frame.startsWith('http') || frame.startsWith('blob:') || frame.startsWith('/')
                    ? frame : isTauri() ? convertFileSrc(frame) : frame)
                : ''
              return (
                <button
                  key={seg.sourcePath} type="button" className="one-sheet-material-card"
                  onClick={() => selectClip('video', seg.id, false)}
                >
                  <span className="one-sheet-material-thumb">
                    {frameSrc ? <img src={frameSrc} alt="" draggable={false} /> : <Film size={22} />}
                  </span>
                  <span className="one-sheet-material-meta">
                    <strong title={seg.sourceName}>{seg.sourceName}</strong>
                    <small>{formatClock(assets[seg.sourcePath]?.durationSeconds ?? seg.endSeconds)}</small>
                    <em>Terpasang</em>
                  </span>
                </button>
              )
            })}
            {(materialTab === 'bahan' || materialTab === 'audio') && vo && (
              <button
                type="button" className="one-sheet-material-card"
                onClick={() => { setSettingsTab('audio'); selectClip('voiceover', 'voiceover', false, vo.placement.startAtSeconds) }}
              >
                <span className="one-sheet-material-thumb audio">
                  <span className="one-sheet-mini-wave" aria-hidden="true">
                    <FilledWave style={waveStyle} peaks={materialVoBars} />
                  </span>
                </span>
                <span className="one-sheet-material-meta">
                  <strong title={vo.sourceName}>{vo.sourceName}</strong>
                  <small>{formatClock(voPlan?.editedSeconds ?? vo.sourceDuration)}</small>
                  <em>Terpasang</em>
                </span>
              </button>
            )}
            {(materialTab === 'bahan' || materialTab === 'audio') && project.musicClips.map((clip) => (
              <button
                key={clip.id} type="button" className="one-sheet-material-card"
                onClick={() => { setSettingsTab('audio'); selectClip('musik', clip.id, false, clip.startAtSeconds) }}
              >
                <span className="one-sheet-material-thumb music"><Music size={22} /></span>
                <span className="one-sheet-material-meta">
                  <strong title={clip.sourceName}>{clip.sourceName}</strong>
                  <small>{formatClock((clip.endSeconds - clip.startSeconds) / clip.speed)}</small>
                  <em>Terpasang</em>
                </span>
              </button>
            ))}
            {(materialTab === 'teks' || materialTab === 'caption' || materialTab === 'efek') && (
              <p className="one-sheet-hint">
                {materialTab === 'teks'
                  ? 'Teks transkrip diedit di tab Transkrip kanan.'
                  : materialTab === 'caption'
                    ? 'Model caption dipilih dari gambar contoh di tab Caption kanan.'
                    : 'Efek video (transform, kecepatan, sesuaikan) di tab Video kanan.'}
              </p>
            )}
            {project.videoSegments.length === 0 && !vo && project.musicClips.length === 0 && (
              <p className="one-sheet-hint">
                Belum ada bahan. Impor video, audio/voice over, atau musik dari tombol di atas.
              </p>
            )}
          </div>
          <p className="one-sheet-hint">
            Semua bahan terpasang di timeline. Volume suara (voice over, suara bawaan, musik) tetap diatur di tab Audio.
          </p>
        </aside>

        <section className="one-sheet-preview">
          <div className="one-sheet-frame">
            <div className="one-sheet-stage" data-testid="preview-stage">
            {videoSrc ? (
              <video
                ref={videoRef} src={videoSrc} playsInline preload="metadata"
                data-testid="preview-video"
                style={{
                  visibility: tracks.video.hidden ? 'hidden' : 'visible',
                  transform: `translate(${previewAdjust.positionXPercent}%, ${previewAdjust.positionYPercent}%) rotate(${previewAdjust.rotationDegrees}deg) scale(${(previewAdjust.flipHorizontal ? -1 : 1) * previewAdjust.scaleXPercent / 100}, ${(previewAdjust.flipVertical ? -1 : 1) * previewAdjust.scaleYPercent / 100})`,
                  clipPath: `inset(${previewAdjust.cropTopPercent}% ${previewAdjust.cropRightPercent}% ${previewAdjust.cropBottomPercent}% ${previewAdjust.cropLeftPercent}%)`,
                  filter: `brightness(${1 + previewAdjust.brightness / 200}) contrast(${Math.max(0, 1 + previewAdjust.contrast / 100 + previewAdjust.sharpness / 500)}) saturate(${Math.max(0, 1 + previewAdjust.saturation / 100)})`,
                }}
              />
            ) : (
              <div className="one-sheet-empty">
                Muat video atau voice over dulu, urutan bebas.
                <br />
                Semua edit di lembar ini, render sekali di akhir.
              </div>
            )}
            {coverVisible && cover && (
              <div className="one-sheet-cover-overlay" data-testid="cover-overlay">
                {coverImageSrc && <img src={coverImageSrc} alt="Cover" draggable={false} />}
                {cover.text.trim() && (
                  <strong data-testid="cover-overlay-text">{cover.text.trim()}</strong>
                )}
              </div>
            )}
            {activeChunk && project.captionStyle.useCaption && !tracks.caption.hidden && (() => {
              const style = project.captionStyle
              const time = project.playheadSeconds
              const durationMs = Math.max(1, (activeChunk.end - activeChunk.start) * 1000)
              const elapsedMs = Math.max(0, (time - activeChunk.start) * 1000)
              const motion = captionOverlayMotion(style, captionVisual, activeChunk, time)
              const activeIndex = activeChunk.words.findIndex(
                (word) => time >= word.start && time < word.end,
              )
              const boxId = style.boxAnimationId || 'kotak-diam'
              // Warna kotak render: warna kotak model; model tanpa
              // kotak memakai glow/highlight agak tembus (alpha 66).
              const rectColor = captionVisual.boxColor
                ?? captionVisual.glowColor
                ?? captionVisual.highlightColor
              const rectBackground = captionVisual.boxColor
                ? rectColor
                : `color-mix(in srgb, ${rectColor} 40%, transparent)`
              const sweep = boxSweepProgress(boxId, elapsedMs, durationMs)
              const pulse = boxId === 'kotak-berdenyut'
                ? boxPulseScale(elapsedMs, durationMs)
                : { x: 1, y: 1 }
              const animationId = style.useAnimation ? style.animationId : null
              const fullText = activeChunk.words.map((word) => word.word).join(' ')
              const typewriterText = animationId === 'typewriter'
                ? (() => {
                    const typing = Math.min(durationMs, Math.max(50, durationMs * 0.65))
                    const shown = Math.min(
                      fullText.length,
                      Math.max(1, Math.ceil((fullText.length * elapsedMs) / typing)),
                    )
                    return elapsedMs >= typing
                      ? fullText
                      : `${fullText.slice(0, shown)}|`
                  })()
                : null
              return (
              <div
                ref={captionOverlayRef}
                className="one-sheet-caption-overlay"
                data-testid="caption-overlay"
                data-word-count={activeChunk.words.length}
                data-box-animation={boxId}
                data-animation={animationId ?? 'tanpa-animasi'}
                style={{
                  top: `${style.yPercent}%`,
                  left: `${style.xPercent}%`,
                  transform: motion.transform,
                  opacity: motion.opacity,
                  textAlign: style.align === 'kiri'
                    ? 'left'
                    : style.align === 'kanan' ? 'right' : 'center',
                  fontFamily: captionVisual.fontFamily,
                  fontWeight: captionVisual.fontWeight,
                  // cqw = persen lebar panggung 9:16. 8,9 x sizeScale
                  // (ukuran preset/96) x skala = Fontsize ASS preset
                  // pada kanvas render 1080px. Fontsize ASS di render
                  // diperbesar per keluarga font (ass_glyph_scale)
                  // supaya glyph-nya sama besar dengan pratinjau ini.
                  fontSize: `${8.9 * captionVisual.sizeScale
                                       * style.scalePercent / 100}cqw`,
                  // Padding kotak mengikuti kotak ASS: lebar teks
                  // + 0,30em tiap sisi, tinggi total 1,34em.
                  padding: '0.08em 0.30em',
                  letterSpacing: `${captionVisual.letterSpacing / 14}em`,
                  textTransform: captionVisual.uppercase ? 'uppercase' : 'none',
                  color: captionVisual.textColor,
                  textShadow: captionTextShadow(captionVisual),
                }}
              >
                {boxId !== 'sorotan-berjalan' && (captionVisual.boxColor || boxId !== 'kotak-diam') && (
                  <span
                    className="one-sheet-caption-box"
                    aria-hidden="true"
                    style={{
                      background: boxId === 'sapuan-masuk' || boxId === 'kotak-memanjang'
                        ? `linear-gradient(${rectBackground}, ${rectBackground}) left center / ${sweep * 100}% 100% no-repeat`
                        : rectBackground,
                      transform: `scale(${pulse.x}, ${pulse.y})`,
                    }}
                  />
                )}
                <span className="one-sheet-caption-words-live">
                {typewriterText !== null ? typewriterText : activeChunk.words.map((word, index) => {
                  const isActive = index === activeIndex
                  const isSung = index < activeIndex
                  if ((animationId === 'word-by-word' || animationId === 'kinetik')
                    && index > Math.max(0, activeIndex)) return null
                  const wordStyle: React.CSSProperties = {}
                  if (boxId === 'sorotan-berjalan' && isActive) {
                    wordStyle.background = rectBackground
                    wordStyle.padding = '0.08em 0.18em'
                    wordStyle.margin = '-0.08em -0.18em'
                  } else if (boxId === 'sorotan-berjalan' && index === activeIndex - 1) {
                    const segEnd = activeChunk.words[index + 1]?.start ?? activeChunk.end
                    const trail = boxTrailOpacity(
                      Math.max(0, (time - (activeChunk.words[activeIndex]?.start ?? time)) * 1000),
                      Math.max(1, (segEnd - word.start) * 1000),
                    )
                    wordStyle.background = `color-mix(in srgb, ${rectColor} ${Math.round(trail * 100)}%, transparent)`
                    wordStyle.padding = '0.08em 0.18em'
                    wordStyle.margin = '-0.08em -0.18em'
                  }
                  if (animationId === 'highlight-kata' && (isActive || isSung)) {
                    wordStyle.color = captionVisual.highlightColor
                  } else if (captionVisual.emphasis === 'fill' && (isActive || isSung)) {
                    wordStyle.color = captionVisual.highlightColor
                  } else if (isActive && captionVisual.emphasis !== 'none') {
                    wordStyle.color = captionVisual.highlightColor
                    if (captionVisual.emphasis === 'underline_active') {
                      wordStyle.textDecoration = `underline ${captionVisual.highlightColor} 0.12em`
                      wordStyle.textUnderlineOffset = '0.14em'
                    }
                    if (captionVisual.emphasis === 'scale_active') {
                      wordStyle.display = 'inline-block'
                      wordStyle.transform = `scale(${captionVisual.emphasisScale})`
                    }
                  }
                  if (animationId === 'kinetik' && isActive) {
                    wordStyle.color = captionVisual.highlightColor
                  }
                  return (
                    <span key={`${word.start}-${index}`} style={wordStyle}>
                      {index > 0 ? ' ' : ''}{word.word}
                    </span>
                  )
                })}
                </span>
                {animationId === 'underline-grow' && (
                  <span
                    className="one-sheet-caption-underline"
                    aria-hidden="true"
                    style={{ width: `${motion.underline * 100}%` }}
                  />
                )}
              </div>
              )
            })()}
            <div className="one-sheet-safe-zone" data-testid="preview-safe-zone" aria-hidden="true">
              <span className="one-sheet-safe-top" />
              <span className="one-sheet-safe-rail" />
              <span className="one-sheet-safe-basket"><em>zona keranjang</em></span>
            </div>
            </div>
          </div>
          {voiceSrc && <audio ref={voiceRef} src={voiceSrc} preload="metadata" />}
          {musicSrc && <audio ref={musicRef} src={musicSrc} preload="metadata" />}
          <audio ref={nativeClipRef} preload="metadata" />
          <div className="one-sheet-transport">
            <button type="button" title="Ke awal (Home)" onClick={() => seek(0)}>
              <SkipBack size={18} />
            </button>
            <button
              type="button"
              title={playing ? 'Jeda (Spasi/K)' : 'Putar (Spasi/K)'}
              data-testid="transport-play"
              onClick={togglePlay}
            >
              {playing ? <Pause size={20} /> : <Play size={20} />}
            </button>
            <button type="button" title="Berhenti" onClick={() => stopPlayback(0)}>
              <Square size={16} />
            </button>
            <button type="button" title="Ke akhir (End)" onClick={() => seek(total)}>
              <SkipForward size={18} />
            </button>
            <span ref={clockRef} className="one-sheet-clock" data-testid="playhead-time">
              {formatScrubTime(project.playheadSeconds)} / {formatClock(total)}
            </span>
          </div>
        </section>

        <aside className="one-sheet-panels" data-testid="settings-panel">
          <div className="one-sheet-settings-tabs" role="tablist" aria-label="Pengaturan">
            {([
              ['video', 'Video'], ['audio', 'Audio'],
              ['caption', 'Caption'], ['transkrip', 'Transkrip'],
            ] as const).map(([id, label]) => (
              <button
                key={id} type="button" role="tab"
                aria-selected={settingsTab === id}
                className={settingsTab === id ? 'active' : ''}
                data-testid={`panel-${id}-toggle`}
                onClick={() => setSettingsTab(id)}
              >
                {label}
              </button>
            ))}
          </div>

          {settingsTab === 'video' && (
          <section className="one-sheet-panel" data-testid="video-settings">
            <div className="one-sheet-panel-body">
              {selectedSegment ? (
                <>
                  <div className="one-sheet-adjust-section">
                    <div className="one-sheet-adjust-title">
                      <span>Transform</span>
                      <button type="button" title="Reset transform" onClick={() => resetVideoAdjust({ scaleXPercent: 100, scaleYPercent: 100, uniformScale: true, positionXPercent: 0, positionYPercent: 0, rotationDegrees: 0, flipHorizontal: false, flipVertical: false })}>
                        <RotateCcw size={14} />
                      </button>
                    </div>
                    <p className="one-sheet-hint" data-testid="video-segment-info">
                      Klip terpilih: {selectedSegment.sourceName} · {formatClock(selectedSegment.startSeconds)}–{formatClock(selectedSegment.endSeconds)}
                    </p>
                    <AdjustSlider label="Skala" unit="%" min={10} max={300} value={videoAdjust.scaleXPercent} testId="video-scale-x" onStart={pushHistory} onChange={(v) => editVideoAdjust({ scaleXPercent: v })} />
                    {!videoAdjust.uniformScale && (
                      <AdjustSlider label="Skala Y" unit="%" min={10} max={300} value={videoAdjust.scaleYPercent} testId="video-scale-y" onStart={pushHistory} onChange={(v) => editVideoAdjust({ scaleYPercent: v })} />
                    )}
                    <label className="one-sheet-check">
                      <input type="checkbox" data-testid="video-uniform-scale" checked={videoAdjust.uniformScale} onChange={(e) => { pushHistory(); editVideoAdjust({ uniformScale: e.target.checked }) }} />
                      Skala seragam
                    </label>
                    <AdjustSlider label="Posisi X" unit="%" min={-50} max={50} value={videoAdjust.positionXPercent} testId="video-position-x" onStart={pushHistory} onChange={(v) => editVideoAdjust({ positionXPercent: v })} />
                    <AdjustSlider label="Posisi Y" unit="%" min={-50} max={50} value={videoAdjust.positionYPercent} testId="video-position-y" onStart={pushHistory} onChange={(v) => editVideoAdjust({ positionYPercent: v })} />
                    <AdjustSlider label="Rotasi" unit="°" min={-180} max={180} value={videoAdjust.rotationDegrees} testId="video-rotation" onStart={pushHistory} onChange={(v) => editVideoAdjust({ rotationDegrees: v })} />
                    <div className="one-sheet-row">
                      <button type="button" className={videoAdjust.flipHorizontal ? 'one-sheet-chip active' : 'one-sheet-chip'} data-testid="video-flip-horizontal" title="Cermin kiri-kanan" onClick={() => { pushHistory(); editVideoAdjust({ flipHorizontal: !videoAdjust.flipHorizontal }) }}>
                        <FlipHorizontal2 size={15} /> Cermin
                      </button>
                      <button type="button" className={videoAdjust.flipVertical ? 'one-sheet-chip active' : 'one-sheet-chip'} data-testid="video-flip-vertical" title="Balik atas-bawah" onClick={() => { pushHistory(); editVideoAdjust({ flipVertical: !videoAdjust.flipVertical }) }}>
                        <FlipVertical2 size={15} /> Balik
                      </button>
                      <button type="button" className="one-sheet-chip" title="Putar 90 derajat" onClick={() => { pushHistory(); editVideoAdjust({ rotationDegrees: videoAdjust.rotationDegrees >= 180 ? -90 : videoAdjust.rotationDegrees + 90 }) }}>
                        90°
                      </button>
                    </div>
                    <div className="one-sheet-align-row" aria-label="Rata posisi">
                      <button type="button" title="Rata kiri" onClick={() => { pushHistory(); editVideoAdjust({ positionXPercent: -25 }) }}>⇤</button>
                      <button type="button" title="Tengah mendatar" onClick={() => { pushHistory(); editVideoAdjust({ positionXPercent: 0 }) }}>↔</button>
                      <button type="button" title="Rata kanan" onClick={() => { pushHistory(); editVideoAdjust({ positionXPercent: 25 }) }}>⇥</button>
                      <button type="button" title="Rata atas" onClick={() => { pushHistory(); editVideoAdjust({ positionYPercent: -25 }) }}>⤒</button>
                      <button type="button" title="Tengah tegak" onClick={() => { pushHistory(); editVideoAdjust({ positionYPercent: 0 }) }}>↕</button>
                      <button type="button" title="Rata bawah" onClick={() => { pushHistory(); editVideoAdjust({ positionYPercent: 25 }) }}>⤓</button>
                    </div>
                  </div>

                  <div className="one-sheet-adjust-section">
                    <div className="one-sheet-adjust-title">
                      <span>Potong gambar</span>
                      <button type="button" title="Reset potong gambar" onClick={() => resetVideoAdjust({ cropLeftPercent: 0, cropRightPercent: 0, cropTopPercent: 0, cropBottomPercent: 0 })}>
                        <RotateCcw size={14} />
                      </button>
                    </div>
                    <AdjustSlider label="Kiri" unit="%" min={0} max={45} value={videoAdjust.cropLeftPercent} testId="video-crop-left" onStart={pushHistory} onChange={(v) => editVideoAdjust({ cropLeftPercent: v })} />
                    <AdjustSlider label="Kanan" unit="%" min={0} max={45} value={videoAdjust.cropRightPercent} testId="video-crop-right" onStart={pushHistory} onChange={(v) => editVideoAdjust({ cropRightPercent: v })} />
                    <AdjustSlider label="Atas" unit="%" min={0} max={45} value={videoAdjust.cropTopPercent} testId="video-crop-top" onStart={pushHistory} onChange={(v) => editVideoAdjust({ cropTopPercent: v })} />
                    <AdjustSlider label="Bawah" unit="%" min={0} max={45} value={videoAdjust.cropBottomPercent} testId="video-crop-bottom" onStart={pushHistory} onChange={(v) => editVideoAdjust({ cropBottomPercent: v })} />
                  </div>

                  <div className="one-sheet-adjust-section">
                    <div className="one-sheet-adjust-title">
                      <span>Kecepatan</span>
                      <button type="button" title="Reset kecepatan" onClick={() => { pushHistory(); editSelectedSegment({ speed: 1 }) }}>
                        <RotateCcw size={14} />
                      </button>
                    </div>
                    <AdjustSlider label="Kecepatan" unit="×" min={0.25} max={4} step={0.05} value={selectedSegment.speed} testId="video-speed" onStart={pushHistory} onChange={(v) => editSelectedSegment({ speed: Math.min(4, Math.max(0.25, v || 1)) })} />
                    <div className="one-sheet-row">
                      {[0.5, 1, 1.5, 2].map((speed) => (
                        <button key={speed} type="button" className={selectedSegment.speed === speed ? 'one-sheet-chip active' : 'one-sheet-chip'} onClick={() => { pushHistory(); editSelectedSegment({ speed }) }}>
                          {String(speed).replace('.', ',')}×
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="one-sheet-adjust-section">
                    <div className="one-sheet-adjust-title">
                      <span>Sesuaikan</span>
                      <button type="button" title="Reset sesuaikan" onClick={() => resetVideoAdjust({ brightness: 0, contrast: 0, saturation: 0, sharpness: 0 })}>
                        <RotateCcw size={14} />
                      </button>
                    </div>
                    <AdjustSlider label="Kecerahan" min={-100} max={100} value={videoAdjust.brightness} testId="video-brightness" onStart={pushHistory} onChange={(v) => editVideoAdjust({ brightness: v })} />
                    <AdjustSlider label="Kontras" min={-100} max={100} value={videoAdjust.contrast} testId="video-contrast" onStart={pushHistory} onChange={(v) => editVideoAdjust({ contrast: v })} />
                    <AdjustSlider label="Saturasi" min={-100} max={100} value={videoAdjust.saturation} testId="video-saturation" onStart={pushHistory} onChange={(v) => editVideoAdjust({ saturation: v })} />
                    <AdjustSlider label="Ketajaman" min={-100} max={100} value={videoAdjust.sharpness} testId="video-sharpness" onStart={pushHistory} onChange={(v) => editVideoAdjust({ sharpness: v })} />
                  </div>
                </>
              ) : (
                <p className="one-sheet-hint">Belum ada video. Impor dari panel Bahan di kiri.</p>
              )}
            </div>
          </section>
          )}

          {settingsTab === 'audio' && (
          <section className="one-sheet-panel" data-testid="audio-settings">
              <div className="one-sheet-panel-body">
                <div className="one-sheet-adjust-section">
                  <div className="one-sheet-adjust-title"><span>Muat suara</span></div>
                  <div className="one-sheet-row">
                    <button
                      type="button" className="button" data-testid="load-voiceover"
                      onClick={() => void pickVoiceOver()} disabled={busy !== ''}
                    >
                      <FileAudio size={15} /> {busy === 'voiceover' ? 'Memuat…' : 'Muat Voice Over'}
                    </button>
                    <button
                      type="button" className="button" data-testid="load-music"
                      onClick={() => void pickMusic()} disabled={busy !== ''}
                    >
                      <Music size={15} /> {busy === 'musik' ? 'Memuat…' : 'Muat Musik'}
                    </button>
                  </div>
                  <p className="one-sheet-hint">
                    Semua yang berhubungan sama suara ada di tab ini: voice over,
                    suara bawaan video, musik, buang hening, preset, dan edit waveform.
                  </p>
                </div>

                <div className="one-sheet-adjust-section" data-testid="native-audio-settings">
                  <div className="one-sheet-adjust-title"><span>Suara bawaan video</span></div>
                  <label className="one-sheet-check">
                    <input
                      type="checkbox" data-testid="native-muted"
                      checked={project.nativeAudio.muted}
                      onChange={(e) => edit({
                        nativeAudio: { ...project.nativeAudio, muted: e.target.checked },
                      })}
                    />
                    Bisukan suara bawaan video
                  </label>
                  <label className="one-sheet-field">
                    Volume suara bawaan {Math.round(project.nativeAudio.volume * 100)}%
                    <input
                      type="range" min={0} max={1} step={0.05}
                      data-testid="native-volume"
                      value={project.nativeAudio.volume}
                      disabled={project.nativeAudio.muted}
                      onChange={(e) => edit({
                        nativeAudio: { ...project.nativeAudio, volume: Number(e.target.value) },
                      })}
                    />
                  </label>
                  <p className="one-sheet-hint">
                    Lane-nya tetap tampil di timeline; bisu dan volumenya diatur dari tab Audio ini.
                  </p>
                </div>

                <div className="one-sheet-adjust-section" data-testid="voiceover-settings">
                  <div className="one-sheet-adjust-title"><span>Voice Over</span></div>
                {vo && voPlan ? (
                  <>
                    <p className="one-sheet-hint" title={vo.sourceName}>
                      {vo.sourceName} · {formatClock(vo.sourceDuration)}
                    </p>
                    <div className="one-sheet-row" role="tablist" aria-label="Mode edit voice over">
                      {(['otomatis', 'manual'] as const).map((mode) => (
                        <button
                          key={mode} type="button" role="tab"
                          aria-selected={vo.mode === mode}
                          data-testid={`vo-mode-${mode}`}
                          className={vo.mode === mode ? 'one-sheet-chip active' : 'one-sheet-chip'}
                          onClick={() => editVoiceOver({ mode })}
                        >
                          {mode === 'otomatis' ? 'Otomatis' : 'Manual'}
                        </button>
                      ))}
                    </div>

                    {(() => {
                      const waveDuration = vo.mode === 'manual'
                        ? Math.max(0.01, clipsDuration(vo.manualClips))
                        : Math.max(0.01, voiceOverWorkingSeconds(vo))
                      const waveBars = voPanelBars
                      const speed = vo.placement.speed > 0 ? vo.placement.speed : 1
                      const range = project.selection.kind === 'voiceover'
                        ? project.selection.range : null
                      const selStart = range
                        ? (range.start - vo.placement.startAtSeconds) * speed : null
                      const selEnd = range
                        ? (range.end - vo.placement.startAtSeconds) * speed : null
                      const secondsAt = (event: React.PointerEvent<HTMLDivElement>) => {
                        const rect = event.currentTarget.getBoundingClientRect()
                        const ratio = rect.width > 0
                          ? Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width))
                          : 0
                        return ratio * waveDuration
                      }
                      const setRange = (a: number, b: number) => {
                        const start = Math.min(a, b)
                        const end = Math.max(a, b)
                        edit({
                          selection: {
                            kind: 'voiceover', id: null,
                            range: end - start > 0.03
                              ? {
                                  start: vo.placement.startAtSeconds + start / speed,
                                  end: vo.placement.startAtSeconds + end / speed,
                                }
                              : null,
                          },
                        })
                      }
                      return (
                        <>
                          <div
                            className="one-sheet-audio-wave"
                            data-testid="vo-waveform"
                            role="slider"
                            aria-label="Waveform voice over, seret untuk memilih bagian"
                            onPointerDown={(event) => {
                              const at = secondsAt(event)
                              waveAnchorRef.current = at
                              event.currentTarget.setPointerCapture(event.pointerId)
                              if (vo.mode === 'manual') setRange(at, at)
                              else seek(vo.placement.startAtSeconds + at / speed)
                            }}
                            onPointerMove={(event) => {
                              if (vo.mode !== 'manual' || waveAnchorRef.current === null) return
                              if (event.buttons === 0) return
                              setRange(waveAnchorRef.current, secondsAt(event))
                            }}
                            onPointerUp={() => { waveAnchorRef.current = null }}
                          >
                            <FilledWave style={waveStyle} peaks={waveBars} />
                            {vo.mode === 'otomatis' && vo.silence.removeSilence
                              && silences.map((silence, i) => (
                                <span
                                  key={i} className="one-sheet-silence"
                                  style={{
                                    left: `${(silence.start / waveDuration) * 100}%`,
                                    width: `${((silence.end - silence.start) / waveDuration) * 100}%`,
                                  }}
                                />
                              ))}
                            {selStart !== null && selEnd !== null && selEnd > selStart && (
                              <span
                                className="one-sheet-wave-selection"
                                data-testid="vo-wave-selection"
                                style={{
                                  left: `${(selStart / waveDuration) * 100}%`,
                                  width: `${((selEnd - selStart) / waveDuration) * 100}%`,
                                }}
                              />
                            )}
                          </div>
                          <p className="one-sheet-hint">
                            {vo.mode === 'manual'
                              ? 'Seret di waveform untuk memilih bagian, lalu hapus bagian terpilih.'
                              : 'Blok merah = hening yang akan dibuang. Klik waveform untuk lompat.'}
                          </p>
                        </>
                      )
                    })()}

                    {vo.mode === 'otomatis' && (
                      <>
                        <label className="one-sheet-check">
                          <input
                            type="checkbox"
                            data-testid="remove-silence"
                            checked={vo.silence.removeSilence}
                            onChange={(e) => editVoiceOver({
                              silence: { ...vo.silence, removeSilence: e.target.checked },
                            })}
                          />
                          Buang hening otomatis
                        </label>
                        <label className="one-sheet-field">
                          Kepekaan hening {vo.silence.sensitivity}
                          <input
                            type="range" min={0} max={100} step={1}
                            data-testid="silence-sensitivity"
                            value={vo.silence.sensitivity}
                            onChange={(e) => editVoiceOver({
                              silence: { ...vo.silence, sensitivity: Number(e.target.value) },
                            })}
                          />
                        </label>
                      </>
                    )}
                    <div className="one-sheet-row">
                      {CLEAN_PRESETS.map((preset) => (
                        <button
                          key={preset.id} type="button"
                          data-testid={`clean-preset-${preset.id}`}
                          className={vo.clean.presetId === preset.id ? 'one-sheet-chip active' : 'one-sheet-chip'}
                          onClick={() => editVoiceOver({
                            clean: { ...vo.clean, ...preset.apply, presetId: preset.id },
                          })}
                        >
                          {preset.name}
                        </button>
                      ))}
                    </div>
                    <p className="one-sheet-hint" data-testid="vo-plan">
                      Hasil edit {formatClock(voPlan.editedSeconds)}
                      {voPlan.removedSilenceSeconds > 0.05
                        ? ` · hening terbuang ${voPlan.removedSilenceSeconds.toFixed(1)} dtk`
                        : ''}
                      {vo.clean.mastering ? ` · mastering ${vo.clean.targetLufs} LUFS` : ''}
                      {' '}· mulai {formatClock(vo.placement.startAtSeconds)}
                    </p>
                    <label className="one-sheet-field">
                      Volume voice over {Math.round(vo.placement.volume * 100)}%
                      <input
                        type="range" min={0} max={1.5} step={0.05}
                        data-testid="vo-volume"
                        value={vo.placement.volume}
                        onChange={(e) => editVoiceOver({
                          placement: { ...vo.placement, volume: Number(e.target.value) },
                        })}
                      />
                    </label>
                    {vo.mode === 'manual' && (
                      <button
                        type="button" className="button" data-testid="vo-delete-selection"
                        disabled={!project.selection.range}
                        onClick={() => {
                          const range = project.selection.range
                          if (!range) return
                          pushHistory()
                          const start = (range.start - vo.placement.startAtSeconds) * vo.placement.speed
                          const end = (range.end - vo.placement.startAtSeconds) * vo.placement.speed
                          edit({
                            voiceOver: {
                              ...vo,
                              manualClips: deleteClipsRange(vo.manualClips, start, end),
                            },
                            selection: { kind: 'voiceover', id: null, range: null },
                          })
                        }}
                      >
                        <Trash2 size={15} /> Hapus bagian terpilih
                      </button>
                    )}
                  </>
                ) : (
                  <p className="one-sheet-hint">
                    Belum ada voice over. Muat dari tombol Muat Voice Over di atas;
                    buang hening, preset bersih, dan edit waveform dikerjakan di sini.
                  </p>
                )}
                </div>

                <div className="one-sheet-adjust-section" data-testid="music-settings">
                  <div className="one-sheet-adjust-title"><span>Musik</span></div>
                  {project.musicClips.length > 0 ? (
                    project.musicClips.map((clip) => (
                      <label key={clip.id} className="one-sheet-field">
                        {clip.sourceName} · volume {Math.round(clip.volume * 100)}%
                        <input
                          type="range" min={0} max={1} step={0.01}
                          data-testid={`music-volume-${clip.id}`}
                          value={clip.volume}
                          onChange={(e) => edit({
                            musicClips: project.musicClips.map((item) =>
                              item.id === clip.id
                                ? { ...item, volume: Number(e.target.value) }
                                : item),
                          })}
                        />
                      </label>
                    ))
                  ) : (
                    <p className="one-sheet-hint">
                      Belum ada musik. Muat dari tombol Muat Musik di atas,
                      volumenya diatur di sini.
                    </p>
                  )}
                </div>
              </div>
          </section>
          )}
          {settingsTab === 'caption' && (
          <section className="one-sheet-panel">
              <div className="one-sheet-panel-body">
                <button
                  type="button" className="button" data-testid="transcribe"
                  onClick={() => void handleTranscribe()}
                  disabled={busy !== '' || (project.videoSegments.length === 0 && !vo)}
                >
                  <WandSparkles size={15} />
                  {busy === 'transkrip' ? 'Transkrip…' : 'Transkrip Otomatis'}
                </button>
                <label className="one-sheet-check">
                  <input
                    type="checkbox" checked={project.captionStyle.useCaption}
                    onChange={(e) => edit({
                      captionStyle: { ...project.captionStyle, useCaption: e.target.checked },
                    })}
                  />
                  Bakar caption ke hasil render
                </label>
                <div className="one-sheet-field">
                  <span>
                    Kata per caption: {project.captionStyle.wordsPerCaption} kata
                  </span>
                  <div
                    className="one-sheet-caption-words"
                    role="group" aria-label="Jumlah kata per caption"
                    data-testid="caption-words"
                  >
                    {[1, 2, 3, 4, 5, 6, 7].map((count) => (
                      <button
                        key={count} type="button"
                        data-testid={`caption-words-${count}`}
                        aria-pressed={project.captionStyle.wordsPerCaption === count}
                        className={project.captionStyle.wordsPerCaption === count
                          ? 'active' : ''}
                        onClick={() => updateCaptionStyle({ wordsPerCaption: count })}
                      >
                        {count}
                      </button>
                    ))}
                  </div>
                  <small className="one-sheet-hint">
                    Preview, blok timeline, dan hasil render langsung
                    terpecah {project.captionStyle.wordsPerCaption} kata.
                  </small>
                </div>
                <label className="one-sheet-field">
                  Ukuran teks {project.captionStyle.scalePercent}%
                  <input
                    type="range" min={50} max={140} step={5}
                    value={project.captionStyle.scalePercent}
                    data-testid="caption-scale"
                    onChange={(e) => updateCaptionStyle({
                      scalePercent: Number(e.target.value),
                    })}
                  />
                </label>
                <label className="one-sheet-field">
                  Posisi vertikal {project.captionStyle.yPercent}%
                  <input
                    type="range" min={15} max={62} step={1}
                    value={project.captionStyle.yPercent}
                    data-testid="caption-y"
                    onChange={(e) => updateCaptionStyle({
                      yPercent: Number(e.target.value),
                    })}
                  />
                </label>
                <label className="one-sheet-field">
                  Posisi horizontal {project.captionStyle.xPercent}%
                  <input
                    type="range" min={20} max={80} step={1}
                    value={project.captionStyle.xPercent}
                    data-testid="caption-x"
                    onChange={(e) => updateCaptionStyle({
                      xPercent: Number(e.target.value),
                    })}
                  />
                </label>
                <div className="one-sheet-field">
                  <span>Perataan teks</span>
                  <div className="one-sheet-caption-words" role="group" aria-label="Perataan caption">
                    {(['kiri', 'tengah', 'kanan'] as CaptionAlign[]).map((align) => (
                      <button
                        key={align} type="button"
                        data-testid={`caption-align-${align}`}
                        aria-pressed={project.captionStyle.align === align}
                        className={project.captionStyle.align === align ? 'active' : ''}
                        onClick={() => updateCaptionStyle({ align })}
                      >
                        {align}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="one-sheet-field">
                  <span>Model caption</span>
                  <CaptionModelGrid
                    presets={captionPresets}
                    selectedId={project.captionStyle.presetId}
                    onSelect={selectCaptionPreset}
                  />
                </div>
                <div className="one-sheet-row">
                  <label className="one-sheet-check">
                    <input
                      type="checkbox" checked={project.captionStyle.useModel}
                      onChange={(e) => edit({
                        captionStyle: { ...project.captionStyle, useModel: e.target.checked },
                      })}
                    />
                    Model
                  </label>
                  <label className="one-sheet-check">
                    <input
                      type="checkbox" checked={project.captionStyle.useAnimation}
                      onChange={(e) => edit({
                        captionStyle: { ...project.captionStyle, useAnimation: e.target.checked },
                      })}
                    />
                    Animasi
                  </label>
                  <select
                    value={project.captionStyle.animationId}
                    onChange={(e) => edit({
                      captionStyle: { ...project.captionStyle, animationId: e.target.value },
                    })}
                  >
                    {animations.map((animation) => (
                      <option key={animation.id} value={animation.id}>{animation.name}</option>
                    ))}
                  </select>
                </div>
                <label className="one-sheet-field">
                  Animasi kotak
                  <select
                    value={project.captionStyle.boxAnimationId}
                    data-testid="caption-box-animation"
                    onChange={(e) => edit({
                      captionStyle: { ...project.captionStyle, boxAnimationId: e.target.value },
                    })}
                  >
                    {BOX_ANIMATIONS.map((box) => (
                      <option key={box.id} value={box.id}>{box.name}</option>
                    ))}
                  </select>
                </label>
                <p className="one-sheet-hint">
                  Posisi dibatasi 62% supaya caption selesai di atas
                  zona keranjang 65% dan tidak menutup produk.
                </p>
              </div>
          </section>
          )}

          {settingsTab === 'transkrip' && (
          <section className="one-sheet-panel">
              <div className="one-sheet-transcript">
                <p className="one-sheet-hint">
                  Klik teks untuk edit manual. Simpan akan mengubah caption
                  di preview, timeline, dan hasil render.
                </p>
                {project.transcript.length === 0 && (
                  <p className="one-sheet-hint">
                    Belum ada transkrip. Klik Transkrip Otomatis di panel Caption.
                  </p>
                )}
                {project.transcript.map((line) => {
                  const editing = transcriptDraft?.id === line.id
                  return (
                  <div
                    key={line.id}
                    className={activeLine?.id === line.id ? 'one-sheet-line active' : 'one-sheet-line'}
                    data-testid={`caption-line-${line.id}`}
                  >
                    <button
                      type="button"
                      className="one-sheet-line-time"
                      title="Pindah playhead ke baris ini"
                      onClick={() => seek(line.start)}
                    >
                      {formatClock(line.start)}
                    </button>
                    <div className="one-sheet-line-editor">
                      <textarea
                        aria-label={`Edit transkrip ${formatClock(line.start)}`}
                        data-testid={`transcript-edit-${line.id}`}
                        rows={editing ? 3 : 2}
                        value={editing ? transcriptDraft.text : line.text}
                        onFocus={() => {
                          seek(line.start)
                          setTranscriptDraft({ id: line.id, text: line.text })
                        }}
                        onChange={(event) => setTranscriptDraft({
                          id: line.id, text: event.target.value,
                        })}
                        onKeyDown={(event) => {
                          if (event.key === 'Escape') setTranscriptDraft(null)
                          if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
                            event.currentTarget.blur()
                          }
                        }}
                        onBlur={() => {
                          if (!editing) return
                          const text = transcriptDraft.text.trim()
                          if (text && text !== line.text) {
                            edit({
                              transcript: project.transcript.map((item) => (
                                item.id === line.id
                                  ? withCorrectedText(item, text)
                                  : item
                              )),
                            })
                          }
                          setTranscriptDraft(null)
                        }}
                      />
                      {editing && (
                        <div className="one-sheet-line-actions">
                          <button
                            type="button"
                            className="button primary"
                            onMouseDown={(event) => event.preventDefault()}
                            onClick={() => {
                              const text = transcriptDraft.text.trim()
                              if (text && text !== line.text) {
                                edit({
                                  transcript: project.transcript.map((item) => (
                                    item.id === line.id
                                      ? withCorrectedText(item, text)
                                      : item
                                  )),
                                })
                              }
                              setTranscriptDraft(null)
                            }}
                          >
                            Simpan
                          </button>
                          <button
                            type="button"
                            className="button"
                            onMouseDown={(event) => event.preventDefault()}
                            onClick={() => setTranscriptDraft(null)}
                          >
                            Batal
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                  )
                })}
              </div>
          </section>
          )}
        </aside>
      </div>

      <div
        className="one-sheet-timeline-divider"
        data-testid="timeline-divider"
        role="slider"
        tabIndex={0}
        aria-label="Tinggi timeline, seret naik atau turun"
        aria-valuemin={Math.round(TIMELINE_SCALE_MIN * 100)}
        aria-valuemax={Math.round(TIMELINE_SCALE_MAX * 100)}
        aria-valuenow={Math.round(timelineScale * 100)}
        title="Seret naik/turun: tinggi timeline (dobel klik = ukuran awal)"
        onPointerDown={startTimelineResize}
        onDoubleClick={() => applyTimelineScale(TIMELINE_SCALE_DEFAULT, true)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowUp') {
            event.preventDefault()
            applyTimelineScale(timelineScale + 0.1, true)
          }
          if (event.key === 'ArrowDown') {
            event.preventDefault()
            applyTimelineScale(timelineScale - 0.1, true)
          }
        }}
      >
        <span className="one-sheet-divider-grip" aria-hidden="true" />
      </div>

      <section className="one-sheet-lanes" data-testid="lanes">
        <div className="one-sheet-timeline-tools">
          <span className="one-sheet-sequence" data-testid="sequence-name">
            Sequence: {project.title || 'Tanpa judul'}
            <strong ref={sequenceTimeRef} data-testid="sequence-timecode">
              {formatTimecode(project.playheadSeconds)}
            </strong>
          </span>
          <button type="button" title="Potong klip terpilih di playhead (S)" data-testid="tl-cut" onClick={cutAtPlayhead}>
            <Scissors size={16} />
          </button>
          <button type="button" title="Hapus klip terpilih (Delete)" data-testid="tl-delete" onClick={deleteSelected} disabled={effectiveSelectedKeys.length === 0}>
            <Trash2 size={16} />
          </button>
          <button type="button" title="Duplikat klip terpilih (Ctrl+D)" data-testid="tl-duplicate" onClick={duplicateSelected} disabled={effectiveSelectedKeys.length === 0}>
            <Copy size={16} />
          </button>
          {effectiveSelectedKeys.length > 0 && (
            <span className="one-sheet-selection-count" data-testid="selection-count">
              Terpilih: {effectiveSelectedKeys.length}
            </span>
          )}
          <span className="one-sheet-tools-sep" />
          <button type="button" title="Urungkan (Ctrl+Z)" data-testid="tl-undo" onClick={undo} disabled={history.length === 0}>
            <Undo2 size={16} />
          </button>
          <button type="button" title="Ulangi (Ctrl+Y)" data-testid="tl-redo" onClick={redo} disabled={future.length === 0}>
            <Redo2 size={16} />
          </button>
          <span className="one-sheet-tools-sep" />
          <button
            type="button"
            title={snapping ? 'Snapping nyala: playhead/tepi klip nempel ke tepi lain' : 'Snapping mati'}
            data-testid="tl-snapping"
            aria-pressed={snapping}
            className={snapping ? 'active' : ''}
            onClick={() => setSnapping((value) => !value)}
          >
            <Magnet size={16} />
          </button>
          <button type="button" title="Zoom keluar (-)" data-testid="tl-zoom-out" onClick={() => setZoom(zoom / 1.5, project.playheadSeconds)}>
            <Minus size={16} />
          </button>
          <input
            type="range" min={1} max={40} step={0.5} value={zoom}
            data-testid="tl-zoom-slider" aria-label="Zoom timeline"
            onChange={(event) => setZoom(Number(event.target.value), project.playheadSeconds)}
          />
          <button type="button" title="Zoom masuk (+ / Ctrl+scroll di timeline)" data-testid="tl-zoom-in" onClick={() => setZoom(zoom * 1.5, project.playheadSeconds)}>
            <Plus size={16} />
          </button>
          <span className="one-sheet-zoom-label" data-testid="zoom-label">
            {zoom.toFixed(1)}x{viewDuration > 0 ? ` · terlihat ${formatClock(viewDuration)}` : ''}
          </span>
          <button type="button" title="Pas layar (0)" data-testid="tl-fit" onClick={fitTimeline}>
            <Maximize2 size={16} />
          </button>
          <span className="one-sheet-tools-sep" />
          <label className="one-sheet-wave-style" title="Gaya waveform semua lane audio dan panel Audio">
            Waveform
            <select
              data-testid="wave-style" aria-label="Gaya waveform" value={waveStyle}
              onChange={(event) => chooseWaveStyle(event.target.value as WaveformStyle)}
            >
              {WAVE_STYLES.map((item) => (
                <option key={item.id} value={item.id} title={item.title}>{item.label}</option>
              ))}
            </select>
          </label>
        </div>

        <div className="one-sheet-timeline premiere" data-tool={tool}>
          <div className="one-sheet-tools-col" role="toolbar" aria-label="Alat timeline">
            <span className="one-sheet-tools-spacer" />
            <button type="button" title="Selection (V): pilih klip" data-testid="tool-selection" aria-pressed={tool === 'selection'} className={tool === 'selection' ? 'active' : ''} onClick={() => setTool('selection')}>
              <MousePointer2 size={15} />
            </button>
            <button type="button" title="Razor (C): klik klip video/audio/caption untuk memotong di titik itu" data-testid="tool-blade" aria-pressed={tool === 'blade'} className={tool === 'blade' ? 'active' : ''} onClick={() => setTool('blade')}>
              <Scissors size={15} />
            </button>
            <button type="button" title="Trim (T): seret tepi klip video/audio/caption" data-testid="tool-trim" aria-pressed={tool === 'trim'} className={tool === 'trim' ? 'active' : ''} onClick={() => setTool('trim')}>
              <Square size={15} />
            </button>
            <button type="button" title="Hand (H): seret untuk menggeser timeline" data-testid="tool-hand" aria-pressed={tool === 'hand'} className={tool === 'hand' ? 'active' : ''} onClick={() => setTool('hand')}>
              <Hand size={15} />
            </button>
            <button type="button" title="Zoom (Z): klik perbesar, Alt+klik perkecil" data-testid="tool-zoom" aria-pressed={tool === 'zoom'} className={tool === 'zoom' ? 'active' : ''} onClick={() => setTool('zoom')}>
              <ZoomIn size={15} />
            </button>
          </div>

          <div className="one-sheet-headers">
            <span className="one-sheet-header ruler" />
            {TRACK_ORDER.map((track) => {
              const state = tracks[track.id]
              return (
                <div
                  key={track.id}
                  className={`one-sheet-header ${track.id}${state.locked ? ' locked' : ''}`}
                  data-testid={`track-header-${track.id}`}
                >
                  <strong>{track.code}</strong>
                  <span className="one-sheet-header-name">{track.name}</span>
                  <span className="one-sheet-header-buttons">
                    <button
                      type="button"
                      title={state.locked ? `Buka kunci jalur ${track.code}` : `Kunci jalur ${track.code}`}
                      data-testid={`track-lock-${track.id}`}
                      aria-pressed={state.locked}
                      className={state.locked ? 'active' : ''}
                      onClick={() => toggleTrack(track.id, 'locked')}
                    >
                      {state.locked ? <Lock size={12} /> : <LockOpen size={12} />}
                    </button>
                    {track.kind === 'video' ? (
                      <button
                        type="button"
                        title={state.hidden ? `Tampilkan jalur ${track.code}` : `Sembunyikan jalur ${track.code}`}
                        data-testid={`track-eye-${track.id}`}
                        aria-pressed={state.hidden}
                        className={state.hidden ? 'active' : ''}
                        onClick={() => toggleTrack(track.id, 'hidden')}
                      >
                        {state.hidden ? <EyeOff size={13} /> : <Eye size={13} />}
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          title={state.muted ? `Bunyikan jalur ${track.code}` : `Bisu jalur ${track.code} (Mute)`}
                          data-testid={`track-mute-${track.id}`}
                          aria-pressed={state.muted}
                          className={state.muted ? 'active mute' : ''}
                          onClick={() => toggleTrack(track.id, 'muted')}
                        >
                          M
                        </button>
                        <button
                          type="button"
                          title={state.solo ? `Matikan solo jalur ${track.code}` : `Solo jalur ${track.code}: hanya jalur ini yang bunyi`}
                          data-testid={`track-solo-${track.id}`}
                          aria-pressed={state.solo}
                          className={state.solo ? 'active solo' : ''}
                          onClick={() => toggleTrack(track.id, 'solo')}
                        >
                          S
                        </button>
                      </>
                    )}
                  </span>
                </div>
              )
            })}
          </div>

          <div className="one-sheet-viewport-wrap">
            <div
              className="one-sheet-viewport"
              ref={timelineRef}
              data-testid="timeline-viewport"
              onScroll={(event) => setTimelineScroll(event.currentTarget.scrollLeft)}
            >
              <div
                className="one-sheet-inner"
                ref={timelineInnerRef}
                data-testid="timeline-inner"
                style={{ width: `${zoom * 100}%` }}
              >
                <div
                  className="one-sheet-ruler"
                  data-testid="timeline-ruler"
                  title="Klik atau seret untuk memindah playhead"
                  onPointerDown={beginScrub}
                  onPointerMove={moveScrub}
                  onPointerUp={endScrub}
                  onPointerCancel={endScrub}
                >
                  {rulerTicks.map((tick) => (
                    <span key={tick} className="one-sheet-tick" style={{ left: percent(tick) }}>
                      {formatTimecode(tick)}
                    </span>
                  ))}
                </div>

                <div
                  className={`one-sheet-track caption${tracks.caption.hidden ? ' track-hidden' : ''}${tracks.caption.locked ? ' track-locked' : ''}`}
                  data-testid="lane-caption" onPointerDown={laneSeek}
                >
                {captionTimelineBlocks.map(({ chunk, lineId, isFirst, isLast }) => (
                  <button
                    key={chunk.id} type="button"
                    className={`one-sheet-block caption${activeChunk?.id === chunk.id ? ' active' : ''}${isClipSelected('caption', lineId) ? ' selected' : ''}`}
                    data-testid={`caption-block-${chunk.id}`}
                    data-segment-id={lineId}
                    data-word-count={chunk.words.length}
                    title={chunk.text}
                    style={{
                      left: percent(chunk.start),
                      width: widthPercent(Math.max(0.05, chunk.end - chunk.start)),
                    }}
                    aria-pressed={isClipSelected('caption', lineId)}
                    onPointerDown={(event) => {
                      if (toolRef.current === 'hand' || toolRef.current === 'zoom' || toolRef.current === 'blade') return
                      event.stopPropagation()
                      const rect = event.currentTarget.getBoundingClientRect()
                      const ratio = rect.width > 0 ? Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)) : 0
                      selectClip('caption', lineId, event.shiftKey, chunk.start + ratio * (chunk.end - chunk.start))
                    }}
                  >
                    {chunk.text}
                    {isFirst && (
                      <span
                        className="one-sheet-trim-handle left"
                        data-testid={`caption-trim-left-${lineId}`}
                        title="Seret untuk trim awal caption"
                        onPointerDown={(event) => beginClipTrim(event, 'caption', lineId, 'left')}
                      />
                    )}
                    {isLast && (
                      <span
                        className="one-sheet-trim-handle right"
                        data-testid={`caption-trim-right-${lineId}`}
                        title="Seret untuk trim akhir caption"
                        onPointerDown={(event) => beginClipTrim(event, 'caption', lineId, 'right')}
                      />
                    )}
                  </button>
                ))}
                </div>

              <div
                className={`one-sheet-track video${tracks.video.hidden ? ' track-hidden' : ''}${tracks.video.locked ? ' track-locked' : ''}`}
                data-testid="lane-video" onPointerDown={laneSeek}
              >
                {project.videoSegments.map((segment, index) => {
                  const shown = timelineMedia[index]?.filmstrip ?? []
                  const frameSrc = (path: string) =>
                    path.startsWith('http') || path.startsWith('blob:') || path.startsWith('/')
                      ? path
                      : isTauri() ? convertFileSrc(path) : path
                  return (
                    <button
                      key={segment.id} type="button"
                      className={isClipSelected('video', segment.id) ? 'one-sheet-block video selected' : 'one-sheet-block video'}
                      style={{
                        left: percent(offsets[index]),
                        width: widthPercent(
                          (segment.endSeconds - segment.startSeconds) / segment.speed,
                        ),
                      }}
                      title={`${segment.sourceName} ${formatClock(segment.startSeconds)}–${formatClock(segment.endSeconds)}`}
                      data-testid={`video-clip-${index}`}
                      aria-pressed={isClipSelected('video', segment.id)}
                      onPointerDown={(event) => {
                        // Hand/Zoom ditangani lane di belakang klip.
                        if (toolRef.current === 'hand' || toolRef.current === 'zoom') return
                        event.stopPropagation()
                        const rect = event.currentTarget.getBoundingClientRect()
                        const ratio = rect.width > 0
                          ? Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width))
                          : 0
                        const clipSeconds = (segment.endSeconds - segment.startSeconds) / segment.speed
                        const time = offsets[index] + ratio * clipSeconds
                        if (toolRef.current === 'blade') {
                          bladeAt(snapTime(time))
                          return
                        }
                        selectClip('video', segment.id, event.shiftKey, time)
                      }}
                    >
                      <span className="one-sheet-filmstrip" aria-hidden="true">
                        {shown.length > 0
                          ? shown.map((path, i) => (
                              <img key={i} src={frameSrc(path)} alt="" draggable={false} loading="lazy" decoding="async" />
                            ))
                          : <span className="one-sheet-filmstrip-name">{segment.sourceName}</span>}
                      </span>
                      <em>{segment.sourceName}</em>
                      {(segment.speed !== 1
                        || JSON.stringify(normalizeVideoAdjust(segment.adjust))
                          !== JSON.stringify(DEFAULT_VIDEO_ADJUST)) && (
                        <span
                          className="one-sheet-fx-badge"
                          data-testid={`fx-badge-${index}`}
                          title="Klip ini punya efek/kecepatan. Klik untuk membuka tab Video."
                          onPointerDown={(event) => event.stopPropagation()}
                          onClick={(event) => {
                            event.stopPropagation()
                            selectClip('video', segment.id, false)
                            setSettingsTab('video')
                          }}
                        >
                          fx
                        </span>
                      )}
                      <span
                        className="one-sheet-trim-handle left"
                        data-testid={`trim-left-${index}`}
                        title="Seret untuk trim awal klip"
                        onPointerDown={(event) => beginTrim(event, index, 'left')}
                      />
                      <span
                        className="one-sheet-trim-handle right"
                        data-testid={`trim-right-${index}`}
                        title="Seret untuk trim akhir klip"
                        onPointerDown={(event) => beginTrim(event, index, 'right')}
                      />
                    </button>
                  )
                })}
                {project.videoSegments.length > 0 && (
                  <button
                    type="button"
                    className={cover ? 'one-sheet-cover-button active' : 'one-sheet-cover-button'}
                    data-testid="cover-button"
                    title="Cover klip pertama"
                    style={{ left: percent(offsets[0] ?? 0) }}
                    onPointerDown={(event) => event.stopPropagation()}
                    onClick={(event) => { event.stopPropagation(); openCover() }}
                  >
                    <ImagePlus size={13} /> Cover
                  </button>
                )}
              </div>

              <div
                className={`one-sheet-track native${trackAudible('native') ? '' : ' track-muted'}${tracks.native.locked ? ' track-locked' : ''}`}
                data-testid="lane-native" onPointerDown={laneSeek}
              >
                {project.videoSegments.map((segment, index) => {
                  const sampled = timelineMedia[index]?.bars ?? []
                  return (
                    <button
                      key={segment.id} type="button"
                      data-testid={`native-clip-${index}`}
                      aria-pressed={isClipSelected('suara-bawaan', segment.id)}
                      className={`one-sheet-block native${project.nativeAudio.muted ? ' muted' : ''}${isClipSelected('suara-bawaan', segment.id) ? ' selected' : ''}`}
                      onPointerDown={(event) => {
                        if (toolRef.current === 'hand' || toolRef.current === 'zoom' || toolRef.current === 'blade') return
                        event.stopPropagation()
                        const rect = event.currentTarget.getBoundingClientRect()
                        const ratio = rect.width > 0 ? Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)) : 0
                        const clipSeconds = (segment.endSeconds - segment.startSeconds) / segment.speed
                        selectClip('suara-bawaan', segment.id, event.shiftKey, offsets[index] + ratio * clipSeconds)
                      }}
                      style={{
                        left: percent(offsets[index]),
                        width: widthPercent(
                          (segment.endSeconds - segment.startSeconds) / segment.speed,
                        ),
                      }}
                    >
                      {sampled.length > 0 && (
                        <span className="one-sheet-wave native-wave">
                          <FilledWave style={waveStyle} peaks={sampled} />
                        </span>
                      )}
                      {showAudioClipName(index === nativeFirstNameIndex, (segment.endSeconds - segment.startSeconds) / segment.speed) && <em>{project.nativeAudio.muted || segment.volume === 0 ? 'bisu' : `${Math.round(project.nativeAudio.volume * segment.volume * 100)}%`}</em>}
                      <span
                        className="one-sheet-trim-handle left"
                        data-testid={`native-trim-left-${index}`}
                        title="Seret untuk trim awal suara bawaan (nempel klip video)"
                        onPointerDown={(event) => beginTrim(event, index, 'left', 'suara-bawaan')}
                      />
                      <span
                        className="one-sheet-trim-handle right"
                        data-testid={`native-trim-right-${index}`}
                        title="Seret untuk trim akhir suara bawaan (nempel klip video)"
                        onPointerDown={(event) => beginTrim(event, index, 'right', 'suara-bawaan')}
                      />
                    </button>
                  )
                })}
                {(project.nativeClips ?? []).map((clip, index) => (
                  <button
                    key={clip.id} type="button"
                    data-testid={`native-detached-${clip.id}`}
                    aria-pressed={isClipSelected('suara-bawaan', clip.id)}
                    className={`one-sheet-block native detached${isClipSelected('suara-bawaan', clip.id) ? ' selected' : ''}`}
                    onPointerDown={(event) => {
                      if (toolRef.current === 'hand' || toolRef.current === 'zoom' || toolRef.current === 'blade') return
                      event.stopPropagation()
                      const rect = event.currentTarget.getBoundingClientRect()
                      const ratio = rect.width > 0 ? Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)) : 0
                      const clipSeconds = (clip.endSeconds - clip.startSeconds) / clip.speed
                      selectClip('suara-bawaan', clip.id, event.shiftKey, clip.startAtSeconds + ratio * clipSeconds)
                    }}
                    style={{
                      left: percent(clip.startAtSeconds),
                      width: widthPercent((clip.endSeconds - clip.startSeconds) / clip.speed),
                    }}
                  >
                    {(musicBars.get(clip.id)?.length ?? 0) > 0 && (
                      <span className="one-sheet-wave native-wave">
                        <FilledWave style={waveStyle} peaks={musicBars.get(clip.id)!} />
                      </span>
                    )}
                    {showAudioClipName(index === detachedFirstNameIndex, (clip.endSeconds - clip.startSeconds) / clip.speed) && <em>{clip.sourceName}</em>}
                    <span
                      className="one-sheet-trim-handle left"
                      data-testid={`native-detached-trim-left-${clip.id}`}
                      title="Seret untuk trim awal klip suara"
                      onPointerDown={(event) => beginClipTrim(event, 'suara-bawaan', clip.id, 'left')}
                    />
                    <span
                      className="one-sheet-trim-handle right"
                      data-testid={`native-detached-trim-right-${clip.id}`}
                      title="Seret untuk trim akhir klip suara"
                      onPointerDown={(event) => beginClipTrim(event, 'suara-bawaan', clip.id, 'right')}
                    />
                  </button>
                ))}
              </div>

              <div
                className={`one-sheet-track voiceover${trackAudible('voiceover') ? '' : ' track-muted'}${tracks.voiceover.locked ? ' track-locked' : ''}`}
                data-testid="lane-voiceover" onPointerDown={laneSeek}
              >
                {vo && voTimelineClips.map((group, index) => (
                  <button
                    key={group.id}
                    type="button"
                    data-testid={`voiceover-clip-${group.id}`}
                    aria-pressed={isClipSelected('voiceover', group.id)}
                    className={`one-sheet-block voiceover${isClipSelected('voiceover', group.id) ? ' selected' : ''}`}
                    onPointerDown={(event) => {
                      if (toolRef.current === 'hand' || toolRef.current === 'zoom' || toolRef.current === 'blade') return
                      event.stopPropagation()
                      const rect = event.currentTarget.getBoundingClientRect()
                      const ratio = rect.width > 0 ? Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)) : 0
                      selectClip(
                        'voiceover',
                        group.id,
                        event.shiftKey,
                        group.startAtSeconds + ratio * (group.endAtSeconds - group.startAtSeconds),
                      )
                    }}
                    style={{
                      left: percent(group.startAtSeconds),
                      width: widthPercent(group.endAtSeconds - group.startAtSeconds),
                    }}
                  >
                    <span className="one-sheet-wave">
                      <FilledWave style={waveStyle} peaks={voClipBars.get(group.id) ?? []} />
                    </span>
                    {showAudioClipName(index === voFirstNameIndex, group.endAtSeconds - group.startAtSeconds) && <em>{vo.sourceName}</em>}
                    <span
                      className="one-sheet-trim-handle left"
                      data-testid={`voiceover-trim-left-${group.id}`}
                      title="Seret untuk trim awal voice over"
                      onPointerDown={(event) => beginClipTrim(event, 'voiceover', group.id, 'left')}
                    />
                    <span
                      className="one-sheet-trim-handle right"
                      data-testid={`voiceover-trim-right-${group.id}`}
                      title="Seret untuk trim akhir voice over"
                      onPointerDown={(event) => beginClipTrim(event, 'voiceover', group.id, 'right')}
                    />
                  </button>
                ))}
              </div>



              <div
                className={`one-sheet-track music${trackAudible('music') ? '' : ' track-muted'}${tracks.music.locked ? ' track-locked' : ''}`}
                data-testid="lane-music" onPointerDown={laneSeek}
              >
                {project.musicClips.map((clip, index) => (
                  <button
                    key={clip.id} type="button"
                    data-testid={`music-clip-${clip.id}`}
                    aria-pressed={isClipSelected('musik', clip.id)}
                    className={`one-sheet-block music${isClipSelected('musik', clip.id) ? ' selected' : ''}`}
                    onPointerDown={(event) => {
                      if (toolRef.current === 'hand' || toolRef.current === 'zoom' || toolRef.current === 'blade') return
                      event.stopPropagation()
                      const rect = event.currentTarget.getBoundingClientRect()
                      const ratio = rect.width > 0 ? Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)) : 0
                      const clipSeconds = (clip.endSeconds - clip.startSeconds) / clip.speed
                      selectClip('musik', clip.id, event.shiftKey, clip.startAtSeconds + ratio * clipSeconds)
                    }}
                    style={{
                      left: percent(clip.startAtSeconds),
                      width: widthPercent(
                        (clip.endSeconds - clip.startSeconds) / clip.speed,
                      ),
                    }}
                  >
                    {(musicBars.get(clip.id)?.length ?? 0) > 0 && (
                      <span className="one-sheet-wave music-wave">
                        <FilledWave style={waveStyle} peaks={musicBars.get(clip.id)!} />
                      </span>
                    )}
                    {showAudioClipName(index === musicFirstNameIndex, (clip.endSeconds - clip.startSeconds) / clip.speed) && <em>{clip.sourceName}</em>}
                    <span
                      className="one-sheet-trim-handle left"
                      data-testid={`music-trim-left-${clip.id}`}
                      title="Seret untuk trim awal musik"
                      onPointerDown={(event) => beginClipTrim(event, 'musik', clip.id, 'left')}
                    />
                    <span
                      className="one-sheet-trim-handle right"
                      data-testid={`music-trim-right-${clip.id}`}
                      title="Seret untuk trim akhir musik"
                      onPointerDown={(event) => beginClipTrim(event, 'musik', clip.id, 'right')}
                    />
                  </button>
                ))}
              </div>

              <span
                ref={playheadRef}
                className={scrubbing ? 'one-sheet-playhead scrubbing' : 'one-sheet-playhead'}
                data-testid="timeline-playhead"
                style={{ left: percent(project.playheadSeconds) }}
                onPointerDown={beginScrub}
                onPointerMove={moveScrub}
                onPointerUp={endScrub}
                onPointerCancel={endScrub}
              >
                <span className="one-sheet-playhead-handle" data-testid="playhead-handle" aria-hidden="true" />
                <span ref={playheadTooltipRef} className="one-sheet-playhead-tooltip" data-testid="playhead-tooltip">
                  {formatTimecode(project.playheadSeconds)}
                </span>
              </span>
            </div>
          </div>
          <div
            className="one-sheet-hscroll" data-testid="timeline-hscroll"
            title="Geser timeline ke kanan-kiri"
            onPointerDown={beginHScroll}
          >
            <span
              className="one-sheet-hscroll-thumb" data-testid="timeline-hscroll-thumb"
              style={{
                width: `${Math.min(100, 100 / zoom)}%`,
                left: `${zoom > 1
                  ? Math.min(100 - 100 / zoom,
                      (timelineScroll / Math.max(1, viewportWidth * (zoom - 1)))
                        * (100 - 100 / zoom))
                  : 0}%`,
              }}
            />
          </div>
          </div>
          <div
            className="one-sheet-meter"
            data-testid="audio-meter"
            data-level={meterLevel.toFixed(3)}
            title="Meter audio: level voice over + suara bawaan di playhead"
            aria-hidden="true"
          >
            {[0, 1].map((channel) => (
              <span key={channel} className="one-sheet-meter-channel">
                {Array.from({ length: 24 }, (_, i) => {
                  const threshold = (23 - i) / 24
                  const lit = meterLevel > threshold
                  const zone = threshold > 0.85 ? 'red' : threshold > 0.65 ? 'yellow' : 'green'
                  return <i key={i} className={lit ? `lit ${zone}` : zone} />
                })}
              </span>
            ))}
          </div>
        </div>
      </section>

      {coverPanelOpen && (
        <div className="one-sheet-cover-backdrop" data-testid="cover-popover" role="dialog" aria-modal="true" aria-label="Cover" onClick={() => setCoverPanelOpen(false)}>
          <div onClick={(event) => event.stopPropagation()}>
              <div className="one-sheet-cover-card" data-testid="cover-settings">
                <div className="one-sheet-cover-head">
                  <strong>Cover</strong>
                  <button type="button" className="one-sheet-icon-button" title="Tutup cover" data-testid="cover-close" onClick={() => setCoverPanelOpen(false)}>
                    <X size={17} />
                  </button>
                </div>
                {project.videoSegments.length > 0 ? (
                  <>
                    <div className="one-sheet-cover-preview" data-testid="cover-preview">
                      {coverImageSrc
                        ? <img src={coverImageSrc} alt="Pratinjau cover" draggable={false} />
                        : <span>Belum ada cover</span>}
                      {cover?.text.trim() && <strong>{cover.text.trim()}</strong>}
                    </div>
                    <p className="one-sheet-hint" data-testid="cover-info">
                      {cover
                        ? cover.source === 'frame'
                          ? `Frame ${formatScrubTime(cover.frameSeconds)} dari ${cover.sourceName}, tampil di frame pertama render.`
                          : `Gambar ${cover.sourceName}, tampil di frame pertama render.`
                        : 'Pilih frame saat ini atau unggah gambar untuk frame pertama video.'}
                    </p>
                    <div className="one-sheet-row">
                      <button type="button" className="button" data-testid="cover-use-frame" onClick={() => void captureCoverFrame()}>
                        <Film size={15} /> Pakai frame saat ini
                      </button>
                      <button type="button" className="button" data-testid="cover-upload-image" onClick={() => void pickCoverImage()}>
                        <ImagePlus size={15} /> Unggah gambar
                      </button>
                    </div>
                    <label className="one-sheet-field">
                      Teks cover
                      <input
                        className="one-sheet-text-input"
                        data-testid="cover-text"
                        maxLength={80}
                        placeholder="Mis. Cukur gampang di rumah"
                        value={cover?.text ?? coverTextDraft}
                        onChange={(e) => {
                          setCoverTextDraft(e.target.value)
                          if (cover) edit({ cover: { ...cover, text: e.target.value } })
                        }}
                      />
                    </label>
                    {cover && (
                      <div className="one-sheet-row">
                        <button type="button" className="one-sheet-chip" data-testid="cover-preview-toggle" onClick={() => setShowCoverPreview((v) => !v)}>
                          {showCoverPreview ? 'Sembunyikan pratinjau' : 'Lihat pratinjau'}
                        </button>
                        <button
                          type="button" className="one-sheet-chip" data-testid="cover-remove"
                          onClick={() => { pushHistory(); edit({ cover: null }); setCoverPreviewUrl(''); setShowCoverPreview(false) }}
                        >
                          Hapus cover
                        </button>
                      </div>
                    )}
                  </>
                ) : (
                  <p className="one-sheet-hint">Impor video dulu, tombol Cover muncul di klip pertama timeline.</p>
                )}
              </div>
          </div>
        </div>
      )}
    </div>
  )
}
