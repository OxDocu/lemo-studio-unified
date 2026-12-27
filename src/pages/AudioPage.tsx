import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { convertFileSrc, isTauri } from '@tauri-apps/api/core'
import {
  AudioLines,
  FolderOpen,
  Moon,
  Pause,
  Play,
  Save,
  Scissors,
  Send,
  SkipBack,
  SkipForward,
  Sparkles,
  Square,
  TriangleAlert,
  Volume2,
} from 'lucide-react'
import { PageHeading } from '../components/PageHeading'
import {
  analyzeAudio,
  listAudioPresets,
  processAudio,
  type AudioAnalysis,
  type AudioPresets,
  type ProcessAudioResult,
} from '../lib/audio'
import {
  compactLevels,
  compactPeaks,
  deleteManualRange,
  detectSilences,
  formatSecondsClock,
  formatSecondsTenths,
  intersectManualSegments,
  manualRangeGain,
  manualResultSeconds,
  mapSegmentsThrough,
  planKeepSegments,
  resultTimeToWorking,
  sourceTimeToWorking,
  splitManualAt,
  touchManualRange,
  workingTimeToResult,
  workingTimeToSource,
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

/** Keadaan edit sebelum satu perubahan, untuk Urungkan. */
interface EditSnapshot {
  committedSegments: ManualSegment[] | null
  manualSegments: ManualSegment[]
  trimStart: number
  trimEnd: number
  splitAt: number | null
  splitKeep: SplitKeep
  playhead: number
  selection: { start: number; end: number } | null
  mode: 'otomatis' | 'manual'
  removeSilence: boolean
  sensitivity: number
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
  const [manualSegments, setManualSegments] = useState<ManualSegment[]>([])
  // Potongan file asli yang membentuk garis waktu kerja. Null = belum
  // ada blok merah yang dihapus permanen, garis waktu = file asli.
  // Sesudah "Hapus blok merah sekarang", waveform/durasi rapat dan
  // semua edit (otomatis/manual) bekerja di garis waktu rapat ini;
  // proses memetakannya kembali ke file asli sekali saja.
  const [committedSegments, setCommittedSegments] = useState<ManualSegment[] | null>(null)
  const [editHistory, setEditHistory] = useState<EditSnapshot[]>([])
  const [selection, setSelection] = useState<{ start: number; end: number } | null>(null)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const waveRef = useRef<HTMLDivElement | null>(null)
  const dragRef = useRef<'awal' | 'akhir' | 'seek' | 'pilih' | 'pilih-awal' | 'pilih-akhir' | null>(null)
  const selectAnchorRef = useRef(0)
  const selectMovedRef = useRef(false)
  const stopAtRef = useRef<number | null>(null)
  const loadedPlaybackKeyRef = useRef('')
  const loadedSignatureRef = useRef('')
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
            segments: manualSegments,
            resultSeconds: manualResultSeconds(manualSegments),
            removedSilenceSeconds: Math.max(0, duration - manualResultSeconds(manualSegments)),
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
    [analysis, mode, manualSegments, duration, trimStart, trimEnd, silences, removeSilence, sensitivity, splitAt, splitKeep],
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
    () => (plan ? mapSegmentsThrough(plan.segments, baseSegments) : []),
    [plan, baseSegments],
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
      setManualSegments([{ start: 0, end: loaded.durationSeconds }])
      setCommittedSegments(null)
      setEditHistory([])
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

  async function handleProcess(): Promise<ProcessAudioResult | null> {
    if (!plan || plan.segments.length === 0) {
      setError('Tidak ada bagian suara yang disimpan. Periksa trim dan buang hening.')
      return null
    }
    setBusy(true)
    setError('')
    try {
      const processed = await processAudio({
        inputPath: inputPath.trim(),
        outputPath: outputPath.trim() || suggestedOutputPath(inputPath),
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

  function stopAudio() {
    audioRef.current?.pause()
    setPlaying(null)
    setPaused(false)
    stopAtRef.current = null
  }

  function pauseAudio() {
    if (!playing || paused) return
    audioRef.current?.pause()
    setPaused(true)
  }

  async function resumeAudio() {
    const audio = audioRef.current
    if (!audio || !playing || !paused) return
    await audio.play().catch(() => setError('Suara gagal diputar di aplikasi ini.'))
    setPaused(false)
  }

  /** Posisikan elemen audio mengikuti playhead garis waktu kerja. */
  function seekAudioToWorking(time: number) {
    const audio = audioRef.current
    if (!audio || !playing) return
    audio.currentTime =
      playing === 'asli'
        ? workingTimeToSource(time, baseSegments)
        : workingTimeToResult(time, plan?.segments ?? [])
  }

  function seekTo(time: number) {
    const clamped = Math.min(duration, Math.max(0, time))
    setPlayhead(clamped)
    seekAudioToWorking(clamped)
    // Lompat keluar pilihan mengakhiri Dengar bagian; transport
    // sesudahnya memutar garis waktu kerja biasa.
    if (playing === 'bagian' && selection && clamped >= selection.end) {
      stopAudio()
    }
  }

  function stopTransport() {
    if (!playing) return
    stopAudio()
    // Seperti Audacity: Berhenti mengembalikan garis ke titik mulai
    // putar, Ke awal/Ke akhir yang memindah ke ujung.
    setPlayhead(playbackStartRef.current)
  }

  async function playWhich(which: PlaybackSource) {
    if (playing === which && !paused) {
      pauseAudio()
      return
    }
    if (
      playing === which &&
      paused &&
      (which === 'asli' || loadedSignatureRef.current === signature)
    ) {
      await resumeAudio()
      return
    }
    let path = inputPath.trim()
    let startWorking = playhead >= duration ? 0 : playhead
    let stopAt: number | null = null
    if (which === 'bagian') {
      if (!selection || !plan) return
      startWorking = selection.start
      stopAt = workingTimeToResult(selection.end, plan.segments)
      if (stopAt <= workingTimeToResult(selection.start, plan.segments) + 0.01) {
        setError('Bagian terpilih sudah terhapus dari hasil, jadi tidak ada yang diputar.')
        return
      }
    }
    // Hasil dan bagian diputar dari file hasil proses supaya yang
    // terdengar persis sambungan rapat + volume/fade manualnya.
    if (which === 'hasil' || which === 'bagian') {
      const ready = resultFresh ? result : await handleProcess()
      if (!ready || !plan) return
      path = ready.outputPath
      if (which === 'hasil' && startWorking >= plan.segments[plan.segments.length - 1]?.end) {
        startWorking = 0
      }
    }
    if (!isTauri() || !path) return
    const audio = audioRef.current
    if (!audio) return
    const key = `${which}:${path}:${which === 'asli' ? '' : signature}`
    if (loadedPlaybackKeyRef.current !== key) {
      audio.src = convertFileSrc(path)
      audio.load()
      loadedPlaybackKeyRef.current = key
    }
    loadedSignatureRef.current = signature
    playbackStartRef.current = startWorking
    stopAtRef.current = stopAt
    setPlayhead(startWorking)
    setPlaying(which)
    setPaused(false)
    audio.currentTime =
      which === 'asli'
        ? workingTimeToSource(startWorking, baseSegments)
        : workingTimeToResult(startWorking, plan?.segments ?? [])
    await audio.play().catch(() => {
      setError('Suara gagal diputar di aplikasi ini.')
      setPlaying(null)
    })
  }

  // Playhead bergerak halus mengikuti elemen audio. Posisi file
  // asli/hasil selalu dipetakan balik ke garis waktu kerja rapat,
  // jadi garis merahnya konsisten di waveform yang sama.
  useEffect(() => {
    if (!playing || paused) return
    let frame = 0
    const tick = () => {
      const audio = audioRef.current
      if (audio) {
        const now = audio.currentTime
        if (playing === 'asli') {
          const inside = baseSegments.some(
            (segment) => now >= segment.start && now < segment.end,
          )
          const next = baseSegments.find((segment) => now < segment.start)
          if (!inside && next) {
            audio.currentTime = next.start
          } else {
            setPlayhead(sourceTimeToWorking(now, baseSegments))
          }
        } else {
          setPlayhead(resultTimeToWorking(now, plan?.segments ?? []))
          if (stopAtRef.current !== null && now >= stopAtRef.current) {
            audio.pause()
            setPlaying(null)
            setPaused(false)
            stopAtRef.current = null
            if (selection) setPlayhead(selection.end)
            return
          }
        }
      }
      frame = window.requestAnimationFrame(tick)
    }
    frame = window.requestAnimationFrame(tick)
    return () => window.cancelAnimationFrame(frame)
  }, [playing, paused, baseSegments, plan, selection])

  // Hasil yang sedang diputar/dijeda tidak lagi cocok sesudah edit
  // atau preset berubah: berhenti daripada garisnya menunjuk salah.
  useEffect(() => {
    if (
      (playing === 'hasil' || playing === 'bagian') &&
      loadedSignatureRef.current !== signature
    ) {
      stopAudio()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature])

  // Spasi = Putar/Jeda seperti Audacity, kecuali sedang mengetik.
  useEffect(() => {
    if (!analysis) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code !== 'Space' || event.repeat) return
      const target = event.target as HTMLElement | null
      if (
        target?.closest('input, textarea, select, [contenteditable="true"]')
      ) {
        return
      }
      event.preventDefault()
      if (playing && !paused) pauseAudio()
      else if (playing && paused) void resumeAudio()
      else if (mode === 'manual' && selection) void playWhich('bagian')
      else void playWhich('asli')
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [analysis, playing, paused, mode, selection, playhead, duration, signature])

  async function sendToEditor() {
    const ready = resultFresh ? result : await handleProcess()
    if (!ready) return
    navigate('/potong-video', { state: { voiceOverPath: ready.outputPath } })
  }

  function waveTime(event: React.PointerEvent): number {
    const box = waveRef.current?.getBoundingClientRect()
    if (!box || duration <= 0) return 0
    const ratio = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width))
    return ratio * duration
  }

  function pushHistory() {
    setEditHistory((history) => [
      ...history.slice(-49),
      {
        committedSegments,
        manualSegments,
        trimStart,
        trimEnd,
        splitAt,
        splitKeep,
        playhead,
        selection,
        mode,
        removeSilence,
        sensitivity,
      },
    ])
  }

  function changeManual(next: ManualSegment[]) {
    pushHistory()
    setManualSegments(next)
  }

  function undoEdit() {
    const previous = editHistory[editHistory.length - 1]
    if (!previous) return
    stopAudio()
    setEditHistory((history) => history.slice(0, -1))
    setCommittedSegments(previous.committedSegments)
    setManualSegments(previous.manualSegments)
    setTrimStart(previous.trimStart)
    setTrimEnd(previous.trimEnd)
    setSplitAt(previous.splitAt)
    setSplitKeep(previous.splitKeep)
    setPlayhead(previous.playhead)
    setSelection(previous.selection)
    setMode(previous.mode)
    setRemoveSilence(previous.removeSilence)
    setSensitivity(previous.sensitivity)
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
    const manualSource = mapSegmentsThrough(manualSegments, baseSegments)
    const nextCommitted = intersectManualSegments(manualSource, sourceKeep)
    if (nextCommitted.length === 0) return
    pushHistory()
    stopAudio()
    const nextDuration = manualResultSeconds(nextCommitted)
    setCommittedSegments(nextCommitted)
    setManualSegments([{ start: 0, end: nextDuration }])
    setTrimStart(0)
    setTrimEnd(nextDuration)
    setSplitAt(null)
    setSplitKeep('keduanya')
    setSelection(null)
    setPlayhead(0)
    setRemoveSilence(true)
  }

  function fadeSelection(which: 'fadeInSeconds' | 'fadeOutSeconds') {
    if (!selection) return
    const hit = manualSegments.find(
      (segment) => segment.start < selection.end && segment.end > selection.start,
    )
    const already = (hit?.[which] ?? 0) >= 0.5
    changeManual(
      touchManualRange(manualSegments, selection.start, selection.end, {
        [which]: already ? 0 : Math.min(0.5, selection.end - selection.start),
      }),
    )
  }

  function onWavePointerDown(event: React.PointerEvent) {
    if (!analysis) return
    const target = (event.target as HTMLElement).closest<HTMLElement>('[data-drag]')
    if (mode === 'manual') {
      const kind = target?.dataset.drag
      dragRef.current = kind === 'pilih-awal' || kind === 'pilih-akhir' ? kind : 'pilih'
      selectAnchorRef.current = waveTime(event)
      selectMovedRef.current = false
    } else {
      dragRef.current = (target?.dataset.drag as 'awal' | 'akhir') || 'seek'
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
      seekTo(selectAnchorRef.current)
    }
    dragRef.current = null
  }

  const percent = (seconds: number) => (duration > 0 ? (seconds / duration) * 100 : 0)

  return (
    <div className="audio-page">
      <PageHeading
        eyebrow="BERSIHKAN SUARA, BUANG HENING, LANGSUNG JADI VOICE OVER"
        title="Bersihkan Audio"
        description="Otomatis: hapus blok merah dulu biar waveform rapat, lalu bersihkan. Manual: seret di waveform buat milih bagian, lalu hapus, potong, fade, atau atur volumenya."
      />
      <audio
        ref={audioRef}
        onEnded={() => {
          setPlaying(null)
          setPaused(false)
          stopAtRef.current = null
          setPlayhead(playing === 'bagian' && selection ? selection.end : duration)
        }}
      />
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
            onClick={() => setMode('otomatis')}
          >
            Otomatis
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'manual'}
            className={mode === 'manual' ? 'active' : ''}
            onClick={() => setMode('manual')}
          >
            Manual
          </button>
          {analysis && (
            <span className="audio-mode-file">
              {fileName(inputPath)} · {formatSecondsClock(duration)}
            </span>
          )}
        </div>

        {analysis ? (
          <>
            <div
              className="audio-wave"
              ref={waveRef}
              onPointerDown={onWavePointerDown}
              onPointerMove={onWavePointerMove}
              onPointerUp={onWavePointerUp}
              role="slider"
              aria-label={mode === 'manual' ? 'Waveform: seret untuk memilih bagian, klik untuk lompat' : 'Waveform: klik untuk lompat, seret pegangan oranye untuk trim'}
              aria-valuetext={`${formatSecondsClock(playhead)} dari ${formatSecondsClock(duration)}`}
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
                {displayPeaks.map((peak, index) => {
                  const tallest = Math.max(...displayPeaks, 0.001)
                  const barTime = (index / Math.max(1, displayPeaks.length)) * duration
                  const inSelection =
                    mode === 'manual' && selection !== null &&
                    barTime >= selection.start && barTime <= selection.end
                  return (
                    <span
                      key={index}
                      className={`${inSelection ? 'selected' : ''}${barTime <= playhead ? ' played' : ''}`}
                      style={{ height: `${Math.max(4, (peak / tallest) * 100)}%` }}
                    />
                  )
                })}
              </div>
                  {Array.from(
                    { length: Math.floor(duration / (duration <= 15 ? 2 : duration <= 40 ? 5 : 10)) + 1 },
                    (_, i) => i * (duration <= 15 ? 2 : duration <= 40 ? 5 : 10),
                  ).map((tick) => (
                    <span key={tick} className="audio-ruler-tick" style={{ left: `${percent(tick)}%`, transform: tick === 0 ? 'none' : tick >= duration ? 'translateX(-100%)' : undefined }}>
                      {formatSecondsClock(tick)}
                    </span>
                  ))}
              {mode === 'otomatis' && (
                <>
                  <div className="audio-trim-shade" style={{ left: 0, width: `${percent(trimStart)}%` }} />
                  <div className="audio-trim-shade" style={{ right: 0, width: `${percent(duration - (trimEnd || duration))}%` }} />
                  <div className="audio-handle awal" data-drag="awal" style={{ left: `${percent(trimStart)}%` }} title="Trim awal">
                    <span>awal</span>
                  </div>
                  <div className="audio-handle akhir" data-drag="akhir" style={{ left: `${percent(trimEnd || duration)}%` }} title="Trim akhir">
                    <span>akhir</span>
                  </div>
                  {splitAt !== null && (
                    <div className="audio-split-line" style={{ left: `${percent(splitAt)}%` }} />
                  )}
                </>
              )}
              {mode === 'manual' && (
                <>
                  {manualSegments.map((segment, index) => {
                    const gapStart = index === 0 ? 0 : manualSegments[index - 1].end
                    return segment.start - gapStart > 0.01 ? (
                      <div
                        key={`gap-${index}`}
                        className="audio-deleted"
                        style={{ left: `${percent(gapStart)}%`, width: `${percent(segment.start - gapStart)}%` }}
                        title="Bagian ini dihapus"
                      />
                    ) : null
                  })}
                  {manualSegments.length > 0 &&
                    duration - manualSegments[manualSegments.length - 1].end > 0.01 && (
                      <div
                        className="audio-deleted"
                        style={{
                          left: `${percent(manualSegments[manualSegments.length - 1].end)}%`,
                          width: `${percent(duration - manualSegments[manualSegments.length - 1].end)}%`,
                        }}
                        title="Bagian ini dihapus"
                      />
                    )}
                  {manualSegments.slice(1).map((segment, index) => (
                    <div
                      key={`cut-${index}`}
                      className="audio-cut-line"
                      style={{ left: `${percent(segment.start)}%` }}
                      title="Titik potong"
                    />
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
              <span className="audio-wave-time left">{formatSecondsClock(playhead)}</span>
              <span className="audio-wave-time right">{formatSecondsClock(duration)}</span>
            </div>

            <div className="audio-transport" aria-label="Transport putar audio">
              <button type="button" onClick={() => seekTo(0)} title="Ke awal">
                <SkipBack size={15} /> Ke awal
              </button>
              <button
                type="button"
                className="audio-transport-play"
                onClick={() => {
                  if (playing && paused) void resumeAudio()
                  else if (!playing && mode === 'manual' && selection) void playWhich('bagian')
                  else if (!playing) void playWhich('asli')
                }}
                disabled={playing !== null && !paused}
                title="Putar (Spasi)"
              >
                <Play size={15} /> Putar
              </button>
              <button type="button" onClick={pauseAudio} disabled={!playing || paused} title="Jeda (Spasi)">
                <Pause size={15} /> Jeda
              </button>
              <button type="button" onClick={stopTransport} disabled={!playing} title="Berhenti">
                <Square size={14} /> Berhenti
              </button>
              <button
                type="button"
                onClick={() => { stopAudio(); setPlayhead(duration) }}
                title="Ke akhir"
              >
                <SkipForward size={15} /> Ke akhir
              </button>
              <span className="audio-transport-time">
                {formatSecondsTenths(playhead)} / {formatSecondsTenths(duration)}
              </span>
              <span className="audio-transport-source">
                {playing
                  ? `${paused ? 'Jeda' : 'Memutar'}: ${playing === 'asli' ? 'suara asli' : playing === 'hasil' ? 'hasil' : 'bagian terpilih'}`
                  : 'Klik waveform buat lompat · Spasi buat Putar/Jeda'}
              </span>
            </div>

            {mode === 'manual' ? (
              <>
                <p className="audio-selection-label">
                  {selection
                    ? `Bagian terpilih ${formatSecondsClock(selection.start)},${Math.floor((selection.start % 1) * 10)} – ${formatSecondsClock(selection.end)},${Math.floor((selection.end % 1) * 10)} (${(selection.end - selection.start).toFixed(1).replace('.', ',')} dtk)`
                    : 'Seret di waveform buat milih bagian yang mau disentuh. Klik buat mindahin garis merah.'}
                </p>
                <div className="audio-manual-listen">
                  <button type="button" className="audio-manual-result" onClick={() => void playWhich('hasil')} disabled={busy || manualSegments.length === 0}>
                    {playing === 'hasil' && !paused ? <Pause size={15} /> : <Play size={15} />}
                    {busy ? 'Memproses…' : 'Dengar hasil'}
                  </button>
                  <button type="button" className="button button-secondary" onClick={() => void playWhich('bagian')} disabled={!selection}>
                    {playing === 'bagian' && !paused ? <Pause size={15} /> : <Play size={15} />} Dengar bagian ini
                  </button>
                  <button type="button" className="button button-secondary" onClick={undoEdit} disabled={editHistory.length === 0}>
                    Urungkan
                  </button>
                  <span className="audio-manual-time">
                    {formatSecondsClock(playhead)} / {formatSecondsClock(duration)} · Hasil {plan ? Math.round(plan.resultSeconds) : Math.round(duration)} dtk · {manualSegments.length} potongan
                  </span>
                </div>
                <div className="audio-manual-actions">
                  <button
                    type="button"
                    disabled={!selection}
                    onClick={() => selection && changeManual(deleteManualRange(manualSegments, selection.start, selection.end))}
                  >
                    <strong>Hapus bagian ini</strong>
                    <small>{selection ? `Buang ${(selection.end - selection.start).toFixed(1).replace('.', ',')} dtk terpilih` : 'Pilih bagian dulu'}</small>
                  </button>
                  <button
                    type="button"
                    onClick={() => changeManual(splitManualAt(manualSegments, playhead))}
                  >
                    <strong>Potong di sini</strong>
                    <small>Bagi dua di garis merah ({formatSecondsClock(playhead)})</small>
                  </button>
                  <button type="button" disabled={!selection} onClick={() => fadeSelection('fadeInSeconds')}>
                    <strong>Fade masuk</strong>
                    <small>Haluskan awal bagian (0,5 dtk)</small>
                  </button>
                  <button type="button" disabled={!selection} onClick={() => fadeSelection('fadeOutSeconds')}>
                    <strong>Fade keluar</strong>
                    <small>Haluskan akhir bagian (0,5 dtk)</small>
                  </button>
                </div>
                <label className="audio-manual-volume">
                  <span>
                    Volume bagian terpilih
                    <strong>{selection ? Math.round(manualRangeGain(manualSegments, selection.start, selection.end) * 100) : 100}%</strong>
                  </span>
                  <input
                    type="range" min={0} max={150} step={5}
                    disabled={!selection}
                    value={selection ? Math.round(manualRangeGain(manualSegments, selection.start, selection.end) * 100) : 100}
                    onPointerDown={pushHistory}
                    onChange={(event) => {
                      if (!selection) return
                      setManualSegments(
                        touchManualRange(manualSegments, selection.start, selection.end, {
                          gain: Number(event.target.value) / 100,
                        }),
                      )
                    }}
                    aria-label="Volume bagian terpilih"
                  />
                </label>
                <p className="audio-order-note">
                  Mode Otomatis tetap ada: buang hening, bersihkan suara, dan keras standar posting.
                  Preset di bawah tetap berlaku sesudah edit manual.
                </p>
              </>
            ) : (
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
                onClick={() => setRemoveSilence((value) => !value)}
                aria-pressed={removeSilence}
              >
                <Scissors size={15} /> Buang hening otomatis {removeSilence ? '· aktif' : '· mati'}
              </button>
              <label className="audio-sensitivity">
                <span>Kepekaan hening</span>
                <input
                  type="range" min={0} max={100} value={sensitivity}
                  onChange={(event) => setSensitivity(Number(event.target.value))}
                  aria-label="Kepekaan hening"
                />
                <small><span>pelan</span><span>agresif</span></small>
              </label>
            </div>

            <div className="audio-listen-row">
              <button type="button" className="button button-secondary" onClick={() => void playWhich('asli')}>
                {playing === 'asli' && !paused ? <Pause size={15} /> : <Play size={15} />} Dengar asli
              </button>
              <button type="button" className="audio-result-button" onClick={() => void playWhich('hasil')} disabled={busy}>
                {playing === 'hasil' && !paused ? <Pause size={15} /> : <Play size={15} />}
                {busy ? 'Memproses…' : 'Dengar hasil'}
              </button>
              <button
                type="button"
                className="audio-split-button"
                onClick={() => { setSplitAt(playhead); setSplitKeep('keduanya') }}
              >
                <Scissors size={15} /> Potong di sini (bagi dua)
              </button>
              <button
                type="button"
                className="button button-secondary"
                onClick={undoEdit}
                disabled={editHistory.length === 0}
              >
                Urungkan
              </button>
            </div>
            {splitAt !== null && (
              <div className="audio-split-keep">
                <span>Dibagi di {formatSecondsClock(splitAt)}. Simpan:</span>
                {(['keduanya', 'sebelum', 'sesudah'] as SplitKeep[]).map((keep) => (
                  <button
                    key={keep}
                    type="button"
                    className={splitKeep === keep ? 'active' : ''}
                    onClick={() => setSplitKeep(keep)}
                  >
                    {keep === 'keduanya' ? 'Keduanya' : keep === 'sebelum' ? 'Sebelum potongan' : 'Sesudah potongan'}
                  </button>
                ))}
                <button type="button" onClick={() => { setSplitAt(null); setSplitKeep('keduanya') }}>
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
            <input type="checkbox" checked={humRemoval} onChange={(e) => { setHumRemoval(e.target.checked); setPresetId(null) }} />{' '}
            Hilangkan dengung (50–200 Hz)
          </label>
          <label>
            <input type="checkbox" checked={noiseReduction} onChange={(e) => { setNoiseReduction(e.target.checked); setPresetId(null) }} />{' '}
            Kurangi noise
          </label>
          <label>
            <input type="checkbox" checked={breathReduction} onChange={(e) => { setBreathReduction(e.target.checked); setPresetId(null) }} />{' '}
            Kurangi suara napas
          </label>
          <label>
            <input type="checkbox" checked={mastering} onChange={(e) => { setMastering(e.target.checked); setPresetId(null) }} />{' '}
            Mastering keras suara
          </label>
        </div>
        <div className="audio-presets">
          <label className="form-field">
            <span>Preset EQ</span>
            <select value={eqPreset} onChange={(e) => { setEqPreset(e.target.value); setPresetId(null) }}>
              <option value="">Tidak pakai</option>
              {presets?.eqPresets.map((preset) => (
                <option key={preset.key} value={preset.key}>{preset.name}</option>
              ))}
            </select>
          </label>
          <label className="form-field">
            <span>Preset kompresor</span>
            <select value={compressorPreset} onChange={(e) => { setCompressorPreset(e.target.value); setPresetId(null) }}>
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
              onChange={(e) => { setTargetLufs(Number(e.target.value)); setPresetId(null) }}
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
      <p className="audio-footnote">
        Otomatis: bagian merah muda = hening yang dibuang, tombol Hapus blok merah menghapusnya permanen dari waveform (Urungkan mengembalikan), pegangan oranye = trim awal/akhir.
        Manual: seret buat milih bagian, pegangan oranye di tepi pilihan buat geser, bagian gelap bergaris = sudah dihapus.
      </p>
    </div>
  )
}
