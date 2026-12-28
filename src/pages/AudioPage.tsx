import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { convertFileSrc, isTauri } from '@tauri-apps/api/core'
import {
  AudioLines,
  ClipboardPaste,
  Copy,
  CopyPlus,
  Crop,
  Ear,
  Flag,
  FlagOff,
  FolderOpen,
  Gauge,
  Maximize,
  Moon,
  Pause,
  Play,
  Redo2,
  Repeat,
  Save,
  Scissors,
  Send,
  SkipBack,
  SkipForward,
  Sparkles,
  Split,
  Square,
  SquarePlay,
  Trash2,
  TriangleAlert,
  TrendingDown,
  TrendingUp,
  Undo2,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import {
  analyzeAudio,
  listAudioPresets,
  processAudio,
  type AudioAnalysis,
  type AudioPresets,
  type ProcessAudioResult,
} from '../lib/audio'
import {
  clipsDuration,
  clipsPeaks,
  clipsRangeGain,
  clipsToEditedSegments,
  clipsToProcessSegments,
  compactLevels,
  compactPeaks,
  deleteClipsRange,
  detectSilences,
  extractClips,
  formatSecondsClock,
  formatSecondsTenths,
  insertClipsAt,
  manualResultSeconds,
  mapSegmentsThrough,
  normalizeGainForRange,
  planKeepSegments,
  previewSchedule,
  remapClipsThroughKeep,
  resultTimeToWorking,
  shiftMarkersForDelete,
  shiftMarkersForInsert,
  silenceClipsRange,
  splitClipsAt,
  touchClipsRange,
  workingTimeToResult,
  type ManualClip,
  type ManualSegment,
  type SplitKeep,
} from '../lib/audioEdit'
import { pickFile, pickSavePath } from '../lib/filePicker'
import './audio.css'

function formatDb(value: number | null, unit: string): string {
  return value === null ? '—' : `${value.toFixed(1)} ${unit}`
}

/** Usulan "<nama>-bersih.wav" di samping file masuk (hasil selalu WAV). */
function suggestedOutputPath(inputPath: string): string {
  const trimmed = inputPath.trim()
  if (!trimmed) return ''
  return /\.(wav|mp3|m4a|aac)$/i.test(trimmed)
    ? trimmed.replace(/\.(wav|mp3|m4a|aac)$/i, '-bersih.wav')
    : `${trimmed}-bersih.wav`
}

function fileName(path: string): string {
  return path.split(/[\\/]/).pop() || path
}

type PresetId = 'bersih' | 'keras' | 'lembut'
type PlaybackSource = 'asli' | 'hasil' | 'bagian'

interface PlaybackState {
  which: PlaybackSource
  buffer: AudioBuffer
  segments: ManualSegment[]
  mapping: ManualSegment[] | null
  startResult: number
  stopResult: number | null
  startedAt: number
  final: boolean
  signature: string
}

/** Keadaan edit sebelum satu perubahan, untuk Urungkan. */
interface EditSnapshot {
  committedSegments: ManualSegment[] | null
  manualClips: ManualClip[]
  markers: number[]
  trimStart: number
  trimEnd: number
  splitAt: number | null
  splitKeep: SplitKeep
  playhead: number
  selection: { start: number; end: number } | null
  mode: 'otomatis' | 'manual'
  removeSilence: boolean
  sensitivity: number
  presetId: PresetId | null
  humRemoval: boolean
  noiseReduction: boolean
  breathReduction: boolean
  eqPreset: string
  compressorPreset: string
  mastering: boolean
  targetLufs: number
}

const PRESET_CARDS: { id: PresetId; name: string; hint: string }[] = [
  { id: 'bersih', name: 'Bersihkan suara', hint: 'Hilangkan dengung, noise, dan napas. Keras suara tetap.' },
  { id: 'keras', name: 'Keras standar posting', hint: 'Bersihkan + ratakan ke −14 LUFS, siap posting.' },
  { id: 'lembut', name: 'Lembut', hint: 'Bersihkan pelan, suara tetap natural.' },
]

export function AudioPage() {
  const navigate = useNavigate()
  const [presets, setPresets] = useState<AudioPresets | null>(null)
  const [inputPath, setInputPath] = useState('')
  const [outputPath, setOutputPath] = useState('')
  const [analysis, setAnalysis] = useState<AudioAnalysis | null>(null)
  const [analyzing, setAnalyzing] = useState(false)
  const [trimStart, setTrimStart] = useState(0)
  const [trimEnd, setTrimEnd] = useState(0)
  const [playhead, setPlayhead] = useState(0)
  const [sensitivity, setSensitivity] = useState(55)
  const [removeSilence, setRemoveSilence] = useState(true)
  const [splitAt, setSplitAt] = useState<number | null>(null)
  const [splitKeep, setSplitKeep] = useState<SplitKeep>('keduanya')
  const [presetId, setPresetId] = useState<PresetId | null>('keras')
  const [humRemoval, setHumRemoval] = useState(true)
  const [noiseReduction, setNoiseReduction] = useState(true)
  const [breathReduction, setBreathReduction] = useState(false)
  const [eqPreset, setEqPreset] = useState('affiliate_shorts')
  const [compressorPreset, setCompressorPreset] = useState('affiliate')
  const [mastering, setMastering] = useState(true)
  const [targetLufs, setTargetLufs] = useState(-14)
  const [result, setResult] = useState<ProcessAudioResult | null>(null)
  const [resultSignature, setResultSignature] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [playing, setPlaying] = useState<PlaybackSource | null>(null)
  const [paused, setPaused] = useState(false)
  const [mode, setMode] = useState<'otomatis' | 'manual'>('otomatis')
  const [manualClips, setManualClips] = useState<ManualClip[]>([])
  // Potongan file asli yang membentuk garis waktu kerja. Null = belum
  // ada blok merah yang dihapus permanen, garis waktu = file asli.
  // Sesudah "Hapus blok merah sekarang", waveform/durasi rapat dan
  // semua edit (otomatis/manual) bekerja di garis waktu rapat ini;
  // proses memetakannya kembali ke file asli sekali saja.
  const [committedSegments, setCommittedSegments] = useState<ManualSegment[] | null>(null)
  const [editHistory, setEditHistory] = useState<EditSnapshot[]>([])
  const [redoHistory, setRedoHistory] = useState<EditSnapshot[]>([])
  const [clipboard, setClipboard] = useState<ManualClip[]>([])
  const [markers, setMarkers] = useState<number[]>([])
  const [loopSelection, setLoopSelection] = useState(false)
  const [zoom, setZoom] = useState(1)
  const [viewStart, setViewStart] = useState(0)
  const [selection, setSelection] = useState<{ start: number; end: number } | null>(null)
  const audioContextRef = useRef<AudioContext | null>(null)
  const bufferCacheRef = useRef(new Map<string, Promise<AudioBuffer>>())
  const playbackSourcesRef = useRef<AudioBufferSourceNode[]>([])
  const playbackRef = useRef<PlaybackState | null>(null)
  const waveRef = useRef<HTMLDivElement | null>(null)
  const dragRef = useRef<'awal' | 'akhir' | 'seek' | 'pilih' | 'pilih-awal' | 'pilih-akhir' | null>(null)
  const selectAnchorRef = useRef(0)
  const selectMovedRef = useRef(false)
  const playbackStartRef = useRef(0)
  const analyzedPathRef = useRef('')

  useEffect(() => {
    listAudioPresets()
      .then(setPresets)
      .catch((loadError: unknown) => {
        setError(
          `Preset audio gagal dimuat: ${loadError instanceof Error ? loadError.message : String(loadError)}`,
        )
      })
  }, [])

  const sourceDuration = analysis?.durationSeconds ?? 0
  const baseSegments = useMemo<ManualSegment[]>(
    () =>
      committedSegments ??
      (analysis ? [{ start: 0, end: sourceDuration }] : []),
    [committedSegments, analysis, sourceDuration],
  )
  // Durasi garis waktu kerja: sesudah blok merah dihapus, ini durasi
  // rapatnya dan semua kontrol memakai angka ini.
  const duration = manualResultSeconds(baseSegments)
  const workingLevels = useMemo(
    () =>
      analysis
        ? compactLevels(analysis.levelsDb, analysis.frameSeconds, baseSegments)
        : [],
    [analysis, baseSegments],
  )
  const displayPeaks = useMemo(
    () =>
      analysis ? compactPeaks(analysis.peaks, sourceDuration, baseSegments) : [],
    [analysis, sourceDuration, baseSegments],
  )
  const manualDuration = clipsDuration(manualClips)
  const activeDuration = mode === 'manual' && analysis ? manualDuration : duration
  const editedPeaks = useMemo(
    () => (analysis ? clipsPeaks(manualClips, displayPeaks, duration) : []),
    [analysis, manualClips, displayPeaks, duration],
  )
  const activePeaks = mode === 'manual' ? editedPeaks : displayPeaks
  const tallestPeak = useMemo(() => Math.max(...activePeaks, 0.001), [activePeaks])
  const viewDuration = activeDuration > 0 ? activeDuration / zoom : 0
  const clampedViewStart = Math.min(
    Math.max(0, viewStart),
    Math.max(0, activeDuration - viewDuration),
  )
  const silences = useMemo(
    () =>
      analysis
        ? detectSilences(
            workingLevels,
            analysis.frameSeconds,
            duration,
            sensitivity,
          )
        : [],
    [analysis, workingLevels, duration, sensitivity],
  )
  const plan = useMemo(
    () =>
      analysis && mode === 'manual'
        ? {
            segments: clipsToEditedSegments(manualClips),
            resultSeconds: manualDuration,
            removedSilenceSeconds: Math.max(0, duration - manualDuration),
          }
        : analysis
          ? planKeepSegments({
            durationSeconds: duration,
            trimStart,
            trimEnd: trimEnd || duration,
            silences,
            removeSilence,
            sensitivity,
              splitAt,
              splitKeep,
            })
          : null,
    [analysis, mode, manualClips, manualDuration, duration, trimStart, trimEnd, silences, removeSilence, sensitivity, splitAt, splitKeep],
  )
  // Rencana hapus blok merah: selalu membuang hening terdeteksi,
  // walau saklar buang hening otomatis sedang mati, karena klik
  // tombolnya sendiri adalah perintah menghapus.
  const redPlan = useMemo(
    () =>
      analysis
        ? planKeepSegments({
            durationSeconds: duration,
            trimStart,
            trimEnd: trimEnd || duration,
            silences,
            removeSilence: true,
            sensitivity,
            splitAt,
            splitKeep,
          })
        : null,
    [analysis, duration, trimStart, trimEnd, silences, sensitivity, splitAt, splitKeep],
  )
  // Segmen yang dikirim ke proses: rencana garis waktu kerja dipetakan
  // ke file asli. Blok merah yang sudah dihapus permanen ada di
  // baseSegments, jadi tidak dibuang lagi di sini.
  const processSegments = useMemo(
    () =>
      !plan
        ? []
        : mode === 'manual'
          ? clipsToProcessSegments(manualClips, baseSegments, sourceDuration)
          : mapSegmentsThrough(plan.segments, baseSegments),
    [plan, mode, manualClips, baseSegments, sourceDuration],
  )
  const signature = JSON.stringify({
    inputPath, outputPath, mode, plan: processSegments, humRemoval, noiseReduction,
    breathReduction, eqPreset, compressorPreset, mastering, targetLufs,
  })
  const resultFresh = result !== null && resultSignature === signature

  async function runAnalyze(path: string) {
    if (!isTauri() || !/\.(wav|mp3|m4a|aac)$/i.test(path.trim())) return
    setAnalyzing(true)
    setError('')
    try {
      const loaded = await analyzeAudio(path.trim())
      analyzedPathRef.current = path.trim()
      stopAudio()
      setAnalysis(loaded)
      setTrimStart(0)
      setTrimEnd(loaded.durationSeconds)
      setPlayhead(0)
      setSplitAt(null)
      setSplitKeep('keduanya')
      setManualClips([{ sourceStart: 0, sourceEnd: loaded.durationSeconds }])
      setCommittedSegments(null)
      setEditHistory([])
      setRedoHistory([])
      setClipboard([])
      setMarkers([])
      setLoopSelection(false)
      setZoom(1)
      setViewStart(0)
      setSelection(null)
      setResult(null)
      if (!outputPath.trim()) setOutputPath(suggestedOutputPath(path))
    } catch (analyzeError) {
      setAnalysis(null)
      setError(analyzeError instanceof Error ? analyzeError.message : String(analyzeError))
    } finally {
      setAnalyzing(false)
    }
  }

  // Path diketik manual: baca otomatis setelah berhenti mengetik.
  useEffect(() => {
    const path = inputPath.trim()
    if (!path || path === analyzedPathRef.current) return
    const timer = window.setTimeout(() => void runAnalyze(path), 700)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inputPath])

  async function handlePickInput() {
    const picked = await pickFile(
      [{ name: 'File suara', extensions: ['wav', 'mp3', 'm4a', 'aac'] }],
      { title: 'Pilih file suara yang mau dibersihkan', defaultPath: inputPath },
    )
    if (picked) {
      setInputPath(picked)
      setOutputPath(suggestedOutputPath(picked))
      void runAnalyze(picked)
    }
  }

  async function handlePickOutput() {
    const picked = await pickSavePath([{ name: 'Audio WAV', extensions: ['wav'] }], {
      title: 'Simpan hasil sebagai',
      defaultPath: outputPath.trim() || suggestedOutputPath(inputPath),
    })
    if (picked) setOutputPath(picked)
  }

  function applyPreset(id: PresetId) {
    if (id !== presetId) pushHistory()
    setPresetId(id)
    if (id === 'bersih') {
      setHumRemoval(true); setNoiseReduction(true); setBreathReduction(true)
      setMastering(false); setEqPreset('affiliate_shorts'); setCompressorPreset('')
    } else if (id === 'keras') {
      setHumRemoval(true); setNoiseReduction(true); setBreathReduction(false)
      setMastering(true); setTargetLufs(-14)
      setEqPreset('affiliate_shorts'); setCompressorPreset('affiliate')
    } else {
      setHumRemoval(true); setNoiseReduction(false); setBreathReduction(false)
      setMastering(true); setTargetLufs(-16)
      setEqPreset('storytelling'); setCompressorPreset('storytelling')
    }
  }

  function audioContext(): AudioContext {
    if (!audioContextRef.current) audioContextRef.current = new AudioContext()
    return audioContextRef.current
  }

  /**
   * Decode file sumber sekali lalu cache di memori. Operasi edit
   * sesudahnya hanya mengubah daftar segmen; Play menjadwalkan
   * potongan buffer ini, jadi tidak ada render/sidecar per operasi
   * seperti Audacity. Sidecar hanya untuk hasil final/kirim/ekspor.
   */
  function loadBuffer(path: string, cacheKey: string): Promise<AudioBuffer> {
    const cache = bufferCacheRef.current
    const cached = cache.get(cacheKey)
    if (cached) {
      // Tandai paling baru dipakai (urutan Map = urutan sisip).
      cache.delete(cacheKey)
      cache.set(cacheKey, cached)
      return cached
    }
    const loading = (async () => {
      const response = await fetch(convertFileSrc(path))
      if (!response.ok) throw new Error('File suara gagal dibaca untuk diputar.')
      return audioContext().decodeAudioData(await response.arrayBuffer())
    })()
    cache.set(cacheKey, loading)
    loading.catch(() => cache.delete(cacheKey))
    // Batas 2 buffer (sumber + hasil final): buffer ter-decode itu
    // PCM mentah, voice over 45 dtk stereo 48 kHz saja ~17 MB.
    // Tanpa batas, tiap ganti file dan tiap signature hasil final
    // menumpuk buffer baru seumur halaman.
    while (cache.size > 2) {
      const oldest = cache.keys().next().value
      if (oldest === undefined || oldest === cacheKey) break
      cache.delete(oldest)
    }
    return loading
  }

  // Tutup halaman: hentikan sumber bunyi, buang cache buffer, dan
  // tutup AudioContext supaya tidak ada yang tertahan di latar.
  useEffect(() => () => {
    for (const source of playbackSourcesRef.current) {
      try { source.stop() } catch { /* sudah berhenti */ }
      source.disconnect()
    }
    playbackSourcesRef.current = []
    bufferCacheRef.current.clear()
    void audioContextRef.current?.close().catch(() => {})
    audioContextRef.current = null
  }, [])

  function stopSources() {
    for (const source of playbackSourcesRef.current) {
      try { source.stop() } catch { /* sudah berhenti */ }
      source.disconnect()
    }
    playbackSourcesRef.current = []
  }

  function stopAudio() {
    stopSources()
    playbackRef.current = null
    setPlaying(null)
    setPaused(false)
  }

  async function handleProcess(): Promise<ProcessAudioResult | null> {
    if (!plan || plan.segments.length === 0) {
      setError('Tidak ada bagian suara yang disimpan. Periksa trim dan buang hening.')
      return null
    }
    const output = outputPath.trim() || suggestedOutputPath(inputPath)
    if (output.toLowerCase() === inputPath.trim().toLowerCase()) {
      setError('File hasil tidak boleh sama dengan file asli. Pilih nama hasil lain.')
      return null
    }
    // Putaran final lama berhenti sebelum file hasil ditimpa; buffer
    // pratinjau sumber di memori tidak terkunci file dan tetap aman.
    if (playbackRef.current?.final) stopAudio()
    setBusy(true)
    setError('')
    try {
      const processed = await processAudio({
        inputPath: inputPath.trim(),
        outputPath: output,
        keepSegments: processSegments,
        humRemoval,
        noiseReduction,
        breathReduction,
        eqPreset: eqPreset || null,
        compressorPreset: compressorPreset || null,
        mastering,
        targetLufs,
        maxTruePeakDbtp: -1,
      })
      setResult(processed)
      setResultSignature(signature)
      return processed
    } catch (processError) {
      setError(processError instanceof Error ? processError.message : String(processError))
      return null
    } finally {
      setBusy(false)
    }
  }

  async function startPlayback(state: Omit<PlaybackState, 'startedAt'>, startResult: number) {
    const ctx = audioContext()
    stopSources()
    const startedAt = ctx.currentTime + 0.03
    const pieces = previewSchedule(state.segments, startResult, state.stopResult)
    if (pieces.length === 0) return false
    for (const piece of pieces) {
      const source = ctx.createBufferSource()
      source.buffer = state.buffer
      const gain = ctx.createGain()
      const at = startedAt + piece.delay
      const end = at + piece.duration
      let level = piece.gain
      if (piece.fadeInSeconds > 0 && piece.segmentOffset < piece.fadeInSeconds) {
        level *= piece.segmentOffset / piece.fadeInSeconds
        gain.gain.setValueAtTime(level, at)
        gain.gain.linearRampToValueAtTime(
          piece.gain,
          Math.min(end, at + piece.fadeInSeconds - piece.segmentOffset),
        )
      } else {
        gain.gain.setValueAtTime(level, at)
      }
      const fadeOutStart = piece.segmentDuration - piece.fadeOutSeconds
      const pieceEndOffset = piece.segmentOffset + piece.duration
      if (piece.fadeOutSeconds > 0 && pieceEndOffset > fadeOutStart) {
        const rampAt = at + Math.max(0, fadeOutStart - piece.segmentOffset)
        const startLevel = piece.gain * Math.min(1, Math.max(0,
          (piece.segmentDuration - Math.max(fadeOutStart, piece.segmentOffset)) / piece.fadeOutSeconds))
        gain.gain.setValueAtTime(startLevel, rampAt)
        gain.gain.linearRampToValueAtTime(
          piece.gain * Math.max(0, (piece.segmentDuration - pieceEndOffset) / piece.fadeOutSeconds),
          end,
        )
      }
      source.connect(gain).connect(ctx.destination)
      source.start(at, Math.min(piece.sourceStart, Math.max(0, state.buffer.duration - 0.01)), piece.duration)
      playbackSourcesRef.current.push(source)
    }
    playbackRef.current = { ...state, startResult, startedAt }
    playbackStartRef.current = state.mapping
      ? resultTimeToWorking(startResult, state.mapping)
      : startResult
    setPlayhead(playbackStartRef.current)
    setPlaying(state.which)
    setPaused(false)
    await ctx.resume()
    return true
  }

  function pauseAudio() {
    if (!playing || paused) return
    void audioContext().suspend()
    setPaused(true)
  }

  async function resumeAudio() {
    if (!playing || !paused) return
    await audioContext().resume()
    setPaused(false)
  }

  function seekTo(time: number) {
    const clamped = Math.min(activeDuration, Math.max(0, time))
    setPlayhead(clamped)
    const state = playbackRef.current
    if (!state) return
    if (state.which === 'bagian' && selection && clamped >= selection.end) {
      stopAudio()
      return
    }
    const resultTime = state.mapping
      ? workingTimeToResult(clamped, state.mapping)
      : clamped
    const wasPaused = paused
    void startPlayback(state, resultTime).then(async () => {
      if (wasPaused) {
        await audioContext().suspend()
        setPaused(true)
      }
    })
  }

  function stopTransport() {
    if (!playing) return
    const start = playbackStartRef.current
    stopAudio()
    setPlayhead(start)
  }

  async function playWhich(which: PlaybackSource, final = false) {
    setError('')
    if (playing === which && !paused && playbackRef.current?.final === final) {
      pauseAudio()
      return
    }
    if (playing === which && paused && playbackRef.current?.final === final) {
      await resumeAudio()
      return
    }
    if (!plan || !isTauri()) return
    if (which === 'asli' && mode === 'manual') which = 'hasil'
    let startWorking = playhead >= activeDuration ? 0 : playhead
    let stopWorking: number | null = null
    if (which === 'bagian') {
      if (!selection) return
      startWorking = selection.start
      stopWorking = selection.end
    }
    try {
      if (final && which === 'hasil') {
        // Satu-satunya jalur Play yang boleh memproses: dengar hasil
        // final (mastering). Signature sama = cache, tanpa proses ulang.
        const ready = resultFresh ? result : await handleProcess()
        if (!ready) return
        const durationResult = ready.durationAfterSeconds ?? plan.resultSeconds
        const startResult = startWorking >= activeDuration ? 0
          : workingTimeToResult(startWorking, plan.segments)
        const buffer = await loadBuffer(ready.outputPath, `final:${signature}`)
        await startPlayback({
          which, buffer,
          segments: [{ start: 0, end: Math.min(durationResult, buffer.duration) }],
          mapping: plan.segments, startResult, stopResult: null,
          final: true, signature,
        }, startResult)
        return
      }
      // Pratinjau edit: buffer sumber + segmen di memori, nol sidecar.
      const segments = which === 'asli' ? baseSegments : processSegments
      const mapping = which === 'asli' ? null : plan.segments
      const startResult = mapping ? workingTimeToResult(startWorking, mapping) : startWorking
      const stopResult = stopWorking === null ? null
        : mapping ? workingTimeToResult(stopWorking, mapping) : stopWorking
      if (stopResult !== null && stopResult <= startResult + 0.01) {
        setError('Bagian terpilih sudah terhapus dari hasil, jadi tidak ada yang diputar.')
        return
      }
      const buffer = await loadBuffer(inputPath.trim(), `sumber:${inputPath.trim()}`)
      await startPlayback({
        which, buffer, segments, mapping, startResult, stopResult,
        final: false, signature,
      }, startResult)
    } catch (playError) {
      setError(playError instanceof Error ? playError.message : 'Suara gagal diputar di aplikasi ini.')
      stopAudio()
    }
  }

  // Playhead dari jam WebAudio; tidak ada file hasil yang dibaca ulang.
  useEffect(() => {
    if (!playing || paused) return
    let frame = 0
    const tick = () => {
      const state = playbackRef.current
      const ctx = audioContextRef.current
      if (state && ctx) {
        const resultTime = state.startResult + Math.max(0, ctx.currentTime - state.startedAt)
        const total = state.segments.reduce((sum, s) => sum + Math.max(0, s.end - s.start), 0)
        const stopAt = state.stopResult ?? total
        if (resultTime >= stopAt) {
          if (state.which === 'bagian' && loopSelection && selection) {
            void startPlayback(state, workingTimeToResult(selection.start, plan?.segments ?? []))
          } else {
            stopAudio()
            setPlayhead(state.which === 'bagian' && selection ? selection.end : activeDuration)
          }
          return
        }
        const working = state.mapping ? resultTimeToWorking(resultTime, state.mapping) : resultTime
        setPlayhead(working)
        followPlayhead(working)
      }
      frame = window.requestAnimationFrame(tick)
    }
    frame = window.requestAnimationFrame(tick)
    return () => window.cancelAnimationFrame(frame)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, paused, plan, selection, loopSelection, zoom, viewDuration, clampedViewStart, activeDuration])

  function followPlayhead(working: number) {
    if (zoom <= 1 || viewDuration <= 0) return
    if (working < clampedViewStart || working > clampedViewStart + viewDuration) {
      setViewStart(Math.min(
        Math.max(0, working - viewDuration * 0.1),
        Math.max(0, activeDuration - viewDuration),
      ))
    }
  }

  // Edit berubah: putaran lama berhenti, tapi tidak memproses apa pun.
  // Play berikutnya langsung menjadwalkan segmen baru dari buffer.
  useEffect(() => {
    const state = playbackRef.current
    if (state && state.which !== 'asli' && state.signature !== signature) stopAudio()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature])

  // Shortcut standar Audacity: Spasi putar/jeda, Ctrl+X/C/V/D/Z/Y,
  // Delete, Ctrl+I bagi dua, Ctrl+T trim, Ctrl+L hening, Ctrl+A
  // pilih semua, Home/End, panah geser, +/- zoom, 0 pas layar,
  // M penanda, L ulang pilihan. Tidak berlaku saat mengetik.
  useEffect(() => {
    if (!analysis) return
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return
      const mod = event.ctrlKey || event.metaKey
      const key = event.key.toLowerCase()
      const manual = mode === 'manual'
      if (event.code === 'Space' && !event.repeat) {
        event.preventDefault()
        if (playing && !paused) pauseAudio()
        else if (playing && paused) void resumeAudio()
        else if (manual && selection) void playWhich('bagian')
        else void playWhich('hasil')
        return
      }
      if (mod && key === 'z' && !event.shiftKey) { event.preventDefault(); undoEdit(); return }
      if ((mod && key === 'y') || (mod && event.shiftKey && key === 'z')) {
        event.preventDefault(); redoEdit(); return
      }
      if (mod && key === 'a' && manual) {
        event.preventDefault(); setSelection({ start: 0, end: activeDuration }); return
      }
      if (mod && key === 'x' && manual && selection) { event.preventDefault(); cutSelection(); return }
      if (mod && key === 'c' && manual && selection) { event.preventDefault(); copySelection(); return }
      if (mod && key === 'v' && manual) { event.preventDefault(); pasteClipboard(); return }
      if (mod && key === 'd' && manual && selection) { event.preventDefault(); duplicateSelection(); return }
      if (mod && key === 'i' && manual) {
        event.preventDefault(); changeManual(splitClipsAt(manualClips, playhead)); return
      }
      if (mod && key === 't' && manual && selection) { event.preventDefault(); trimToSelection(); return }
      if (mod && key === 'l' && manual && selection) { event.preventDefault(); silenceSelection(); return }
      if ((event.key === 'Delete' || event.key === 'Backspace') && manual && selection) {
        event.preventDefault(); deleteSelection(); return
      }
      if (!mod && event.key === 'Home') { event.preventDefault(); seekTo(0); return }
      if (!mod && event.key === 'End') { event.preventDefault(); seekTo(activeDuration); return }
      if (!mod && event.key === 'ArrowLeft') {
        event.preventDefault(); seekTo(playhead - (event.shiftKey ? 5 : 1)); return
      }
      if (!mod && event.key === 'ArrowRight') {
        event.preventDefault(); seekTo(playhead + (event.shiftKey ? 5 : 1)); return
      }
      if (!mod && (key === '+' || key === '=')) { event.preventDefault(); setZoomAround(playhead, zoom * 1.25); return }
      if (!mod && key === '-') { event.preventDefault(); setZoomAround(playhead, zoom * 0.8); return }
      if (!mod && key === '0') { event.preventDefault(); setZoom(1); setViewStart(0); return }
      if (!mod && key === 'm' && manual) { event.preventDefault(); addMarker(); return }
      if (!mod && key === 'l' && manual) { event.preventDefault(); setLoopSelection((value) => !value) }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [analysis, playing, paused, mode, selection, playhead, activeDuration, duration, signature, manualClips, clipboard, markers, editHistory, redoHistory, zoom, clampedViewStart, viewDuration])

  async function sendToEditor() {
    const ready = resultFresh ? result : await handleProcess()
    if (!ready) return
    navigate('/potong-video', { state: { voiceOverPath: ready.outputPath } })
  }

  function waveTime(event: React.PointerEvent): number {
    const box = waveRef.current?.getBoundingClientRect()
    if (!box || activeDuration <= 0) return 0
    const ratio = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width))
    return clampedViewStart + ratio * viewDuration
  }

  function setZoomAround(center: number, nextZoom: number) {
    const clampedZoom = Math.min(20, Math.max(1, nextZoom))
    const nextView = activeDuration > 0 ? activeDuration / clampedZoom : 0
    const ratio = viewDuration > 0 ? (center - clampedViewStart) / viewDuration : 0.5
    setZoom(clampedZoom)
    setViewStart(
      Math.min(
        Math.max(0, center - ratio * nextView),
        Math.max(0, activeDuration - nextView),
      ),
    )
  }

  function onWaveWheel(event: WheelEvent) {
    if (!event.ctrlKey && !event.metaKey) return
    event.preventDefault()
    const box = waveRef.current?.getBoundingClientRect()
    const ratio = box ? Math.min(1, Math.max(0, (event.clientX - box.left) / box.width)) : 0.5
    const center = clampedViewStart + ratio * viewDuration
    setZoomAround(center, zoom * (event.deltaY < 0 ? 1.25 : 0.8))
  }

  // Ctrl+scroll harus non-passive, kalau tidak preventDefault gagal
  // (console error) dan WebView ikut zoom halaman.
  const waveWheelRef = useRef(onWaveWheel)
  useEffect(() => { waveWheelRef.current = onWaveWheel })
  useEffect(() => {
    const wave = waveRef.current
    if (!wave) return
    const handler = (event: WheelEvent) => waveWheelRef.current(event)
    wave.addEventListener('wheel', handler, { passive: false })
    return () => wave.removeEventListener('wheel', handler)
  }, [analysis])

  function snapshot(): EditSnapshot {
    return {
        committedSegments,
        manualClips,
        markers,
        trimStart,
        trimEnd,
        splitAt,
        splitKeep,
        playhead,
        selection,
        mode,
        removeSilence,
        sensitivity,
        presetId,
        humRemoval,
        noiseReduction,
        breathReduction,
        eqPreset,
        compressorPreset,
        mastering,
        targetLufs,
    }
  }

  function pushHistory() {
    setEditHistory((history) => [...history.slice(-49), snapshot()])
    setRedoHistory([])
  }

  function applySnapshot(previous: EditSnapshot) {
    stopAudio()
    setCommittedSegments(previous.committedSegments)
    setManualClips(previous.manualClips)
    setMarkers(previous.markers)
    setTrimStart(previous.trimStart)
    setTrimEnd(previous.trimEnd)
    setSplitAt(previous.splitAt)
    setSplitKeep(previous.splitKeep)
    setPlayhead(previous.playhead)
    setSelection(previous.selection)
    setMode(previous.mode)
    setRemoveSilence(previous.removeSilence)
    setSensitivity(previous.sensitivity)
    setPresetId(previous.presetId)
    setHumRemoval(previous.humRemoval)
    setNoiseReduction(previous.noiseReduction)
    setBreathReduction(previous.breathReduction)
    setEqPreset(previous.eqPreset)
    setCompressorPreset(previous.compressorPreset)
    setMastering(previous.mastering)
    setTargetLufs(previous.targetLufs)
  }

  function changeManual(next: ManualClip[], nextMarkers?: number[]) {
    if (
      JSON.stringify(next) === JSON.stringify(manualClips) &&
      (nextMarkers === undefined || JSON.stringify(nextMarkers) === JSON.stringify(markers))
    ) return
    pushHistory()
    setManualClips(next)
    if (nextMarkers) setMarkers(nextMarkers)
  }

  function undoEdit() {
    const previous = editHistory[editHistory.length - 1]
    if (!previous) return
    setRedoHistory((history) => [...history.slice(-49), snapshot()])
    setEditHistory((history) => history.slice(0, -1))
    applySnapshot(previous)
  }

  function redoEdit() {
    const next = redoHistory[redoHistory.length - 1]
    if (!next) return
    setEditHistory((history) => [...history.slice(-49), snapshot()])
    setRedoHistory((history) => history.slice(0, -1))
    applySnapshot(next)
  }

  /**
   * Hapus blok merah sekarang: rencana buang hening diterapkan
   * permanen ke garis waktu kerja. Waveform langsung rapat tanpa
   * blok merah, durasi berubah, dan edit manual/preset/dengar hasil
   * sesudahnya bekerja di hasil rapat itu. Sentuhan manual yang sudah
   * ada dipertahankan lewat irisan dengan rentang simpan.
   */
  function deleteRedBlocks() {
    if (!analysis || !redPlan || redPlan.segments.length === 0) return
    if (redPlan.removedSilenceSeconds <= 0.05) return
    const sourceKeep = mapSegmentsThrough(redPlan.segments, baseSegments)
    if (sourceKeep.length === 0) return
    pushHistory()
    stopAudio()
    const nextDuration = manualResultSeconds(sourceKeep)
    // Urutan edit manual dipertahankan: sumber klip dipetakan ke
    // koordinat rapat baru, bagian yang kena blok merah ikut hilang.
    const nextClips = remapClipsThroughKeep(manualClips, redPlan.segments)
    setCommittedSegments(sourceKeep)
    setManualClips(
      nextClips.length > 0 ? nextClips : [{ sourceStart: 0, sourceEnd: nextDuration }],
    )
    setMarkers((current) =>
      current.flatMap((marker) => {
        let cursor = 0
        for (const keep of redPlan.segments) {
          if (marker >= keep.start && marker <= keep.end) {
            return [cursor + (marker - keep.start)]
          }
          cursor += keep.end - keep.start
        }
        return []
      }),
    )
    setTrimStart(0)
    setTrimEnd(nextDuration)
    setSplitAt(null)
    setSplitKeep('keduanya')
    setSelection(null)
    setPlayhead(0)
    setZoom(1)
    setViewStart(0)
    setRemoveSilence(true)
  }

  function fadeSelection(which: 'fadeInSeconds' | 'fadeOutSeconds') {
    if (!selection) return
    const pieces = extractClips(manualClips, selection.start, selection.end)
    const already = (pieces[0]?.[which] ?? 0) >= 0.5
    changeManual(
      touchClipsRange(manualClips, selection.start, selection.end, {
        [which]: already ? 0 : Math.min(0.5, selection.end - selection.start),
      }),
    )
  }

  function copySelection() {
    if (!selection) return
    setClipboard(extractClips(manualClips, selection.start, selection.end))
  }

  function cutSelection() {
    if (!selection) return
    copySelection()
    deleteSelection()
  }

  function deleteSelection() {
    if (!selection) return
    changeManual(
      deleteClipsRange(manualClips, selection.start, selection.end),
      shiftMarkersForDelete(markers, selection.start, selection.end),
    )
    setPlayhead(selection.start)
    setSelection(null)
  }

  function pasteClipboard() {
    if (clipboard.length === 0) return
    const inserted = clipboard.reduce(
      (sum, clip) => sum + (clip.sourceEnd - clip.sourceStart),
      0,
    )
    changeManual(
      insertClipsAt(manualClips, playhead, clipboard),
      shiftMarkersForInsert(markers, playhead, inserted),
    )
    setSelection({ start: playhead, end: playhead + inserted })
    setPlayhead(playhead + inserted)
  }

  function duplicateSelection() {
    if (!selection) return
    const pieces = extractClips(manualClips, selection.start, selection.end)
    const inserted = selection.end - selection.start
    changeManual(
      insertClipsAt(manualClips, selection.end, pieces),
      shiftMarkersForInsert(markers, selection.end, inserted),
    )
    setSelection({ start: selection.end, end: selection.end + inserted })
  }

  function silenceSelection() {
    if (!selection) return
    changeManual(silenceClipsRange(manualClips, selection.start, selection.end))
  }

  function trimToSelection() {
    if (!selection) return
    changeManual(
      extractClips(manualClips, selection.start, selection.end),
      markers
        .filter((marker) => marker >= selection.start && marker <= selection.end)
        .map((marker) => marker - selection.start),
    )
    setPlayhead(0)
    setSelection(null)
    setZoom(1)
    setViewStart(0)
  }

  function normalizeSelection() {
    if (!selection) return
    const gain = normalizeGainForRange(
      manualClips,
      selection.start,
      selection.end,
      displayPeaks,
      duration,
    )
    if (gain === null) {
      setError('Bagian terpilih senyap, tidak bisa dinormalkan.')
      return
    }
    changeManual(touchClipsRange(manualClips, selection.start, selection.end, { gain }))
  }

  function addMarker() {
    pushHistory()
    setMarkers((current) =>
      current.some((marker) => Math.abs(marker - playhead) < 0.01)
        ? current.filter((marker) => Math.abs(marker - playhead) >= 0.01)
        : [...current, playhead].sort((a, b) => a - b),
    )
  }

  /** Hapus satu penanda kuning; klik garis/benderanya atau tombol FlagOff. */
  function deleteMarker(index: number) {
    pushHistory()
    setMarkers((current) => current.filter((_, i) => i !== index))
  }

  function deleteNearestMarker() {
    if (markers.length === 0) return
    let nearest = 0
    markers.forEach((marker, index) => {
      if (Math.abs(marker - playhead) < Math.abs(markers[nearest] - playhead)) nearest = index
    })
    deleteMarker(nearest)
  }

  function onWavePointerDown(event: React.PointerEvent) {
    if (!analysis) return
    const target = (event.target as HTMLElement).closest<HTMLElement>('[data-drag]')
    if (mode === 'manual' && event.shiftKey && selection && !target) {
      const time = waveTime(event)
      setSelection({
        start: Math.min(selection.start, time),
        end: Math.max(selection.end, time),
      })
      dragRef.current = null
      return
    }
    if (mode === 'manual') {
      const kind = target?.dataset.drag
      dragRef.current = kind === 'pilih-awal' || kind === 'pilih-akhir' ? kind : 'pilih'
      selectAnchorRef.current = waveTime(event)
      selectMovedRef.current = false
    } else {
      const dragKind = target?.dataset.drag as 'awal' | 'akhir' | undefined
      dragRef.current = dragKind || 'seek'
      if (dragKind) pushHistory()
    }
    ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
    onWavePointerMove(event)
  }

  function onWavePointerMove(event: React.PointerEvent) {
    if (!dragRef.current || !analysis) return
    const time = waveTime(event)
    if (dragRef.current === 'awal') {
      setTrimStart(Math.min(time, (trimEnd || duration) - 0.2))
    } else if (dragRef.current === 'akhir') {
      setTrimEnd(Math.max(time, trimStart + 0.2))
    } else if (dragRef.current === 'pilih') {
      if (Math.abs(time - selectAnchorRef.current) > 0.05) {
        selectMovedRef.current = true
        setSelection({
          start: Math.min(selectAnchorRef.current, time),
          end: Math.max(selectAnchorRef.current, time),
        })
      }
    } else if (dragRef.current === 'pilih-awal' && selection) {
      setSelection({ start: Math.min(time, selection.end - 0.05), end: selection.end })
    } else if (dragRef.current === 'pilih-akhir' && selection) {
      setSelection({ start: selection.start, end: Math.max(time, selection.start + 0.05) })
    } else {
      seekTo(time)
    }
  }

  function onWavePointerUp() {
    if (mode === 'manual' && dragRef.current === 'pilih' && !selectMovedRef.current) {
      // Seperti Audacity: klik biasa membatalkan pilihan lama dan
      // memindah garis ke titik klik, jadi Play jalan dari situ.
      setSelection(null)
      seekTo(selectAnchorRef.current)
    }
    dragRef.current = null
  }

  const percent = (seconds: number) => (activeDuration > 0 ? (seconds / activeDuration) * 100 : 0)

  const toolButton = (
    label: string,
    icon: React.ReactNode,
    onClick: () => void,
    disabled = false,
    active = false,
  ) => (
    <button
      type="button"
      className={`audio-tool${active ? ' active' : ''}`}
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={label}
      data-tip={label}
    >
      {icon}
    </button>
  )

  return (
    <div className="audio-page">
      {error && (
        <p className="storage-notice" role="alert">
          <TriangleAlert size={15} /> {error}
        </p>
      )}

      <section className="audio-card">
        <div className="form-field">
          <span>File suara yang mau dibersihkan</span>
          <div className="path-field">
            <input
              value={inputPath}
              onChange={(event) => setInputPath(event.target.value)}
              placeholder="G:\Muse_konten\oli_seiken.wav"
              spellCheck={false}
              aria-label="File suara yang mau dibersihkan"
            />
            <button type="button" className="button button-secondary" onClick={handlePickInput} disabled={busy}>
              <FolderOpen size={15} /> Pilih file suara…
            </button>
          </div>
        </div>
        <div className="audio-chips">
          <span>WAV</span><span>MP3</span><span>M4A</span><span>AAC</span>
          {analysis && <span>{formatSecondsClock(duration)}</span>}
          {analysis && <span>{analysis.channels === 1 ? 'Mono' : 'Stereo'}</span>}
          {analyzing && <span>Membaca file…</span>}
        </div>

        <div className="audio-mode-tabs" role="tablist" aria-label="Cara edit audio">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'otomatis'}
            className={mode === 'otomatis' ? 'active' : ''}
            onClick={() => { setMode('otomatis'); setZoom(1); setViewStart(0); setPlayhead((value) => Math.min(value, duration)) }}
          >
            Otomatis
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'manual'}
            className={mode === 'manual' ? 'active' : ''}
            onClick={() => { setMode('manual'); setZoom(1); setViewStart(0); setPlayhead((value) => Math.min(value, manualDuration)) }}
          >
            Manual
          </button>
          {analysis && (
            <span className="audio-mode-file">
              {fileName(inputPath)} · {formatSecondsClock(activeDuration)}
            </span>
          )}
        </div>

        {analysis ? (
          <>
            {mode === 'manual' && (
              <div className="audio-toolbar" aria-label="Edit waveform">
                {toolButton('Potong Ctrl+X', <Scissors size={17} />, cutSelection, !selection)}
                {toolButton('Salin Ctrl+C', <Copy size={17} />, copySelection, !selection)}
                {toolButton('Tempel Ctrl+V', <ClipboardPaste size={17} />, pasteClipboard, clipboard.length === 0)}
                {toolButton('Duplikat Ctrl+D', <CopyPlus size={17} />, duplicateSelection, !selection)}
                {toolButton('Hapus Delete', <Trash2 size={17} />, deleteSelection, !selection)}
                {toolButton('Buang jadi hening Ctrl+L', <VolumeX size={17} />, silenceSelection, !selection)}
                <span className="audio-tool-sep" />
                {toolButton('Bagi dua Ctrl+I', <Split size={17} />, () => changeManual(splitClipsAt(manualClips, playhead)))}
                {toolButton('Trim ke pilihan Ctrl+T', <Crop size={17} />, trimToSelection, !selection)}
                {toolButton('Fade masuk', <TrendingUp size={17} />, () => fadeSelection('fadeInSeconds'), !selection)}
                {toolButton('Fade keluar', <TrendingDown size={17} />, () => fadeSelection('fadeOutSeconds'), !selection)}
                {toolButton('Normalkan -1 dB', <Gauge size={17} />, normalizeSelection, !selection)}
                <span className="audio-tool-sep" />
                {toolButton('Urungkan Ctrl+Z', <Undo2 size={17} />, undoEdit, editHistory.length === 0)}
                {toolButton('Ulangi Ctrl+Y', <Redo2 size={17} />, redoEdit, redoHistory.length === 0)}
                {toolButton('Penanda kuning M — klik garisnya untuk hapus', <Flag size={17} />, addMarker)}
                {toolButton('Hapus penanda terdekat', <FlagOff size={17} />, deleteNearestMarker, markers.length === 0)}
                {toolButton('Ulang pilihan L', <Repeat size={17} />, () => setLoopSelection((value) => !value), !selection, loopSelection)}
                <span className="audio-tool-sep" />
                {toolButton('Dengar hasil edit', <Ear size={17} />, () => void playWhich('hasil'), manualClips.length === 0)}
                {toolButton('Dengar bagian ini', <SquarePlay size={17} />, () => void playWhich('bagian'), !selection)}
                <label className="audio-tool-volume" title="Volume bagian terpilih">
                  <Volume2 size={17} />
                  <input
                    type="range" min={0} max={150} step={5}
                    disabled={!selection}
                    value={selection ? Math.round(clipsRangeGain(manualClips, selection.start, selection.end) * 100) : 100}
                    onFocus={pushHistory}
                    onChange={(event) => {
                      if (!selection) return
                      setManualClips(
                        touchClipsRange(manualClips, selection.start, selection.end, {
                          gain: Number(event.target.value) / 100,
                        }),
                      )
                    }}
                    aria-label="Volume bagian terpilih"
                  />
                  <span>{selection ? Math.round(clipsRangeGain(manualClips, selection.start, selection.end) * 100) : 100}%</span>
                </label>
                {selection && (
                  <span className="audio-tool-selection">
                    {formatSecondsTenths(selection.start)}–{formatSecondsTenths(selection.end)}
                  </span>
                )}
              </div>
            )}
            <div
              className="audio-wave"
              ref={waveRef}
              onPointerDown={onWavePointerDown}
              onPointerMove={onWavePointerMove}
              onPointerUp={onWavePointerUp}
              onDoubleClick={() => {
                if (mode === 'manual') setSelection({ start: 0, end: activeDuration })
              }}
              role="slider"
              aria-label={mode === 'manual' ? 'Waveform: seret untuk memilih bagian, klik untuk lompat, Ctrl+scroll zoom' : 'Waveform: klik untuk lompat, seret pegangan oranye untuk trim, Ctrl+scroll zoom'}
              aria-valuetext={`${formatSecondsClock(playhead)} dari ${formatSecondsClock(activeDuration)}`}
            >
              <div
                className="audio-wave-track"
                style={{
                  width: `${zoom * 100}%`,
                  left: `${viewDuration > 0 ? -(clampedViewStart / viewDuration) * 100 : 0}%`,
                }}
              >
              {mode === 'otomatis' && silences.map((silence, index) => (
                <div
                  key={index}
                  className={`audio-silence${removeSilence ? '' : ' kept'}${silence.end - silence.start < 0.8 ? ' short' : ''}`}
                  style={{ left: `${percent(silence.start)}%`, width: `${percent(silence.end - silence.start)}%` }}
                  title={`Hening ${(silence.end - silence.start).toFixed(2).replace('.', ',')} detik`}
                >
                  <small>
                    {silence.end - silence.start < 0.8
                      ? (silence.end - silence.start).toFixed(2).replace('.', ',')
                      : `hening ${(silence.end - silence.start).toFixed(1).replace('.', ',')} dtk`}
                  </small>
                </div>
              ))}
              <div className="audio-bars">
                {activePeaks.map((peak, index) => {
                  const barTime = (index / Math.max(1, activePeaks.length)) * activeDuration
                  const inSelection =
                    mode === 'manual' && selection !== null &&
                    barTime >= selection.start && barTime <= selection.end
                  return (
                    <span
                      key={index}
                      className={`${inSelection ? 'selected' : ''}${barTime <= playhead ? ' played' : ''}`}
                      style={{ height: `${Math.max(4, (peak / tallestPeak) * 100)}%` }}
                    />
                  )
                })}
              </div>
              {(() => {
                const step = viewDuration <= 6 ? 1 : viewDuration <= 15 ? 2 : viewDuration <= 40 ? 5 : 10
                const first = Math.ceil(clampedViewStart / step) * step
                const ticks: number[] = []
                for (let tick = first; tick <= clampedViewStart + viewDuration + 0.001; tick += step) {
                  ticks.push(Math.round(tick * 1000) / 1000)
                }
                return ticks.map((tick) => (
                  <span key={tick} className="audio-ruler-tick" style={{ left: `${percent(tick)}%` }}>
                    {formatSecondsClock(tick)}
                  </span>
                ))
              })()}
              {mode === 'otomatis' && (
                <>
                  <div className="audio-trim-shade" style={{ left: 0, width: `${percent(trimStart)}%` }} />
                  <div className="audio-trim-shade" style={{ right: 0, width: `${percent(duration - (trimEnd || duration))}%` }} />
                  <div className="audio-handle awal" data-drag="awal" style={{ left: `${percent(trimStart)}%` }} title="Trim awal" />
                  <div className="audio-handle akhir" data-drag="akhir" style={{ left: `${percent(trimEnd || duration)}%` }} title="Trim akhir" />
                  {splitAt !== null && (
                    <div className="audio-split-line" style={{ left: `${percent(splitAt)}%` }} />
                  )}
                </>
              )}
              {mode === 'manual' && (
                <>
                  {clipsToEditedSegments(manualClips).map((segment, index) =>
                    manualClips[index]?.silence ? (
                      <div
                        key={`silence-${index}`}
                        className="audio-silence-clip"
                        style={{ left: `${percent(segment.start)}%`, width: `${percent(segment.end - segment.start)}%` }}
                        title="Hening"
                      />
                    ) : null,
                  )}
                  {clipsToEditedSegments(manualClips).slice(1).map((segment, index) => (
                    <div
                      key={`cut-${index}`}
                      className="audio-cut-line"
                      style={{ left: `${percent(segment.start)}%` }}
                      title="Titik potong"
                    />
                  ))}
                  {markers.map((marker, index) => (
                    <button
                      key={`marker-${index}`}
                      type="button"
                      className="audio-marker"
                      style={{ left: `${percent(marker)}%` }}
                      title={`Penanda kuning ${index + 1} · ${formatSecondsTenths(marker)} — klik untuk hapus`}
                      aria-label={`Hapus penanda kuning ${index + 1}`}
                      onPointerDown={(event) => event.stopPropagation()}
                      onClick={(event) => { event.stopPropagation(); deleteMarker(index) }}
                    >
                      <Flag size={11} />
                    </button>
                  ))}
                  {selection && (
                    <>
                      <div
                        className="audio-selection"
                        style={{ left: `${percent(selection.start)}%`, width: `${percent(selection.end - selection.start)}%` }}
                      />
                      <div className="audio-sel-handle" data-drag="pilih-awal" style={{ left: `${percent(selection.start)}%` }} title="Geser awal pilihan" />
                      <div className="audio-sel-handle" data-drag="pilih-akhir" style={{ left: `${percent(selection.end)}%` }} title="Geser akhir pilihan" />
                    </>
                  )}
                </>
              )}
              <div className="audio-playhead" style={{ left: `${percent(playhead)}%` }} />
              </div>
              <span className="audio-wave-time left">{formatSecondsClock(clampedViewStart)}</span>
              <span className="audio-wave-time right">{formatSecondsClock(clampedViewStart + viewDuration)}</span>
            </div>
            {zoom > 1 && (
              <input
                className="audio-wave-scroll"
                type="range"
                min={0}
                max={Math.max(0, activeDuration - viewDuration)}
                step={0.01}
                value={clampedViewStart}
                onChange={(event) => setViewStart(Number(event.target.value))}
                aria-label="Geser bagian waveform yang tampil"
              />
            )}

            <div className="audio-transport" aria-label="Transport putar audio">
              {toolButton('Ke awal Home', <SkipBack size={17} />, () => seekTo(0))}
              <button
                type="button"
                className="audio-tool audio-transport-play"
                onClick={() => {
                  if (playing && paused) void resumeAudio()
                  else if (!playing && mode === 'manual' && selection) void playWhich('bagian')
                  else if (!playing) void playWhich('hasil')
                }}
                disabled={(playing !== null && !paused) || !plan || plan.segments.length === 0}
                title="Putar Spasi"
                aria-label="Putar Spasi"
                data-tip="Putar Spasi"
              >
                <Play size={17} />
              </button>
              {toolButton('Jeda Spasi', <Pause size={17} />, pauseAudio, !playing || paused)}
              {toolButton('Berhenti', <Square size={15} />, stopTransport, !playing)}
              {toolButton('Ke akhir End', <SkipForward size={17} />, () => { stopAudio(); setPlayhead(activeDuration) })}
              {mode === 'manual' &&
                toolButton('Ulang pilihan L', <Repeat size={17} />, () => setLoopSelection((value) => !value), !selection, loopSelection)}
              <span className="audio-transport-time">
                {formatSecondsTenths(playhead)} / {formatSecondsTenths(activeDuration)}
              </span>
              <span className="audio-zoom-control" title="Zoom waveform Ctrl+scroll">
                {toolButton('Zoom keluar -', <ZoomOut size={16} />, () => setZoomAround(playhead, zoom * 0.8), zoom <= 1)}
                <input
                  type="range" min={1} max={20} step={0.1} value={zoom}
                  onChange={(event) => setZoomAround(playhead, Number(event.target.value))}
                  aria-label="Zoom waveform"
                />
                {toolButton('Zoom masuk +', <ZoomIn size={16} />, () => setZoomAround(playhead, zoom * 1.25), zoom >= 20)}
                <span>{zoom.toFixed(zoom < 10 ? 1 : 0).replace('.', ',')}x</span>
                {toolButton('Pas layar 0', <Maximize size={16} />, () => { setZoom(1); setViewStart(0) }, zoom <= 1)}
              </span>
            </div>

            {mode === 'manual' ? null : (
              <>
            <div className="audio-delete-red-row">
              <button
                type="button"
                className="audio-delete-red-button"
                onClick={deleteRedBlocks}
                disabled={!redPlan || redPlan.removedSilenceSeconds <= 0.05 || redPlan.segments.length === 0}
              >
                <Scissors size={16} />
                {redPlan && redPlan.removedSilenceSeconds > 0.05
                  ? `Hapus blok merah sekarang (${redPlan.removedSilenceSeconds.toFixed(1).replace('.', ',')} dtk)`
                  : committedSegments !== null
                    ? 'Blok merah sudah dihapus'
                    : 'Tidak ada blok merah'}
              </button>
              <div className="audio-duration-box">
                <strong>
                  Hasil: {Math.round(duration)} dtk → {plan ? Math.round(plan.resultSeconds) : Math.round(duration)} dtk
                </strong>
                <small>
                  {plan && plan.removedSilenceSeconds > 0.05
                    ? `${plan.removedSilenceSeconds.toFixed(1).replace('.', ',')} dtk hening dibuang, termasuk yang pendek di tengah; sisa jeda kecil tetap ada`
                    : committedSegments !== null
                      ? 'Blok merah sudah dihapus dari waveform; edit manual bekerja di hasil rapat ini'
                      : 'Bagian merah muda = hening yang akan dibuang, termasuk pendek di tengah'}
                </small>
              </div>
            </div>
            <div className="audio-silence-row">
              <button
                type="button"
                className={`audio-silence-button${removeSilence ? ' active' : ''}`}
                onClick={() => { pushHistory(); setRemoveSilence((value) => !value) }}
                aria-pressed={removeSilence}
              >
                <Scissors size={15} /> Buang hening otomatis {removeSilence ? '· aktif' : '· mati'}
              </button>
              <label className="audio-sensitivity">
                <span>Kepekaan hening</span>
                <input
                  type="range" min={0} max={100} value={sensitivity}
                  onFocus={pushHistory}
                  onChange={(event) => setSensitivity(Number(event.target.value))}
                  aria-label="Kepekaan hening"
                />
                <small><span>pelan</span><span>agresif</span></small>
              </label>
            </div>

            <div className="audio-listen-row">
              {toolButton('Dengar asli', <AudioLines size={17} />, () => void playWhich('asli'))}
              {toolButton(busy ? 'Memproses hasil final…' : 'Dengar hasil final', <Ear size={17} />, () => void playWhich('hasil', true), busy)}
              {toolButton('Potong di sini (bagi dua)', <Split size={17} />, () => { pushHistory(); setSplitAt(playhead); setSplitKeep('keduanya') })}
              {toolButton('Urungkan Ctrl+Z', <Undo2 size={17} />, undoEdit, editHistory.length === 0)}
              {toolButton('Ulangi Ctrl+Y', <Redo2 size={17} />, redoEdit, redoHistory.length === 0)}
            </div>
            {splitAt !== null && (
              <div className="audio-split-keep">
                <span>Dibagi di {formatSecondsClock(splitAt)}. Simpan:</span>
                {(['keduanya', 'sebelum', 'sesudah'] as SplitKeep[]).map((keep) => (
                  <button
                    key={keep}
                    type="button"
                    className={splitKeep === keep ? 'active' : ''}
                    onClick={() => { if (keep !== splitKeep) pushHistory(); setSplitKeep(keep) }}
                  >
                    {keep === 'keduanya' ? 'Keduanya' : keep === 'sebelum' ? 'Sebelum potongan' : 'Sesudah potongan'}
                  </button>
                ))}
                <button type="button" onClick={() => { pushHistory(); setSplitAt(null); setSplitKeep('keduanya') }}>
                  Batalkan potongan
                </button>
              </div>
            )}
              </>
            )}
          </>
        ) : (
          <p className="audio-empty">
            Pilih file suara dulu bro. Waveform dan tanda heningnya muncul di sini,
            pegangan oranye di ujungnya buat trim awal/akhir.
          </p>
        )}
      </section>

      <section className="audio-card">
        <h2 className="audio-card-title">Preset satu klik</h2>
        <div className="audio-preset-cards">
          {PRESET_CARDS.map((card) => (
            <button
              key={card.id}
              type="button"
              className={presetId === card.id ? 'active' : ''}
              onClick={() => applyPreset(card.id)}
            >
              <strong>
                {card.id === 'bersih' ? <Sparkles size={14} /> : card.id === 'keras' ? <Volume2 size={14} /> : <Moon size={14} />}{' '}
                {card.name}
              </strong>
              <small>{card.hint}</small>
            </button>
          ))}
        </div>
        <div className="audio-options">
          <label>
            <input type="checkbox" checked={humRemoval} onChange={(e) => { pushHistory(); setHumRemoval(e.target.checked); setPresetId(null) }} />{' '}
            Hilangkan dengung (50–200 Hz)
          </label>
          <label>
            <input type="checkbox" checked={noiseReduction} onChange={(e) => { pushHistory(); setNoiseReduction(e.target.checked); setPresetId(null) }} />{' '}
            Kurangi noise
          </label>
          <label>
            <input type="checkbox" checked={breathReduction} onChange={(e) => { pushHistory(); setBreathReduction(e.target.checked); setPresetId(null) }} />{' '}
            Kurangi suara napas
          </label>
          <label>
            <input type="checkbox" checked={mastering} onChange={(e) => { pushHistory(); setMastering(e.target.checked); setPresetId(null) }} />{' '}
            Mastering keras suara
          </label>
        </div>
        <div className="audio-presets">
          <label className="form-field">
            <span>Preset EQ</span>
            <select value={eqPreset} onChange={(e) => { pushHistory(); setEqPreset(e.target.value); setPresetId(null) }}>
              <option value="">Tidak pakai</option>
              {presets?.eqPresets.map((preset) => (
                <option key={preset.key} value={preset.key}>{preset.name}</option>
              ))}
            </select>
          </label>
          <label className="form-field">
            <span>Preset kompresor</span>
            <select value={compressorPreset} onChange={(e) => { pushHistory(); setCompressorPreset(e.target.value); setPresetId(null) }}>
              <option value="">Tidak pakai</option>
              {presets?.compressorPresets.map((preset) => (
                <option key={preset.key} value={preset.key}>{preset.name}</option>
              ))}
            </select>
          </label>
          <label className="form-field">
            <span>Target keras suara (LUFS)</span>
            <select
              value={targetLufs}
              onChange={(e) => { pushHistory(); setTargetLufs(Number(e.target.value)); setPresetId(null) }}
              disabled={!mastering}
            >
              <option value={-14}>−14 (standar posting)</option>
              <option value={-16}>−16 (lebih lembut)</option>
              <option value={-12}>−12 (lebih keras)</option>
            </select>
          </label>
        </div>
        <p className="audio-order-note">
          Urutan proses: potong durasi / buang hening dulu, baru bersihkan dan mastering.
        </p>
      </section>

      <section className="audio-result-bar">
        <div>
          <strong>
            {resultFresh && result
              ? `Hasil siap: ${fileName(result.outputPath)} (${Math.round(result.durationAfterSeconds ?? plan?.resultSeconds ?? 0)} dtk)`
              : `Hasil: ${fileName(outputPath || suggestedOutputPath(inputPath) || 'suara-bersih.wav')}${plan ? ` (${Math.round(plan.resultSeconds)} dtk)` : ''}`}
          </strong>
          <small>File aslinya tidak ditimpa.</small>
          {resultFresh && result && (
            <small>
              Keras suara {formatDb(result.before.integrated_lufs, 'LUFS')} →{' '}
              {formatDb(result.after.integrated_lufs, 'LUFS')} · Langkah:{' '}
              {result.steps.join(' → ') || 'tidak ada'}
            </small>
          )}
        </div>
        <button type="button" className="button button-secondary" onClick={handlePickOutput} disabled={busy}>
          <Save size={15} /> Simpan sebagai…
        </button>
        <button
          type="button"
          className="button button-primary"
          onClick={() => void handleProcess()}
          disabled={busy || !analysis || !plan || plan.segments.length === 0}
        >
          <AudioLines size={15} /> {busy ? 'Lagi memproses…' : 'Proses audio'}
        </button>
        <button
          type="button"
          className="audio-send-button"
          onClick={() => void sendToEditor()}
          disabled={busy || !analysis || !plan || plan.segments.length === 0}
        >
          <Send size={15} /> Kirim ke Edit Video sbg Voice Over →
        </button>
      </section>
    </div>
  )
}
