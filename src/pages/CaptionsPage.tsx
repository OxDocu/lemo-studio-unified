import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { convertFileSrc, isTauri } from '@tauri-apps/api/core'
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Captions,
  Check,
  Clapperboard,
  Download,
  FolderOpen,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  TriangleAlert,
  X,
} from 'lucide-react'
import { PageHeading } from '../components/PageHeading'
import { TextAnimationGallery } from '../components/TextAnimationGallery'
import {
  listCaptionPresets,
  onCaptionRenderProgress,
  openCaptionOutputFolder,
  probeCaptionVideo,
  renderCaptionAssPlaced,
  renderCaptionVideo,
  type CaptionAlign,
  type CaptionPresetSummary,
  type CaptionVideoProbe,
  type RenderCaptionVideoResult,
} from '../lib/captions'
import {
  CAPTION_CATEGORY_LABELS,
  captionPresetStyle,
  type CaptionPresetStyle,
} from '../lib/captionPresetStyles'
import { segmentsToSrt, segmentsToWordsJson } from '../lib/captionExport'
import { clipperTranscribe } from '../lib/clipper'
import { pickFile, pickSavePath } from '../lib/filePicker'
import { correctTranscriptWithGemini, hasGeminiApiKey } from '../lib/geminiDirector'
import {
  diffWords,
  formatTimestamp,
  withCorrectedText,
  type TranscriptSegment,
} from '../lib/transcript'

const DEFAULT_PREVIEW_TEXT = 'pegal pegangin HP terus?'
const WORD_TICK_MS = 600
/** Posisi aman bawaan: tengah area bebas rel kanan, selesai di atas zona keranjang. */
const SAFE_PLACEMENT = { xPercent: 45, yPercent: 58, align: 'tengah' as CaptionAlign, scalePercent: 100 }
const VIDEO_FILTERS = [
  { name: 'Video', extensions: ['mp4', 'mov', 'mkv', 'webm', 'avi', 'm4v'] },
]

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function round1(value: number): number {
  return Math.round(value * 10) / 10
}

function fileName(path: string): string {
  return path.split(/[/\\]/).filter(Boolean).pop() ?? path
}

function suggestedOutputPath(inputPath: string): string {
  if (!inputPath.trim()) return ''
  return inputPath.replace(/\.[^./\\]+$/, '') + '-caption.mp4'
}

function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00'
  const total = Math.round(seconds)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  return h > 0
    ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
    : `${m}:${String(s).padStart(2, '0')}`
}

function downloadText(content: string, name: string) {
  const url = URL.createObjectURL(new Blob([content], { type: 'text/plain;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  URL.revokeObjectURL(url)
}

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

/** Kata aktif bergeser untuk pratinjau karaoke teks contoh. */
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
    parts.push(`${style.shadowOffset}px ${style.shadowOffset + 1}px 0 ${style.shadowColor ?? 'rgba(0, 0, 0, 0.55)'}`)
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
  /** Ukuran font dasar px sebelum skala preset (mode kartu galeri). */
  baseFontSize: number
  /** Ukuran font CSS (mis. cqw) untuk overlay frame; mengalahkan baseFontSize. */
  fontSizeCss?: string
  /** Overlay di frame video: posisi diatur pembungkusnya, bukan absolut. */
  inline?: boolean
  align?: CaptionAlign
  /** Animasi Sorot Kata: kata aktif selalu warna highlight model. */
  forceHighlight?: boolean
  /** Animasi kotak hidup di belakang teks (pratinjau frame). */
  boxAnimation?: BoxAnimationId
}

/**
 * Satu preset seperti hasil render ASS-nya: potongan kata yang tampil
 * sejumlah wordsPerLine di sekitar kata aktif, kata aktif dapat perlakuan
 * penekanan preset (isi warna / warna / garis bawah / membesar / pop).
 */
function CaptionPreview({
  preset,
  words,
  activeWord,
  baseFontSize,
  fontSizeCss,
  inline,
  align,
  forceHighlight,
  boxAnimation,
}: CaptionPreviewProps) {
  const style = captionPresetStyle(preset.id)
  const perLine = Math.max(1, preset.wordsPerLine)
  const chunkStart = Math.floor(activeWord / perLine) * perLine
  const chunk = words.slice(chunkStart, chunkStart + perLine)
  const activeInChunk = activeWord - chunkStart

  const lineStyle: CSSProperties = {
    fontFamily: style.fontFamily,
    fontWeight: style.fontWeight,
    fontSize: fontSizeCss
      ? `calc(${fontSizeCss} * ${style.sizeScale})`
      : `${Math.round(baseFontSize * style.sizeScale)}px`,
    letterSpacing: `${style.letterSpacing}px`,
    textTransform: style.uppercase ? 'uppercase' : 'none',
    textAlign: align === 'kiri' ? 'left' : align === 'kanan' ? 'right' : 'center',
    color: style.textColor,
    textShadow: outlineShadow(style),
    background:
      boxAnimation === 'sorotan-berjalan'
        ? 'transparent'
        : boxAnimation === 'sapuan-masuk' || boxAnimation === 'kotak-memanjang'
          ? `linear-gradient(${style.boxColor ?? style.glowColor ?? style.highlightColor}, ${style.boxColor ?? style.glowColor ?? style.highlightColor}) left center / 0% 100% no-repeat`
          : (style.boxColor ?? 'transparent'),
    padding: style.boxColor || boxAnimation ? '0.12em 0.35em' : undefined,
    borderRadius: style.boxColor || boxAnimation ? '0.12em' : undefined,
  }

  return (
    <span
      className={`caption-preview-line${inline ? ' caption-preview-line-inline' : ''}${
        boxAnimation ? ` caption-box-${boxAnimation}` : ''
      }`}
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
          if (boxAnimation === 'sorotan-berjalan') {
            wordStyle.background = style.boxColor ?? style.glowColor ?? style.highlightColor
            wordStyle.borderRadius = '0.12em'
            wordStyle.padding = '0.04em 0.18em'
            wordStyle.margin = '0 -0.18em'
          }
          if (forceHighlight) wordStyle.color = style.highlightColor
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
          if (style.pop) className += ' caption-preview-pop'
        }
        return (
          <span key={`${chunkStart + index}-${word}`} className={className} style={wordStyle}>
            {word}
            {index < chunk.length - 1 ? ' ' : ''}
          </span>
        )
      })}
    </span>
  )
}

interface PlacementRowProps {
  label: string
  value: number
  min: number
  max: number
  step?: number
  unit: string
  onChange: (value: number) => void
}

