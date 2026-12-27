import { useEffect, useMemo, useRef, useState } from 'react'
import { convertFileSrc, isTauri } from '@tauri-apps/api/core'
import {
  Captions,
  ChevronDown,
  ChevronRight,
  Clapperboard,
  FileAudio,
  Film,
  Music,
  Pause,
  Play,
  Scissors,
  SkipBack,
  SkipForward,
  Square,
  Trash2,
  WandSparkles,
} from 'lucide-react'
import { analyzeAudio } from '../lib/audio'
import {
  compactLevels,
  deleteClipsRange,
  detectSilences,
} from '../lib/audioEdit'
import { listCaptionPresets, listTextAnimationPresets } from '../lib/captions'
import { clipperTranscribe } from '../lib/clipper'
import { pickFile } from '../lib/filePicker'
import { oneSheetPrepareTranscriptAudio, oneSheetRender } from '../lib/oneSheet'
import {
  activeCaptionSegment,
  applyProjectEdit,
  createOneSheetProject,
  loadMusic,
  loadVideo,
  loadVoiceOver,
  oneSheetDuration,
  setPlayhead,
  setTranscript,
  transcriptPiecesFor,
  videoTimelineSeconds,
  voiceOverEndSeconds,
  voiceOverPlan,
  voiceOverWorkingSeconds,
  type OneSheetProject,
  type VoiceOverCleanSettings,
} from '../lib/oneSheetProject'
import { withCorrectedText } from '../lib/transcript'
import {
  onPotongProgress,
  potongClipAssets,
  potongProbeVideo,
} from '../lib/videoEditor'
import {
  clampExtraClip,
  formatClock,
  formatScrubTime,
  nativeAudioGain,
  segmentAtTime,
  segmentOffsets,
  sourceTimeAt,
  splitSegmentAt,
} from '../lib/videoEditorTimeline'
import './oneSheet.css'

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
  video: { path: string; name: string; duration: number; url: string }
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

