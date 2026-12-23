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
  Sparkles,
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
  detectSilences,
  formatSecondsClock,
  planKeepSegments,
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
  const [playing, setPlaying] = useState<'asli' | 'hasil' | null>(null)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const waveRef = useRef<HTMLDivElement | null>(null)
  const dragRef = useRef<'awal' | 'akhir' | 'seek' | null>(null)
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

  const duration = analysis?.durationSeconds ?? 0
  const silences = useMemo(
    () =>
      analysis
        ? detectSilences(analysis.levelsDb, analysis.frameSeconds, duration, sensitivity)
        : [],
    [analysis, duration, sensitivity],
  )
  const plan = useMemo(
    () =>
      analysis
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
    [analysis, duration, trimStart, trimEnd, silences, removeSilence, sensitivity, splitAt, splitKeep],
  )
  const signature = JSON.stringify({
    inputPath, outputPath, plan: plan?.segments, humRemoval, noiseReduction,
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
      setAnalysis(loaded)
      setTrimStart(0)
      setTrimEnd(loaded.durationSeconds)
      setPlayhead(0)
      setSplitAt(null)
      setSplitKeep('keduanya')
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
        keepSegments: plan.segments,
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
  }

  async function playWhich(which: 'asli' | 'hasil') {
    if (playing === which) {
      stopAudio()
      return
    }
    let path = inputPath.trim()
    if (which === 'hasil') {
      const ready = resultFresh ? result : await handleProcess()
      if (!ready) return
      path = ready.outputPath
    }
    if (!isTauri() || !path) return
    const audio = audioRef.current
    if (!audio) return
    audio.src = convertFileSrc(path)
    audio.currentTime = which === 'asli' ? playhead : 0
    await audio.play().catch(() => setError('Suara gagal diputar di aplikasi ini.'))
    setPlaying(which)
  }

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

  function onWavePointerDown(event: React.PointerEvent) {
    if (!analysis) return
    const target = (event.target as HTMLElement).closest<HTMLElement>('[data-drag]')
    dragRef.current = (target?.dataset.drag as 'awal' | 'akhir') || 'seek'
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
    } else {
      setPlayhead(time)
      if (playing === 'asli' && audioRef.current) audioRef.current.currentTime = time
    }
  }

  const percent = (seconds: number) => (duration > 0 ? (seconds / duration) * 100 : 0)

  return (
    <div className="audio-page">
      <PageHeading
        eyebrow="BERSIHKAN SUARA, BUANG HENING, LANGSUNG JADI VOICE OVER"
        title="Bersihkan Audio"
        description="Masukkan rekaman suaramu, buang bagian diam termasuk yang pendek di tengah, bersihkan, lalu kirim ke Edit Video."
      />
      <audio
        ref={audioRef}
        onEnded={() => setPlaying(null)}
        onTimeUpdate={(event) => {
          if (playing === 'asli') setPlayhead(event.currentTarget.currentTime)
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

        {analysis ? (
          <>
            <div
              className="audio-wave"
              ref={waveRef}
              onPointerDown={onWavePointerDown}
              onPointerMove={onWavePointerMove}
              onPointerUp={() => { dragRef.current = null }}
              role="slider"
              aria-label="Waveform: klik untuk lompat, seret pegangan oranye untuk trim"
              aria-valuetext={`${formatSecondsClock(playhead)} dari ${formatSecondsClock(duration)}`}
            >
              {silences.map((silence, index) => (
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
                {analysis.peaks.map((peak, index) => {
                  const tallest = Math.max(...analysis.peaks, 0.001)
                  return (
                    <span
                      key={index}
                      style={{ height: `${Math.max(4, (peak / tallest) * 100)}%` }}
                    />
                  )
                })}
              </div>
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
              <div className="audio-playhead" style={{ left: `${percent(playhead)}%` }} />
              <span className="audio-wave-time left">{formatSecondsClock(playhead)}</span>
              <span className="audio-wave-time right">{formatSecondsClock(duration)}</span>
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
              <div className="audio-duration-box">
                <strong>
                  Hasil: {Math.round(duration)} dtk → {plan ? Math.round(plan.resultSeconds) : Math.round(duration)} dtk
                </strong>
                <small>
                  {plan && plan.removedSilenceSeconds > 0.05
                    ? `${plan.removedSilenceSeconds.toFixed(1).replace('.', ',')} dtk hening dibuang, termasuk yang pendek di tengah; sisa jeda kecil tetap ada`
                    : 'Bagian merah muda = hening yang akan dibuang, termasuk pendek di tengah'}
                </small>
              </div>
            </div>

            <div className="audio-listen-row">
              <button type="button" className="button button-secondary" onClick={() => void playWhich('asli')}>
                {playing === 'asli' ? <Pause size={15} /> : <Play size={15} />} Dengar asli
              </button>
              <button type="button" className="audio-result-button" onClick={() => void playWhich('hasil')} disabled={busy}>
                {playing === 'hasil' ? <Pause size={15} /> : <Play size={15} />}
                {busy ? 'Memproses…' : 'Dengar hasil'}
              </button>
              <button
                type="button"
                className="audio-split-button"
                onClick={() => { setSplitAt(playhead); setSplitKeep('keduanya') }}
              >
                <Scissors size={15} /> Potong di sini (bagi dua)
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
        Bagian merah muda = hening yang akan dibuang, termasuk hening pendek di tengah kalimat. Pegangan oranye di
        ujung waveform = trim awal/akhir. Klik waveform untuk lompat.
      </p>
    </div>
  )
}