/** Slider + kotak angka presisi untuk satu nilai penempatan. */
function PlacementRow({ label, value, min, max, step = 0.5, unit, onChange }: PlacementRowProps) {
  return (
    <div className="caption-placement-row">
      <span>{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-label={label}
        onChange={(event) => onChange(clamp(Number(event.target.value), min, max))}
      />
      <span className="caption-placement-number">
        <input
          type="number"
          min={min}
          max={max}
          step={step}
          value={value}
          aria-label={`${label} (angka)`}
          onChange={(event) => {
            const next = Number(event.target.value)
            if (Number.isFinite(next)) onChange(clamp(round1(next), min, max))
          }}
        />
        {unit}
      </span>
    </div>
  )
}

interface MiniSwitchProps {
  checked: boolean
  onChange: (checked: boolean) => void
  label: string
}

/** Saklar kecil 34x19 sebaris judul bagian (visualisasi 49 disetujui user). */
function MiniSwitch({ checked, onChange, label }: MiniSwitchProps) {
  return (
    <span className="caption-mini-switch-wrap">
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        className={`caption-mini-switch${checked ? ' caption-mini-switch-on' : ''}`}
        onClick={() => onChange(!checked)}
      >
        <span className="caption-mini-switch-knob" />
      </button>
      Pakai
    </span>
  )
}

const PLAIN_PRESET: CaptionPresetSummary = {
  id: 'polos',
  name: 'Polos',
  category: 'baris_bergaya',
  fontFamily: 'Poppins ExtraBold',
  wordsPerLine: 3,
}

/** Animasi kotak di belakang teks (visualisasi 52 disetujui user). */
const BOX_ANIMATIONS = [
  { id: 'sorotan-berjalan', name: 'Sorotan Berjalan', hint: 'kotak lompat ke kata aktif' },
  { id: 'kotak-berdenyut', name: 'Kotak Berdenyut', hint: 'enak buat hook' },
  { id: 'sapuan-masuk', name: 'Sapuan Masuk', hint: 'kotak menyapu baris' },
  { id: 'kotak-memanjang', name: 'Kotak Memanjang', hint: 'otomatis saat Mesin Tik' },
  { id: 'kotak-diam', name: 'Kotak Diam', hint: 'seperti sebelumnya' },
] as const

type BoxAnimationId = (typeof BOX_ANIMATIONS)[number]['id']

/** Kombinasi bawaan: sorotan model berkotak kata, sapuan model baris,
 * berdenyut model neon (hook), selain itu diam. */
function defaultBoxAnimation(preset: CaptionPresetSummary | undefined): BoxAnimationId {
  if (!preset) return 'kotak-diam'
  const style = captionPresetStyle(preset.id)
  if (style.glowColor) return 'kotak-berdenyut'
  if (style.boxColor) return preset.wordsPerLine <= 1 ? 'sorotan-berjalan' : 'sapuan-masuk'
  return 'kotak-diam'
}

export function CaptionsPage() {
  // Preset & galeri
  const [presets, setPresets] = useState<CaptionPresetSummary[]>([])
  const [presetId, setPresetId] = useState('')
  const [useModel, setUseModel] = useState(true)
  const [useAnimation, setUseAnimation] = useState(true)
  const [animationId, setAnimationId] = useState('pop')
  const [boxAnimationId, setBoxAnimationId] = useState<BoxAnimationId>('kotak-diam')
  const [animTick, setAnimTick] = useState(0)
  const [categoryFilter, setCategoryFilter] = useState('all')
  const [previewText, setPreviewText] = useState(DEFAULT_PREVIEW_TEXT)

  // Langkah 1: video bahan
  const [draftPath, setDraftPath] = useState('')
  const [videoPath, setVideoPath] = useState('')
  const [probe, setProbe] = useState<CaptionVideoProbe | null>(null)
  const [probing, setProbing] = useState(false)
  const [mediaDuration, setMediaDuration] = useState(0)
  const [currentTime, setCurrentTime] = useState(0)
  const [playing, setPlaying] = useState(false)

  // Langkah 2: transkrip
  const [segments, setSegments] = useState<TranscriptSegment[]>([])
  const [proposals, setProposals] = useState<Record<string, string>>({})
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editText, setEditText] = useState('')
  const [editStart, setEditStart] = useState(0)
  const [editEnd, setEditEnd] = useState(0)
  const [manualStart, setManualStart] = useState('0')
  const [manualEnd, setManualEnd] = useState('2')
  const [manualText, setManualText] = useState('')

  // Langkah 3: penempatan
  const [placement, setPlacement] = useState(SAFE_PLACEMENT)
  const [showSafeZone, setShowSafeZone] = useState(true)
  const [dragging, setDragging] = useState(false)

  // Langkah 4: render
  const [outputPath, setOutputPath] = useState('')
  const [renderProgress, setRenderProgress] = useState<number | null>(null)
  const [renderResult, setRenderResult] = useState<RenderCaptionVideoResult | null>(null)

  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState('')

  const videoRef = useRef<HTMLVideoElement | null>(null)
  const frameRef = useRef<HTMLDivElement | null>(null)
  const dragOffsetRef = useRef<{ x: number; y: number } | null>(null)
  const listRef = useRef<HTMLDivElement | null>(null)

  const reducedMotion = usePrefersReducedMotion()
  const sampleWords = useMemo(
    () => previewText.trim().split(/\s+/).filter(Boolean),
    [previewText],
  )
  const sampleActiveWord = useActiveWord(sampleWords.length, !reducedMotion)

  const selectedPreset = presets.find((preset) => preset.id === presetId)
  const effectivePreset = useModel ? selectedPreset : PLAIN_PRESET
  const combination = useModel && useAnimation
    ? 'keduanya'
    : useModel
      ? 'model'
      : useAnimation
        ? 'animasi'
        : 'polos'
  const combinationLabel = {
    keduanya: 'gaya + gerakan terbakar jadi satu',
    model: 'gaya model saja, tanpa gerakan',
    animasi: 'gerakan saja, gaya polos',
    polos: 'caption polos tanpa gaya dan gerakan',
  }[combination]
  const selectPreset = (preset: CaptionPresetSummary) => {
    setPresetId(preset.id)
    // Kombinasi bawaan kotak mengikuti model, kecuali Mesin Tik.
    setBoxAnimationId(
      animationId === 'typewriter' ? 'kotak-memanjang' : defaultBoxAnimation(preset),
    )
  }
  const selectAnimation = (id: string) => {
    setAnimationId(id)
    if (id === 'typewriter') setBoxAnimationId('kotak-memanjang')
    else if (boxAnimationId === 'kotak-memanjang') {
      setBoxAnimationId(defaultBoxAnimation(selectedPreset))
    }
  }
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

  const durationSeconds =
    probe?.durationSeconds || mediaDuration || segments[segments.length - 1]?.end || 0
  const activeSegment = useMemo(
    () => segments.find((s) => currentTime >= s.start && currentTime < s.end) ?? null,
    [segments, currentTime],
  )
  // Caption di frame: segmen yang sedang diputar, atau segmen pertama,
  // atau teks contoh bila belum ada transkrip.
  const frameSegment = activeSegment ?? segments[0] ?? null
  const frameWords = useMemo(() => {
    if (!frameSegment) return sampleWords.length > 0 ? sampleWords : ['caption']
    const fromWords = frameSegment.words.map((word) => word.word).filter(Boolean)
    return fromWords.length > 0
      ? fromWords
      : frameSegment.text.trim().split(/\s+/).filter(Boolean)
  }, [frameSegment, sampleWords])
  const frameActiveWord = useMemo(() => {
    if (!activeSegment) return frameSegment ? 0 : sampleActiveWord
    const index = activeSegment.words.findIndex(
      (word) => currentTime >= word.start && currentTime < word.end,
    )
    if (index >= 0) return index
    // Di antara kata: kata terakhir yang sudah lewat tetap menyala.
    let last = 0
    activeSegment.words.forEach((word, i) => {
      if (currentTime >= word.start) last = i
    })
    return last
  }, [activeSegment, currentTime, frameSegment, sampleActiveWord])

  const wordsJson = useMemo(() => segmentsToWordsJson(segments), [segments])

  const stagedAnimation = ['typewriter', 'word-by-word', 'kinetik', 'highlight-kata'].includes(
    animationId,
  )
  useEffect(() => {
    if (!useAnimation || !stagedAnimation || reducedMotion || activeSegment) return
    const timer = window.setInterval(() => setAnimTick((value) => value + 1), 130)
    return () => window.clearInterval(timer)
  }, [useAnimation, stagedAnimation, reducedMotion, activeSegment])

  // Pratinjau mengikuti saklar: teks bertahap untuk mesin tik/per kata/
  // kinetik/sorot, mengikuti progres segmen yang diputar atau siklus contoh.
  const previewChunk = useMemo(() => {
    const perLine = Math.max(1, effectivePreset?.wordsPerLine ?? 3)
    const start = Math.floor(frameActiveWord / perLine) * perLine
    return {
      words: frameWords.slice(start, start + perLine),
      active: frameActiveWord - start,
    }
  }, [effectivePreset, frameWords, frameActiveWord])
  const previewProgress = activeSegment
    ? Math.min(
        1,
        Math.max(
          0,
          (currentTime - activeSegment.start) /
            Math.max(0.1, activeSegment.end - activeSegment.start),
        ),
      )
    : null
  let previewWords = frameWords
  let previewActive = frameActiveWord
  if (useAnimation && stagedAnimation && previewChunk.words.length > 0) {
    const chunkText = previewChunk.words.join(' ')
    if (animationId === 'typewriter') {
      const cycle = chunkText.length + 8
      const shown =
        previewProgress !== null
          ? Math.max(1, Math.ceil(previewProgress * chunkText.length))
          : Math.min(animTick % cycle, chunkText.length)
      previewWords = [chunkText.slice(0, shown) + (shown < chunkText.length ? '|' : '')]
      previewActive = 0
    } else if (animationId === 'word-by-word' || animationId === 'kinetik') {
      const shown =
        previewProgress !== null
          ? Math.max(1, Math.ceil(previewProgress * previewChunk.words.length))
          : Math.min(
              Math.floor(animTick / 4) % (previewChunk.words.length + 4),
              previewChunk.words.length,
            )
      previewWords = previewChunk.words.slice(0, Math.max(1, shown))
      previewActive = previewWords.length - 1
    } else if (animationId === 'highlight-kata') {
      previewWords = previewChunk.words
      previewActive =
        previewProgress !== null
          ? Math.min(
              previewChunk.words.length - 1,
              Math.floor(previewProgress * previewChunk.words.length),
            )
          : Math.min(
              Math.floor(animTick / 5) % (previewChunk.words.length + 2),
              previewChunk.words.length - 1,
            )
    }
  }
  const proposalCount = Object.keys(proposals).length
  const inCartZone = placement.yPercent > 65
  const currentStep = !videoPath ? 1 : segments.length === 0 ? 2 : renderResult || busy === 'render' ? 4 : 3

  useEffect(() => {
    listCaptionPresets()
      .then((loaded) => {
        setPresets(loaded)
        setPresetId((current) => current || loaded[0]?.id || '')
      })
      .catch((loadError: unknown) => {
        setError(
          `Preset caption tidak bisa dimuat: ${
            loadError instanceof Error ? loadError.message : String(loadError)
          }`,
        )
      })
  }, [])

  // Info video bahan setiap path yang dipakai berubah.
  useEffect(() => {
    if (!videoPath) return
    let cancelled = false
    probeCaptionVideo(videoPath)
      .then((result) => {
        if (!cancelled) setProbe(result)
      })
      .catch((probeError: unknown) => {
        if (cancelled) return
        setProbe(null)
        setError(
          `Video tidak bisa dibaca: ${
            probeError instanceof Error ? probeError.message : String(probeError)
          }`,
        )
      })
      .finally(() => {
        if (!cancelled) setProbing(false)
      })
    return () => {
      cancelled = true
    }
  }, [videoPath])

  // Segmen aktif mengikuti putaran video.
  useEffect(() => {
    if (!activeSegment || editingId) return
    listRef.current
      ?.querySelector(`[data-segment="${activeSegment.id}"]`)
      ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [activeSegment?.id, editingId]) // eslint-disable-line react-hooks/exhaustive-deps

  async function guard(label: string, work: () => Promise<void>) {
    setBusy(label)
    setError('')
    setNotice('')
    try {
      await work()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy('')
    }
  }

  function applyVideoPath(path: string) {
    const trimmed = path.trim()
    if (!trimmed) return
    setDraftPath(trimmed)
    setError('')
    setNotice('')
    if (trimmed === videoPath) {
      // Path sama: paksa probe ulang dengan mengosongkan sesaat tidak perlu;
      // cukup beri tahu video sudah dipakai.
      setNotice('Video itu sudah dipakai. Ganti path bila mau video lain.')
      return
    }
    setVideoPath(trimmed)
    setProbe(null)
    setProbing(true)
    setSegments([])
    setProposals({})
    setEditingId(null)
    setRenderResult(null)
    setRenderProgress(null)
    setOutputPath(suggestedOutputPath(trimmed))
    setCurrentTime(0)
    setMediaDuration(0)
    setManualStart('0')
    setManualEnd('2')
  }

  async function handlePickVideo() {
    const picked = await pickFile(VIDEO_FILTERS, {
      title: 'Pilih video yang sudah jadi',
      defaultPath: videoPath || draftPath,
    })
    if (picked) applyVideoPath(picked)
    else if (!isTauri()) {
      setNotice('Di browser tombol pilih file tidak jalan; tempel path videonya manual.')
    }
  }

  function seekTo(seconds: number, play = false) {
    const video = videoRef.current
    if (!video) return
    video.currentTime = seconds
    setCurrentTime(seconds)
    if (play) void video.play()
  }

  function togglePlay() {
    const video = videoRef.current
    if (!video) return
    if (video.paused) void video.play()
    else video.pause()
  }

  const handleTranscribe = () =>
    guard('transcribe', async () => {
      const result = await clipperTranscribe(videoPath)
      setSegments(result.segments)
      setProposals({})
      setEditingId(null)
      if (result.segments.length === 0) {
        setNotice(
          'Transkrip kosong — suaranya mungkin tidak terdengar. Tambahkan segmen manual di bawah.',
        )
      } else {
        setNotice(
          `Transkrip selesai: ${result.segments.length} segmen. Perbaiki teksnya, lalu pilih model caption.`,
        )
      }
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
      for (const correction of corrections) {
        const segment = segments.find((s) => s.id === correction.segmentId)
        if (segment && segment.text.trim() !== correction.correctedText.trim()) {
          next[correction.segmentId] = correction.correctedText
        }
      }
      setProposals(next)
      if (Object.keys(next).length === 0) {
        setNotice('AI tidak menemukan koreksi. Teks transkrip sudah rapi.')
      }
    })

  function acceptProposal(id: string) {
    const corrected = proposals[id]
    if (!corrected) return
    setSegments((prev) =>
      prev.map((s) => (s.id === id ? withCorrectedText(s, corrected) : s)),
    )
    setProposals((prev) => {
      const next = { ...prev }
      delete next[id]
      return next
    })
  }

  function rejectProposal(id: string) {
    setProposals((prev) => {
      const next = { ...prev }
      delete next[id]
      return next
    })
  }

  function startEdit(segment: TranscriptSegment) {
    setEditingId(segment.id)
    setEditText(segment.text)
    setEditStart(round1(segment.start))
    setEditEnd(round1(segment.end))
  }

  function saveEdit(id: string) {
    const text = editText.trim()
    if (!text) {
      setError('Teks segmen tidak boleh kosong. Pakai tombol hapus bila segmennya tidak perlu.')
      return
    }
    const start = Math.max(0, editStart || 0)
    const end = editEnd > start ? editEnd : start + 0.5
    setSegments((prev) =>
      prev
        .map((s) => (s.id === id ? { ...withCorrectedText(s, text), start, end } : s))
        .sort((a, b) => a.start - b.start),
    )
    setEditingId(null)
    setError('')
  }

  function deleteSegment(id: string) {
    setSegments((prev) => prev.filter((s) => s.id !== id))
    rejectProposal(id)
    if (editingId === id) setEditingId(null)
  }

  function addManualSegment() {
    const text = manualText.trim()
    const start = Math.max(0, Number(manualStart) || 0)
    const end = Number(manualEnd) || 0
    if (!text) {
      setError('Isi teks segmen manualnya dulu.')
      return
    }
    if (end <= start) {
      setError('Waktu selesai segmen harus setelah waktu mulai.')
      return
    }
    const segment: TranscriptSegment = {
      id: `manual-${Date.now()}`,
      start,
      end,
      text,
      words: [],
    }
    setSegments((prev) => [...prev, segment].sort((a, b) => a.start - b.start))
    setManualText('')
    setManualStart(String(round1(end)))
    setManualEnd(String(round1(end + 2)))
    setError('')
    setNotice('Segmen manual ditambah. Katanya disebar otomatis di rentang waktunya saat render.')
  }

  // --- Geser caption di frame (pointer, persen) ---
  function pointerPercent(event: ReactPointerEvent): { x: number; y: number } | null {
    const frame = frameRef.current
    if (!frame) return null
    const rect = frame.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) return null
    return {
      x: ((event.clientX - rect.left) / rect.width) * 100,
      y: ((event.clientY - rect.top) / rect.height) * 100,
    }
  }

  function handleDragStart(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return
    const point = pointerPercent(event)
    if (!point) return
    dragOffsetRef.current = {
      x: point.x - placement.xPercent,
      y: point.y - placement.yPercent,
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    setDragging(true)
    event.preventDefault()
  }

  function handleDragMove(event: ReactPointerEvent<HTMLDivElement>) {
    const offset = dragOffsetRef.current
    if (!offset) return
    const point = pointerPercent(event)
    if (!point) return
    setPlacement((prev) => ({
      ...prev,
      xPercent: round1(clamp(point.x - offset.x, 0, 100)),
      yPercent: round1(clamp(point.y - offset.y, 0, 100)),
    }))
  }

  function handleDragEnd(event: ReactPointerEvent<HTMLDivElement>) {
    dragOffsetRef.current = null
    setDragging(false)
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }

  function handleCaptionKeys(event: ReactKeyboardEvent<HTMLDivElement>) {
    const step = event.shiftKey ? 5 : 1
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    }
    const move = moves[event.key]
    if (!move) return
    event.preventDefault()
    setPlacement((prev) => ({
      ...prev,
      xPercent: round1(clamp(prev.xPercent + move[0], 0, 100)),
      yPercent: round1(clamp(prev.yPercent + move[1], 0, 100)),
    }))
  }

  async function handlePickOutput() {
    const picked = await pickSavePath([{ name: 'Video MP4', extensions: ['mp4'] }], {
      title: 'Simpan video hasil caption',
      defaultPath: outputPath || suggestedOutputPath(videoPath),
    })
    if (picked) setOutputPath(picked)
    else if (!isTauri()) {
      setNotice('Di browser tombol pilih lokasi tidak jalan; isi path hasil manual.')
    }
  }

  const handleRender = () =>
    guard('render', async () => {
      let target = outputPath.trim()
      if (!target) {
        const picked = await pickSavePath([{ name: 'Video MP4', extensions: ['mp4'] }], {
          title: 'Simpan video hasil caption',
          defaultPath: suggestedOutputPath(videoPath),
        })
        if (!picked) {
          throw new Error('Pilih lokasi simpan hasil dulu, atau isi path hasil manual.')
        }
        target = picked
        setOutputPath(picked)
      }
      setRenderResult(null)
      setRenderProgress(0)
      const stopListening = await onCaptionRenderProgress((progress) => {
        setRenderProgress(clamp(Math.round(progress.percent), 0, 100))
      })
      try {
        const result = await renderCaptionVideo({
          inputPath: videoPath,
          outputPath: target,
          wordsJson,
          presetId,
          useModel,
          useAnimation,
          animationId,
          boxAnimationId,
          ...placement,
        })
        setRenderResult(result)
        setRenderProgress(100)
        setNotice('Render selesai. Caption sudah terbakar ke video, audio asli dipertahankan.')
      } catch (renderError) {
        setRenderProgress(null)
        throw renderError
      } finally {
        stopListening()
      }
    })

  const handleExportAss = () =>
    guard('ass', async () => {
      const ass = await renderCaptionAssPlaced({
        wordsJson,
        presetId,
        width: probe?.width || 1080,
        height: probe?.height || 1920,
        useModel,
        useAnimation,
        animationId,
        boxAnimationId,
        ...placement,
      })
      const base = fileName(videoPath).replace(/\.[^.]+$/, '') || 'caption'
      downloadText(ass, `${base}-caption.ass`)
      setNotice('File .ass terunduh dengan posisi caption yang sama seperti pratinjau.')
    })

  function handleExportSrt() {
    const base = fileName(videoPath).replace(/\.[^.]+$/, '') || 'caption'
    downloadText(segmentsToSrt(segments), `${base}-caption.srt`)
    setNotice('File .srt terunduh.')
  }

  const handleOpenOutputFolder = () =>
    guard('folder', async () => {
      await openCaptionOutputFolder(renderResult?.outputPath || outputPath.trim())
    })

  const videoSrc = videoPath && isTauri() ? convertFileSrc(videoPath) : ''
  const frameAspect =
    probe && probe.width > 0 && probe.height > 0 ? `${probe.width} / ${probe.height}` : '9 / 16'
  const anchorTransform =
    placement.align === 'kiri'
      ? 'translate(0, -50%)'
      : placement.align === 'kanan'
        ? 'translate(-100%, -50%)'
        : 'translate(-50%, -50%)'

  const steps = [
    {
      number: 1,
      title: 'Masukkan Video',
      sub: videoPath ? fileName(videoPath) : 'video yang sudah jadi',
      done: Boolean(videoPath && probe),
    },
    {
      number: 2,
      title: 'Transkrip & Perbaiki',
      sub: segments.length > 0 ? `${segments.length} segmen` : 'teks dari suara video',
      done: segments.length > 0,
    },
    {
      number: 3,
      title: 'Pilih Gaya Caption',
      sub: `${useModel ? (selectedPreset?.name ?? 'model') : 'Polos'}${useAnimation ? ' + animasi' : ''}`,
      done: Boolean(effectivePreset && segments.length > 0),
    },
    {
      number: 4,
      title: 'Render MP4',
      sub: renderResult ? 'selesai, siap posting' : 'caption terbakar ke video',
      done: Boolean(renderResult),
    },
  ]

  return (
    <div className="captions-page caption-flow-page">
      <PageHeading
        eyebrow="CAPTION UNTUK VIDEO JADI"
        title="Teks Otomatis"
        description="Masukkan video yang sudah jadi, perbaiki transkripnya, pilih model caption, render MP4 dengan caption terbakar."
      />

      <ol className="caption-stepper" aria-label="Langkah caption">
        {steps.map((step) => (
          <li key={step.number}>
            <button
              type="button"
              className={`caption-stepper-card${
                step.done ? ' caption-stepper-done' : ''
              }${currentStep === step.number ? ' caption-stepper-active' : ''}`}
              onClick={() =>
                document
                  .getElementById(`caption-step-${step.number}`)
                  ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
              }
            >
              <strong>
                {step.done ? <Check size={13} /> : null} {step.number} · {step.title}
              </strong>
              <small>{step.sub}</small>
            </button>
          </li>
        ))}
      </ol>

      {error && (
        <p className="storage-notice" role="alert">
          <TriangleAlert size={15} /> {error}
        </p>
      )}
      {notice && !error && (
        <p className="caption-notice" role="status">
          <Check size={15} /> {notice}
        </p>
      )}

      <div className="caption-flow-layout">
        {/* Pratinjau nempel frame video, selalu terlihat saat menggeser langkah. */}
        <aside className="caption-preview-column">
          <h2>Pratinjau di frame video</h2>
          <div
            ref={frameRef}
            className="caption-frame"
            style={{ aspectRatio: frameAspect }}
          >
            {videoSrc ? (
              <video
                ref={videoRef}
                src={videoSrc}
                playsInline
                onClick={togglePlay}
                onTimeUpdate={(event) => setCurrentTime(event.currentTarget.currentTime)}
                onLoadedMetadata={(event) =>
                  setMediaDuration(event.currentTarget.duration || 0)
                }
                onPlay={() => setPlaying(true)}
                onPause={() => setPlaying(false)}
              />
            ) : (
              <div className="caption-frame-empty">
                <Clapperboard size={34} />
                <strong>{videoPath ? fileName(videoPath) : 'Belum ada video'}</strong>
                <span>
                  {videoPath
                    ? 'Pratinjau video hanya tampil di aplikasi desktop.'
                    : 'Pilih video di langkah 1, caption-nya nempel di sini.'}
                </span>
              </div>
            )}

            {showSafeZone && (
              <>
                <div className="affiliate-safe-zone affiliate-safe-zone-top" aria-hidden="true">
                  <span>Tab atas 8%</span>
                </div>
                <div className="affiliate-safe-zone affiliate-safe-zone-right" aria-hidden="true">
                  <span>Rel tombol kanan 14%</span>
                </div>
                <div className="affiliate-safe-zone affiliate-safe-zone-bottom" aria-hidden="true">
                  <span>Kartu produk Shopee/TikTok 35% — kosongkan</span>
                </div>
              </>
            )}

            {effectivePreset && (
              <div
                className={`caption-drag${dragging ? ' caption-drag-active' : ''}${
                  inCartZone ? ' caption-drag-warning' : ''
                }`}
                style={{
                  left: `${placement.xPercent}%`,
                  top: `${placement.yPercent}%`,
                  transform: anchorTransform,
                  textAlign:
                    placement.align === 'kiri'
                      ? 'left'
                      : placement.align === 'kanan'
                        ? 'right'
                        : 'center',
                }}
                role="slider"
                tabIndex={0}
                aria-label="Posisi caption. Seret untuk memindah, tombol panah untuk geser presisi."
                aria-valuetext={`X ${placement.xPercent} persen, Y ${placement.yPercent} persen`}
                title="Seret caption ke mana saja"
                onPointerDown={handleDragStart}
                onPointerMove={handleDragMove}
                onPointerUp={handleDragEnd}
                onPointerCancel={handleDragEnd}
                onKeyDown={handleCaptionKeys}
              >
                <span
                  key={`${useAnimation ? animationId : 'tanpa-animasi'}-${boxAnimationId}-${frameSegment?.id ?? 'contoh'}`}
                  className={`caption-preview-anim${
                    useAnimation ? ` caption-preview-anim-${animationId}` : ''
                  }`}
                >
                  <CaptionPreview
                    preset={effectivePreset}
                    words={previewWords}
                    activeWord={previewActive}
                    baseFontSize={30}
                    fontSizeCss={`${(7.2 * placement.scalePercent) / 100}cqw`}
                    inline
                    align={placement.align}
                    forceHighlight={useAnimation && animationId === 'highlight-kata'}
                    boxAnimation={boxAnimationId}
                  />
                </span>
              </div>
            )}
          </div>

          {videoPath && (
            <div className="caption-player-controls">
              <button type="button" className="button button-primary" onClick={togglePlay}>
                {playing ? <Pause size={15} /> : <Play size={15} />}
                {playing ? 'Jeda' : 'Putar'}
              </button>
              <span>
                {formatTimestamp(currentTime)} / {formatTimestamp(durationSeconds)}
              </span>
              <input
                type="range"
                min={0}
                max={Math.max(1, durationSeconds)}
                step={0.1}
                value={Math.min(currentTime, Math.max(1, durationSeconds))}
                aria-label="Posisi putar video"
                onChange={(event) => seekTo(Number(event.target.value))}
              />
            </div>
          )}

          <p className="caption-preview-hint">
            Seret caption di frame ke mana saja. Posisi sekarang X {placement.xPercent}% · Y{' '}
            {placement.yPercent}% · skala {placement.scalePercent}%. Pratinjau mengikuti
            saklar: {combinationLabel}.
            {frameSegment
              ? ' Kata aktif menyala mengikuti suara.'
              : ' Ini teks contoh sampai transkrip dibuat.'}
          </p>
          <label className="caption-safe-toggle">
            <input
              type="checkbox"
              checked={showSafeZone}
              onChange={(event) => setShowSafeZone(event.target.checked)}
            />
            Tampilkan panduan zona aman (bawah 35% · rel kanan 14% · tab atas 8%)
          </label>
        </aside>

        <div className="caption-steps-column">
          {/* 1 · Masukkan Video */}
          <section className="caption-step-panel" id="caption-step-1">
            <h3>1 · Video bahan</h3>
            <div className="form-field">
              <span>Video yang sudah jadi</span>
              <div className="path-field">
                <input
                  value={draftPath}
                  onChange={(event) => setDraftPath(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') applyVideoPath(draftPath)
                  }}
                  placeholder="C:\videos\video-zeegy.mp4"
                  spellCheck={false}
                  aria-label="Path video bahan"
                />
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => void handlePickVideo()}
                >
                  <FolderOpen size={15} /> {videoPath ? 'Ganti Video' : 'Pilih Video…'}
                </button>
                <button
                  type="button"
                  className="button"
                  onClick={() => applyVideoPath(draftPath)}
                  disabled={!draftPath.trim() || draftPath.trim() === videoPath}
                >
                  Pakai Video Ini
                </button>
              </div>
              <small>
                Bisa pilih file, atau tempel path-nya manual lalu tekan Pakai Video Ini.
              </small>
            </div>
            {videoPath && (
              <div className="caption-video-info">
                <Clapperboard size={22} />
                <div>
                  <strong>{fileName(videoPath)}</strong>
                  <small>
                    {probing
                      ? 'Membaca info video…'
                      : probe
                        ? `${probe.width} × ${probe.height} · ${formatDuration(probe.durationSeconds)} · ${Math.round(probe.fps)} FPS · ${
                            probe.hasAudio ? 'audio ada' : 'tidak ada audio'
                          }`
                        : 'Info video belum terbaca.'}
                  </small>
                </div>
                {probe && (
                  <span className="caption-ready-badge">
                    <Check size={13} /> Siap
                  </span>
                )}
              </div>
            )}
          </section>

          {/* 2 · Transkrip & Perbaiki */}
          <section className="caption-step-panel" id="caption-step-2">
            <h3>2 · Transkrip &amp; perbaiki</h3>
            <p className="caption-step-hint">
              Suara video diubah jadi teks per segmen + kata pakai Whisper. Klik segmen untuk
              lompat ke detiknya di video, edit teksnya, atau minta AI membetulkan ejaannya.
            </p>
            <div className="captions-actions">
              <button
                type="button"
                className="button button-primary"
                onClick={() => void handleTranscribe()}
                disabled={Boolean(busy) || !videoPath || probe?.hasAudio === false}
              >
                <Sparkles size={15} />
                {busy === 'transcribe'
                  ? 'Mentranskrip… (sebanding durasi video)'
                  : segments.length > 0
                    ? 'Transkrip Ulang'
                    : 'Transkrip Suara Video'}
              </button>
              {segments.length > 0 && (
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => void handleAiFix()}
                  disabled={Boolean(busy)}
                >
                  <Sparkles size={15} />
                  {busy === 'ai' ? 'AI memeriksa…' : 'Perbaiki dengan AI'}
                </button>
              )}
              {segments.length > 0 && (
                <span className="caption-step-hint">
                  {segments.length} segmen · durasi {formatTimestamp(durationSeconds)}
                </span>
              )}
            </div>
            {!videoPath && (
              <p className="caption-step-hint">Masukkan video dulu di langkah 1.</p>
            )}
            {probe?.hasAudio === false && (
              <p className="caption-warning">
                <TriangleAlert size={14} /> Video ini tidak ada audionya, jadi tidak bisa
                ditranskrip. Tambahkan segmen caption manual di bawah.
              </p>
            )}
            {proposalCount > 0 && (
              <div className="captions-actions">
                <span className="caption-step-hint">
                  AI mengusulkan koreksi di {proposalCount} segmen. Timestamp tidak diubah dan
                  tidak ada yang diterapkan otomatis — terima atau tolak per segmen.
                </span>
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => Object.keys(proposals).forEach(acceptProposal)}
                >
                  Terima Semua Usulan
                </button>
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => setProposals({})}
                >
                  Tolak Semua
                </button>
              </div>
            )}

            {segments.length > 0 && (
              <div className="clipper-segments caption-segments" ref={listRef}>
                {segments.map((segment) => {
                  const proposal = proposals[segment.id]
                  const isActive = activeSegment?.id === segment.id
                  return (
                    <article
                      key={segment.id}
                      data-segment={segment.id}
                      className={
                        isActive ? 'clipper-segment clipper-segment-active' : 'clipper-segment'
                      }
                    >
                      <button
                        type="button"
                        className="clipper-segment-time"
                        onClick={() => seekTo(segment.start, true)}
                        title="Lompat ke detik ini dan putar"
                      >
                        {formatTimestamp(segment.start)}–{formatTimestamp(segment.end)}
                        {isActive && <span className="clipper-playing-badge">SEDANG DIPUTAR</span>}
                      </button>
                      {editingId === segment.id ? (
                        <div className="caption-segment-edit">
                          <textarea
                            autoFocus
                            rows={2}
                            value={editText}
                            aria-label={`Teks segmen ${formatTimestamp(segment.start)}`}
                            onChange={(event) => setEditText(event.target.value)}
                          />
                          <div className="caption-segment-times">
                            <label>
                              Mulai (detik)
                              <input
                                type="number"
                                min={0}
                                step={0.1}
                                value={editStart}
                                onChange={(event) => setEditStart(Number(event.target.value))}
                              />
                            </label>
                            <label>
                              Selesai (detik)
                              <input
                                type="number"
                                min={0}
                                step={0.1}
                                value={editEnd}
                                onChange={(event) => setEditEnd(Number(event.target.value))}
                              />
                            </label>
                          </div>
                          <div className="clipper-segment-actions">
                            <button
                              type="button"
                              className="button button-primary"
                              onClick={() => saveEdit(segment.id)}
                            >
                              <Check size={14} /> Simpan
                            </button>
                            <button
                              type="button"
                              className="button button-secondary"
                              onClick={() => setEditingId(null)}
                            >
                              <X size={14} /> Batal
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <p onClick={() => seekTo(segment.start, true)}>
                            {segment.words.length > 0
                              ? segment.words.map((word, index) => (
                                  <span
                                    key={index}
                                    className={
                                      isActive &&
                                      currentTime >= word.start &&
                                      currentTime < word.end
                                        ? 'clipper-word-active'
                                        : undefined
                                    }
                                  >
                                    {word.word}{' '}
                                  </span>
                                ))
                              : segment.text}
                          </p>
                          <div className="clipper-segment-actions">
                            <button
                              type="button"
                              className="button button-secondary"
                              onClick={() => startEdit(segment)}
                            >
                              Edit Manual
                            </button>
                            <button
                              type="button"
                              className="button button-secondary"
                              onClick={() => deleteSegment(segment.id)}
                            >
                              <Trash2 size={14} /> Hapus Segmen
                            </button>
                          </div>
                        </>
                      )}
                      {proposal && (
                        <div className="clipper-proposal">
                          <p>
                            {diffWords(segment.text, proposal).map((part, index) =>
                              part.kind === 'same' ? (
                                <span key={index}>{part.text} </span>
                              ) : part.kind === 'removed' ? (
                                <del key={index} className="clipper-diff-removed">
                                  {part.text}{' '}
                                </del>
                              ) : (
                                <ins key={index} className="clipper-diff-added">
                                  {part.text}{' '}
                                </ins>
                              ),
                            )}
                          </p>
                          <div className="clipper-segment-actions">
                            <button
                              type="button"
                              className="button button-primary"
                              onClick={() => acceptProposal(segment.id)}
                            >
                              <Check size={14} /> Terima
                            </button>
                            <button
                              type="button"
                              className="button button-secondary"
                              onClick={() => rejectProposal(segment.id)}
                            >
                              <X size={14} /> Tolak
                            </button>
                          </div>
                        </div>
                      )}
                    </article>
                  )
                })}
              </div>
            )}

            <div className="caption-manual-segment">
              <strong>Tambah segmen manual</strong>
              <small>
                Untuk video tanpa suara, atau kalimat yang kelewat transkrip. Katanya disebar
                otomatis di rentang waktunya.
              </small>
              <div className="caption-manual-row">
                <label>
                  Mulai (detik)
                  <input
                    type="number"
                    min={0}
                    step={0.1}
                    value={manualStart}
                    onChange={(event) => setManualStart(event.target.value)}
                  />
                </label>
                <label>
                  Selesai (detik)
                  <input
                    type="number"
                    min={0}
                    step={0.1}
                    value={manualEnd}
                    onChange={(event) => setManualEnd(event.target.value)}
                  />
                </label>
                <label className="caption-manual-text">
                  Teks caption
                  <input
                    type="text"
                    value={manualText}
                    placeholder="mis. cek keranjang kiri bawah"
                    onChange={(event) => setManualText(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') addManualSegment()
                    }}
                  />
                </label>
                <button type="button" className="button button-secondary" onClick={addManualSegment}>
                  <Plus size={15} /> Tambah Segmen
                </button>
              </div>
            </div>
          </section>

          {/* 3 · Pilih gaya caption: saklar model + saklar animasi */}
          <section className="caption-step-panel caption-step3-mini" id="caption-step-3">
            <div className="captions-gallery-head">
              <div>
                <h3>3 · Pilih gaya caption</h3>
                <p>
                  Model dan animasi dipilih masing-masing. Nyalakan yang mau dipakai saja;
                  pratinjau nempel di frame video sebelah kiri.
                </p>
              </div>
              <label className="form-field captions-preview-text-field">
                <span>Teks contoh kartu</span>
                <input
                  type="text"
                  value={previewText}
                  onChange={(event) => setPreviewText(event.target.value)}
                  placeholder={DEFAULT_PREVIEW_TEXT}
                />
              </label>
            </div>

            <div className="caption-combination-row">
              <span>Kombinasi:</span>
              {(
                [
                  { id: 'model', label: 'Model saja' },
                  { id: 'animasi', label: 'Animasi saja' },
                  { id: 'keduanya', label: 'Keduanya' },
                  { id: 'polos', label: 'Polos' },
                ] as const
              ).map((item) => (
                <span
                  key={item.id}
                  className={`caption-combination-chip${
                    combination === item.id ? ' caption-combination-active' : ''
                  }`}
                >
                  {combination === item.id ? <Check size={11} /> : null} {item.label}
                </span>
              ))}
              <strong>Render: {combinationLabel}</strong>
            </div>

            <div className="caption-section-row">
              <h4>Model Caption</h4>
              <span>
                {useModel
                  ? `Terpilih: ${selectedPreset?.name ?? '—'}`
                  : 'Saklar mati · gaya polos dipakai'}
              </span>
              <MiniSwitch
                checked={useModel}
                onChange={setUseModel}
                label="Pakai model caption"
              />
            </div>

            <div
              className={`captions-category-filter${useModel ? '' : ' caption-gallery-disabled'}`}
              role="group"
              aria-label="Filter kategori preset"
            >
              <button
                type="button"
                className={`captions-chip${categoryFilter === 'all' ? ' captions-chip-active' : ''}`}
                disabled={!useModel}
                onClick={() => setCategoryFilter('all')}
              >
                Semua
              </button>
              {categories.map((category) => (
                <button
                  key={category}
                  type="button"
                  className={`captions-chip${
                    categoryFilter === category ? ' captions-chip-active' : ''
                  }`}
                  disabled={!useModel}
                  onClick={() => setCategoryFilter(category)}
                >
                  {CAPTION_CATEGORY_LABELS[category] ?? category}
                </button>
              ))}
            </div>

            {presets.length === 0 ? (
              <p className="captions-gallery-empty">Memuat preset…</p>
            ) : (
              <div
                className={`captions-gallery caption-flow-gallery caption-mini-gallery${
                  useModel ? '' : ' caption-gallery-disabled'
                }`}
              >
                {visiblePresets.map((preset) => {
                  const selected = preset.id === presetId
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      className={`caption-card${selected ? ' caption-card-selected' : ''}`}
                      disabled={!useModel}
                      onClick={() => selectPreset(preset)}
                      aria-pressed={selected}
                      title={`${preset.name} · ${CAPTION_CATEGORY_LABELS[preset.category] ?? preset.category} · ${preset.fontFamily} · ${preset.wordsPerLine} kata/baris`}
                    >
                      <span className="caption-card-stage">
                        <CaptionPreview
                          preset={preset}
                          words={sampleWords.length > 0 ? sampleWords : ['caption']}
                          activeWord={sampleActiveWord}
                          baseFontSize={13}
                        />
                        {selected && (
                          <span className="caption-card-check">
                            <Check size={13} />
                          </span>
                        )}
                      </span>
                      <span className="caption-card-meta">
                        <strong>{preset.name}</strong>
                      </span>
                    </button>
                  )
                })}
              </div>
            )}
            {useModel && selectedPreset && (
              <p className="caption-step-hint">
                Terpilih: <strong>{selectedPreset.name}</strong> · {selectedPreset.fontFamily} ·{' '}
                {CAPTION_CATEGORY_LABELS[selectedPreset.category] ?? selectedPreset.category}
              </p>
            )}

            <div className="caption-placement">
              <div className="caption-placement-head">
                <strong title="Posisi caption">Posisi</strong>
                <small>
                  Seret langsung di frame, atau atur presisi di sini. Bawaan aman X 45% · Y 58%.
                </small>
                <button
                  type="button"
                  className="button button-secondary"
                  title="Kembalikan ke posisi aman X 45% · Y 58%"
                  onClick={() => setPlacement(SAFE_PLACEMENT)}
                >
                  <RotateCcw size={13} /> Aman
                </button>
                <div className="caption-align-group" role="group" aria-label="Perataan caption">
                  {(
                    [
                      { value: 'kiri', label: 'Kiri', Icon: AlignLeft },
                      { value: 'tengah', label: 'Tengah', Icon: AlignCenter },
                      { value: 'kanan', label: 'Kanan', Icon: AlignRight },
                    ] as const
                  ).map(({ value, label, Icon }) => (
                    <button
                      key={value}
                      type="button"
                      className={`captions-chip${
                        placement.align === value ? ' captions-chip-active' : ''
                      }`}
                      aria-pressed={placement.align === value}
                      aria-label={`Perataan ${label}`}
                      title={`Perataan ${label}`}
                      onClick={() => setPlacement((prev) => ({ ...prev, align: value }))}
                    >
                      <Icon size={13} />
                    </button>
                  ))}
                </div>
              </div>
              <div className="caption-placement-controls">
              <PlacementRow
                label="Geser X"
                value={placement.xPercent}
                min={0}
                max={100}
                unit="%"
                onChange={(xPercent) => setPlacement((prev) => ({ ...prev, xPercent }))}
              />
              <PlacementRow
                label="Geser Y"
                value={placement.yPercent}
                min={0}
                max={100}
                unit="%"
                onChange={(yPercent) => setPlacement((prev) => ({ ...prev, yPercent }))}
              />
              <PlacementRow
                label="Skala"
                value={placement.scalePercent}
                min={50}
                max={250}
                step={1}
                unit="%"
                onChange={(scalePercent) =>
                  setPlacement((prev) => ({ ...prev, scalePercent: Math.round(scalePercent) }))
                }
              />
              </div>
              {inCartZone && (
                <p className="caption-warning" role="alert">
                  <TriangleAlert size={14} /> Caption masuk zona keranjang produk (Y di atas
                  65%). Di TikTok/Shopee bagian itu ketutup kartu produk — naikkan ke Y 65% atau
                  lebih kecil biar tetap terbaca.
                </p>
              )}
            </div>
            <TextAnimationGallery
              selectedId={animationId}
              onSelect={selectAnimation}
              disabled={!useAnimation}
              headerRight={
                <MiniSwitch
                  checked={useAnimation}
                  onChange={setUseAnimation}
                  label="Pakai animasi teks"
                />
              }
            />

            <div className="caption-section-row">
              <h4>Animasi Kotak</h4>
              <span>Kotak di belakang teks ikut hidup; render mengikuti pilihan ini.</span>
            </div>
            <div className="caption-box-chips" role="group" aria-label="Animasi kotak">
              {BOX_ANIMATIONS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`caption-box-chip${boxAnimationId === item.id ? ' caption-box-chip-selected' : ''}`}
                  aria-pressed={boxAnimationId === item.id}
                  title={`${item.name} · ${item.hint}`}
                  onClick={() => setBoxAnimationId(item.id)}
                >
                  <span className={`caption-box-demo caption-box-demo-${item.id}`} aria-hidden="true">
                    <span>pegal</span> <span>pegangin</span>
                  </span>
                  <strong>{item.name}</strong>
                  <small>{item.hint}</small>
                  {boxAnimationId === item.id && (
                    <span className="caption-card-check">
                      <Check size={13} />
                    </span>
                  )}
                </button>
              ))}
            </div>
          </section>

          {/* 4 · Render MP4 */}
          <section className="caption-step-panel" id="caption-step-4">
            <h3>4 · Render MP4 dengan caption</h3>
            <p className="caption-step-hint">
              Caption dibakar ke video sesuai saklar ({combinationLabel}) dan posisi
              pilihanmu; audio asli dipertahankan.
            </p>
            <div className="form-field">
              <span>Simpan hasil sebagai</span>
              <div className="path-field">
                <input
                  value={outputPath}
                  onChange={(event) => setOutputPath(event.target.value)}
                  placeholder="C:\videos\video-zeegy-caption.mp4"
                  spellCheck={false}
                  aria-label="Path hasil render"
                />
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => void handlePickOutput()}
                >
                  <FolderOpen size={15} /> Pilih Lokasi Simpan…
                </button>
              </div>
              <small>Boleh dikosongkan — nanti ditanya lokasi simpannya saat render.</small>
            </div>

            {renderProgress !== null && (
              <div className="caption-render-progress">
                <div
                  className="caption-progress-track"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={renderProgress}
                  aria-label="Progress render caption"
                >
                  <div
                    className="caption-progress-fill"
                    style={{ width: `${renderProgress}%` }}
                  />
                </div>
                <small>
                  {busy === 'render'
                    ? `Merender… ${renderProgress}% · caption dibakar ke video, audio asli dipertahankan.`
                    : `Render ${renderProgress}% selesai.`}
                </small>
              </div>
            )}

            <div className="captions-actions">
              <button
                type="button"
                className="button button-primary"
                onClick={() => void handleRender()}
                disabled={Boolean(busy) || !videoPath || segments.length === 0 || (useModel && !presetId)}
              >
                <Captions size={15} />
                {busy === 'render' ? 'Merender…' : 'Render MP4 + Caption'}
              </button>
              <button
                type="button"
                className="button button-secondary"
                onClick={() => void handleExportAss()}
                disabled={Boolean(busy) || segments.length === 0 || (useModel && !presetId)}
              >
                <Download size={15} />
                {busy === 'ass' ? 'Membuat .ass…' : 'Ekspor File .ass Saja'}
              </button>
              <button
                type="button"
                className="button button-secondary"
                onClick={handleExportSrt}
                disabled={segments.length === 0}
              >
                <Download size={15} /> Ekspor File .srt
              </button>
              {(renderResult || outputPath.trim()) && (
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => void handleOpenOutputFolder()}
                  disabled={Boolean(busy)}
                >
                  <FolderOpen size={15} /> Buka Folder Output
                </button>
              )}
            </div>
            {segments.length === 0 && (
              <p className="caption-step-hint">
                Render dan ekspor aktif setelah ada segmen di langkah 2.
              </p>
            )}

            {renderResult && (
              <div className="caption-render-result">
                <strong>
                  <Check size={15} /> Selesai: {fileName(renderResult.outputPath)}
                </strong>
                <small>
                  {renderResult.width} × {renderResult.height} ·{' '}
                  {formatDuration(renderResult.durationSeconds)} ·{' '}
                  {renderResult.hasAudio ? 'audio asli masuk' : 'tanpa audio'}
                </small>
                <code>{renderResult.outputPath}</code>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}