function fileName(path: string): string {
  return path.split(/[\\/]/).pop() || path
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

export function OneSheetPage() {
  const [project, setProject] = useState<OneSheetProject>(() => createOneSheetProject())
  const [playing, setPlaying] = useState(false)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [progress, setProgress] = useState<number | null>(null)
  const [audioOpen, setAudioOpen] = useState(true)
  const [captionOpen, setCaptionOpen] = useState(true)
  const [transcriptOpen, setTranscriptOpen] = useState(true)
  const [captionPresets, setCaptionPresets] = useState<{ id: string; name: string }[]>([
    { id: 'stabilo-lime', name: 'Stabilo Lime' },
  ])
  const [animations, setAnimations] = useState<{ id: string; name: string }[]>([
    { id: 'pop', name: 'Pop' },
  ])
  const [mockUrls, setMockUrls] = useState<{ video: string; voiceOver: string } | null>(null)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const voiceRef = useRef<HTMLAudioElement | null>(null)
  const musicRef = useRef<HTMLAudioElement | null>(null)
  const projectRef = useRef(project)
  projectRef.current = project
  const playingRef = useRef(false)

  const total = oneSheetDuration(project)
  const vo = project.voiceOver
  const voPlan = useMemo(() => (vo ? voiceOverPlan(vo) : null), [vo])
  const activeLine = activeCaptionSegment(project)
  const viewDuration = total > 0 ? total / Math.max(1, project.zoom) : 0
  const viewStart = Math.min(
    Math.max(0, project.playheadSeconds - viewDuration / 2),
    Math.max(0, total - viewDuration),
  )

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
    setProject(next)
    setNotice('Mock uji: metadata video + voice over asli, transkrip contoh.')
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
    onPotongProgress((item) => setProgress(item.percent)).then((fn) => {
      unlisten = fn
    }).catch(() => {})
    return () => unlisten?.()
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
      video.playbackRate = segment.speed
      video.volume = Math.min(
        1,
        nativeAudioGain(current.nativeAudio) * segment.volume,
      )
      if (shouldPlay) void video.play().catch(() => {})
      else video.pause()
    } else if (video) {
      video.pause()
    }
    const voice = voiceRef.current
    if (voice && current.voiceOver) {
      const piece = transcriptPiecesFor(current).find((item) => {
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
        voice.playbackRate = piece.speed || 1
        voice.volume = Math.min(1, current.voiceOver.placement.volume)
        if (shouldPlay) void voice.play().catch(() => {})
        else voice.pause()
      } else {
        voice.pause()
      }
    }
    const music = musicRef.current
    const clip = current.musicClips[0]
    if (music && clip) {
      const local = time - clip.startAtSeconds
      if (local >= 0 && local < clip.endSeconds - clip.startSeconds) {
        const sourceTime = clip.startSeconds + local * clip.speed
        if (Math.abs(music.currentTime - sourceTime) > 0.35) {
          music.currentTime = sourceTime
        }
        music.volume = Math.min(1, clip.volume)
        if (shouldPlay) void music.play().catch(() => {})
        else music.pause()
      } else {
        music.pause()
      }
    }
  }

  function seek(time: number) {
    const next = setPlayhead(projectRef.current, time)
    setProject(next)
    syncMedia(next.playheadSeconds, playingRef.current)
  }

  function stopPlayback(atTime?: number) {
    playingRef.current = false
    setPlaying(false)
    if (atTime !== undefined) seek(atTime)
    else syncMedia(projectRef.current.playheadSeconds, false)
  }

  function togglePlay() {
    if (playingRef.current) {
      stopPlayback()
      return
    }
    if (total <= 0) return
    if (projectRef.current.playheadSeconds >= total - 0.05) seek(0)
    playingRef.current = true
    setPlaying(true)
    syncMedia(projectRef.current.playheadSeconds, true)
    let last = performance.now()
    const tick = (now: number) => {
      if (!playingRef.current) return
      const dt = (now - last) / 1000
      last = now
      const nextTime = projectRef.current.playheadSeconds + dt
      if (nextTime >= oneSheetDuration(projectRef.current)) {
        stopPlayback(oneSheetDuration(projectRef.current))
        return
      }
      setProject((current) => setPlayhead(current, nextTime))
      syncMedia(nextTime, true)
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
      setNotice(`Video ${fileName(path)} masuk jalur Video (${formatClock(probe.durationSeconds)}).`)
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
      setNotice(
        `Voice over ${fileName(path)} masuk (${formatClock(analysis.durationSeconds)}). ` +
          'Buang hening + preset bersih di panel Audio, tanpa render per edit.',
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
      setNotice(`Musik ${clip.sourceName} masuk jalur Musik (volume 18%).`)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy('')
    }
  }

  async function handleTranscribe() {
    if (project.videoSegments.length === 0) {
      setError('Muat video dulu, transkrip mengikuti garis waktu gabungan.')
      return
    }
    setBusy('transkrip')
    setError('')
    try {
      const audio = await oneSheetPrepareTranscriptAudio(project)
      const result = await clipperTranscribe(audio.audioPath)
      setProject((current) => setTranscript(current, result.segments))
      setNotice(
        `Transkrip selesai: ${result.segments.length} baris dari ` +
          `${vo ? 'voice over hasil edit' : 'suara bawaan hasil potongan'}. ` +
          'Edit sesudah ini memetakan caption mengikuti, atau menandai basi.',
      )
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
    stopPlayback()
    setBusy('render')
    setError('')
    setProgress(0)
    try {
      const result = await oneSheetRender(project)
      setNotice(
        `Render final selesai satu encode: ${result.fileName ?? result.outputPath} ` +
          `(${formatClock(result.durationSeconds)}), masuk Hasil Produksi.`,
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy('')
      setProgress(null)
    }
  }

  function laneSeek(event: React.PointerEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect()
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width))
    seek(viewStart + ratio * viewDuration)
  }

  function percent(time: number): string {
    if (viewDuration <= 0) return '0%'
    return `${((time - viewStart) / viewDuration) * 100}%`
  }

  function widthPercent(seconds: number): string {
    if (viewDuration <= 0) return '0%'
    return `${(seconds / viewDuration) * 100}%`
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

  const waveformBars = useMemo(() => {
    if (!vo || vo.peaks.length === 0) return []
    const bars = 160
    return Array.from({ length: bars }, (_, i) => {
      const index = Math.min(
        vo.peaks.length - 1,
        Math.floor((i / bars) * vo.peaks.length),
      )
      return vo.peaks[index] ?? 0
    })
  }, [vo])

  return (
    <div className="one-sheet" data-testid="one-sheet">
      <div className="one-sheet-toolbar">
        <input
          className="one-sheet-title"
          value={project.title}
          placeholder="Judul video"
          onChange={(e) => setProject((c) => ({ ...c, title: e.target.value }))}
        />
        <button type="button" className="button" onClick={() => void pickVideo()} disabled={busy !== ''}>
          <Film size={16} /> Muat Video
        </button>
        <button type="button" className="button" onClick={() => void pickVoiceOver()} disabled={busy !== ''}>
          <FileAudio size={16} /> Muat Voice Over
        </button>
        <button type="button" className="button" onClick={() => void pickMusic()} disabled={busy !== ''}>
          <Music size={16} /> Musik
        </button>
        <span className="one-sheet-spacer" />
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
      {notice && <div className="one-sheet-notice">{notice}</div>}
      {project.transcriptStale && (
        <div className="one-sheet-error" data-testid="transcript-stale">
          Caption basi sesudah edit terakhir dan tidak bisa dipetakan aman.
          Transkrip ulang supaya sinkron lagi.
        </div>
      )}

      <div className="one-sheet-main">
        <section className="one-sheet-preview">
          <div className="one-sheet-frame">
            {videoSrc ? (
              <video ref={videoRef} src={videoSrc} playsInline preload="auto" />
            ) : (
              <div className="one-sheet-empty">
                Muat video atau voice over dulu, urutan bebas.
                <br />
                Semua edit di lembar ini, render sekali di akhir.
              </div>
            )}
            {activeLine && project.captionStyle.useCaption && (
              <div
                className="one-sheet-caption-overlay"
                data-testid="caption-overlay"
                style={{
                  top: `${project.captionStyle.yPercent}%`,
                  left: `${project.captionStyle.xPercent}%`,
                  transform: `translate(-50%, -50%) scale(${project.captionStyle.scalePercent / 100})`,
                }}
              >
                {activeLine.text}
              </div>
            )}
          </div>
          {voiceSrc && <audio ref={voiceRef} src={voiceSrc} preload="auto" />}
          {musicSrc && <audio ref={musicRef} src={musicSrc} preload="auto" />}
          <div className="one-sheet-transport">
            <button type="button" title="Ke awal" onClick={() => seek(0)}>
              <SkipBack size={18} />
            </button>
            <button
              type="button"
              title={playing ? 'Jeda' : 'Putar'}
              data-testid="transport-play"
              onClick={togglePlay}
            >
              {playing ? <Pause size={20} /> : <Play size={20} />}
            </button>
            <button type="button" title="Berhenti" onClick={() => stopPlayback(0)}>
              <Square size={16} />
            </button>
            <button type="button" title="Ke akhir" onClick={() => seek(total)}>
              <SkipForward size={18} />
            </button>
            <span className="one-sheet-clock" data-testid="playhead-time">
              {formatScrubTime(project.playheadSeconds)} / {formatClock(total)}
            </span>
            <label className="one-sheet-zoom">
              Zoom
              <input
                type="range" min={1} max={12} step={0.5} value={project.zoom}
                onChange={(e) => setProject((c) => ({ ...c, zoom: Number(e.target.value) }))}
              />
            </label>
          </div>
        </section>

        <aside className="one-sheet-panels">
          <section className="one-sheet-panel">
            <button
              type="button" className="one-sheet-panel-head" data-testid="panel-audio-toggle"
              onClick={() => setAudioOpen((open) => !open)}
            >
              {audioOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
              Audio {vo ? `· ${vo.sourceName}` : ''}
            </button>
            {audioOpen && (
              <div className="one-sheet-panel-body">
                {vo && voPlan ? (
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
                    <div className="one-sheet-row">
                      {CLEAN_PRESETS.map((preset) => (
                        <button
                          key={preset.id} type="button"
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
                        type="range" min={0} max={1.5} step={0.05} value={vo.placement.volume}
                        onChange={(e) => editVoiceOver({
                          placement: { ...vo.placement, volume: Number(e.target.value) },
                        })}
                      />
                    </label>
                    {vo.mode === 'manual' && project.selection.range && (
                      <button
                        type="button" className="button"
                        onClick={() => {
                          const range = project.selection.range
                          if (!range) return
                          const start = (range.start - vo.placement.startAtSeconds) * vo.placement.speed
                          const end = (range.end - vo.placement.startAtSeconds) * vo.placement.speed
                          editVoiceOver({
                            manualClips: deleteClipsRange(vo.manualClips, start, end),
                          })
                        }}
                      >
                        <Trash2 size={15} /> Hapus bagian terpilih
                      </button>
                    )}
                  </>
                ) : (
                  <p className="one-sheet-hint">
                    Belum ada voice over. Muat file audio, buang hening dan
                    preset bersih dikerjakan di sini tanpa pindah halaman.
                  </p>
                )}
                <label className="one-sheet-check">
                  <input
                    type="checkbox" checked={project.nativeAudio.muted}
                    onChange={(e) => edit({
                      nativeAudio: { ...project.nativeAudio, muted: e.target.checked },
                    })}
                  />
                  Bisukan suara bawaan video
                </label>
                <label className="one-sheet-field">
                  Volume suara bawaan {Math.round(project.nativeAudio.volume * 100)}%
                  <input
                    type="range" min={0} max={1} step={0.05} value={project.nativeAudio.volume}
                    onChange={(e) => edit({
                      nativeAudio: { ...project.nativeAudio, volume: Number(e.target.value) },
                    })}
                  />
                </label>
              </div>
            )}
          </section>

          <section className="one-sheet-panel">
            <button
              type="button" className="one-sheet-panel-head" data-testid="panel-caption-toggle"
              onClick={() => setCaptionOpen((open) => !open)}
            >
              {captionOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
              Caption
            </button>
            {captionOpen && (
              <div className="one-sheet-panel-body">
                <button
                  type="button" className="button" data-testid="transcribe"
                  onClick={() => void handleTranscribe()}
                  disabled={busy !== '' || project.videoSegments.length === 0}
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
                <label className="one-sheet-field">
                  Model caption
                  <select
                    value={project.captionStyle.presetId}
                    onChange={(e) => edit({
                      captionStyle: { ...project.captionStyle, presetId: e.target.value },
                    })}
                  >
                    {captionPresets.map((preset) => (
                      <option key={preset.id} value={preset.id}>{preset.name}</option>
                    ))}
                  </select>
                </label>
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
                  Posisi vertikal {project.captionStyle.yPercent}%
                  <input
                    type="range" min={15} max={64} step={1} value={project.captionStyle.yPercent}
                    onChange={(e) => edit({
                      captionStyle: { ...project.captionStyle, yPercent: Number(e.target.value) },
                    })}
                  />
                </label>
                <p className="one-sheet-hint">
                  Di atas 65% masuk zona keranjang produk, jadi dibatasi 64%.
                </p>
              </div>
            )}
          </section>

          <section className="one-sheet-panel">
            <button
              type="button" className="one-sheet-panel-head" data-testid="panel-transcript-toggle"
              onClick={() => setTranscriptOpen((open) => !open)}
            >
              {transcriptOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
              Transkrip {project.transcript.length ? `· ${project.transcript.length} baris` : ''}
            </button>
            {transcriptOpen && (
              <div className="one-sheet-transcript">
                {project.transcript.length === 0 && (
                  <p className="one-sheet-hint">
                    Belum ada transkrip. Klik Transkrip Otomatis di panel
                    Caption; klik baris di sini memindah playhead yang sama.
                  </p>
                )}
                {project.transcript.map((line) => (
                  <div
                    key={line.id}
                    className={activeLine?.id === line.id ? 'one-sheet-line active' : 'one-sheet-line'}
                    data-testid={`caption-line-${line.id}`}
                  >
                    <button type="button" className="one-sheet-line-time" onClick={() => seek(line.start)}>
                      {formatClock(line.start)}
                    </button>
                    <input
                      value={line.text}
                      onChange={(e) => edit({
                        transcript: project.transcript.map((item) =>
                          item.id === line.id ? withCorrectedText(item, e.target.value) : item,
                        ),
                      })}
                    />
                  </div>
                ))}
              </div>
            )}
          </section>
        </aside>
      </div>

      <section className="one-sheet-lanes" data-testid="lanes">
        <div className="one-sheet-lane">
          <span className="one-sheet-lane-label"><Film size={14} /> Video</span>
          <div className="one-sheet-track" data-testid="lane-video" onPointerDown={laneSeek}>
            {project.videoSegments.map((segment, index) => (
              <button
                key={segment.id} type="button"
                className="one-sheet-block video"
                style={{
                  left: percent(offsets[index]),
                  width: widthPercent(
                    (segment.endSeconds - segment.startSeconds) / segment.speed,
                  ),
                }}
                onClick={() => edit({
                  selection: { kind: 'video', id: segment.id, range: null },
                })}
              >
                {segment.sourceName}
              </button>
            ))}
            <span className="one-sheet-playhead" style={{ left: percent(project.playheadSeconds) }} />
          </div>
          <span className="one-sheet-lane-actions">
            <button
              type="button" title="Potong di playhead"
              onClick={() => {
                const at = segmentAtTime(project.videoSegments, project.playheadSeconds)
                if (!at) return
                const next = splitSegmentAt(
                  project.videoSegments, at.index, project.playheadSeconds,
                )
                if (next) edit({ videoSegments: next })
              }}
            >
              <Scissors size={15} />
            </button>
          </span>
        </div>

        <div className="one-sheet-lane">
          <span className="one-sheet-lane-label">Suara bawaan</span>
          <div className="one-sheet-track" data-testid="lane-native" onPointerDown={laneSeek}>
            {project.videoSegments.length > 0 && (
              <span
                className={project.nativeAudio.muted ? 'one-sheet-block native muted' : 'one-sheet-block native'}
                style={{ left: percent(0), width: widthPercent(videoTimelineSeconds(project)) }}
              >
                {project.nativeAudio.muted
                  ? 'bisu'
                  : `${Math.round(project.nativeAudio.volume * 100)}%`}
              </span>
            )}
            <span className="one-sheet-playhead" style={{ left: percent(project.playheadSeconds) }} />
          </div>
          <span className="one-sheet-lane-actions" />
        </div>

        <div className="one-sheet-lane">
          <span className="one-sheet-lane-label"><FileAudio size={14} /> Voice Over</span>
          <div className="one-sheet-track tall" data-testid="lane-voiceover" onPointerDown={laneSeek}>
            {vo && voPlan && (
              <span
                className="one-sheet-block voiceover"
                style={{
                  left: percent(vo.placement.startAtSeconds),
                  width: widthPercent(voiceOverEndSeconds(project) - vo.placement.startAtSeconds),
                }}
              >
                <span className="one-sheet-wave">
                  {waveformBars.map((peak, i) => (
                    <i key={i} style={{ height: `${Math.max(8, peak * 100)}%` }} />
                  ))}
                </span>
                {vo.silence.removeSilence && silences.map((silence, i) => (
                  <span
                    key={i} className="one-sheet-silence"
                    style={{
                      left: `${(silence.start / Math.max(0.01, voiceOverWorkingSeconds(vo))) * 100}%`,
                      width: `${((silence.end - silence.start) / Math.max(0.01, voiceOverWorkingSeconds(vo))) * 100}%`,
                    }}
                  />
                ))}
                <em>{vo.sourceName}</em>
              </span>
            )}
            <span className="one-sheet-playhead" style={{ left: percent(project.playheadSeconds) }} />
          </div>
          <span className="one-sheet-lane-actions" />
        </div>

        <div className="one-sheet-lane">
          <span className="one-sheet-lane-label"><Music size={14} /> Musik</span>
          <div className="one-sheet-track" data-testid="lane-music" onPointerDown={laneSeek}>
            {project.musicClips.map((clip) => (
              <span
                key={clip.id} className="one-sheet-block music"
                style={{
                  left: percent(clip.startAtSeconds),
                  width: widthPercent(
                    (clip.endSeconds - clip.startSeconds) / clip.speed,
                  ),
                }}
              >
                {clip.sourceName}
              </span>
            ))}
            <span className="one-sheet-playhead" style={{ left: percent(project.playheadSeconds) }} />
          </div>
          <span className="one-sheet-lane-actions" />
        </div>

        <div className="one-sheet-lane">
          <span className="one-sheet-lane-label"><Captions size={14} /> Caption</span>
          <div className="one-sheet-track" data-testid="lane-caption" onPointerDown={laneSeek}>
            {project.transcript.map((line) => (
              <button
                key={line.id} type="button"
                className={activeLine?.id === line.id ? 'one-sheet-block caption active' : 'one-sheet-block caption'}
                data-testid={`caption-block-${line.id}`}
                style={{
                  left: percent(line.start),
                  width: widthPercent(Math.max(0.2, line.end - line.start)),
                }}
                onClick={() => seek(line.start)}
              >
                {line.text}
              </button>
            ))}
            <span className="one-sheet-playhead" style={{ left: percent(project.playheadSeconds) }} />
          </div>
          <span className="one-sheet-lane-actions" />
        </div>
      </section>
    </div>
  )
}
