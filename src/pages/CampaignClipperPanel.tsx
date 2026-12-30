import { useEffect, useMemo, useRef, useState } from 'react'
import { convertFileSrc, isTauri } from '@tauri-apps/api/core'
import { Bell, Check, Copy, Download, FolderOpen, Music, Pause, Play, Plus, Scissors, Sparkles, TriangleAlert, Upload, X } from 'lucide-react'
import {
  activeCaption,
  approvePieces,
  buildCombinations,
  cancelledProgress,
  cancelSummary,
  buildDescription,
  campaignCutPieces,
  campaignListVideos,
  campaignPreviewProxy,
  campaignProbeMedia,
  campaignRenderOne,
  combinationCaptions,
  combinationDuration,
  combinationPreviewTimeline,
  locateCombinationPreview,
  duplicatePieceIds,
  freshCampaignProject,
  campaignMusicSummary,
  hookBoxLines,
  hookTextSeconds,
  localMarks,
  neutralVariation,
  normalizeCampaignMusic,
  normalizeCaptionByRole,
  normalizeVariation,
  renderVariationFor,
  variationSummary,
  piecePreviewRelative,
  piecePreviewWindow,
  piecesFromMarks,
  preservePieceDecisions,
  refreshPieceTextFromSegments,
  resumePlan,
  roleLabel,
  sanitizeSavedStatus,
  sortForReview,
  uniqueCoverTitles,
  type CampaignMusicSettings,
  type CampaignPiece,
  type CaptionByRole,
  type CampaignRole,
  type RenderVariation,
} from '../lib/campaignClipper'
import { clipperTranscribe } from '../lib/clipper'
import { buildCampaignInitialPrompt, getWhisperModel } from '../lib/whisperSettings'
import { pickFile, pickFiles, pickFolder, saveTextFile } from '../lib/filePicker'
import {
  classifyCampaignTranscript,
  correctTranscriptWithGemini,
  hasGeminiApiKey,
} from '../lib/geminiDirector'
import {
  applyImportedTranscripts,
  applyTranscriptCorrectionsPreservingTimes,
  buildCampaignTranscriptExport,
  campaignTranscriptsToText,
  diffWords,
  formatTimestamp,
  parseCampaignTranscriptImport,
  withCorrectedText,
  type TranscriptSegment,
} from '../lib/transcript'
import './campaignClipper.css'

const storageKey = 'lemo-campaign-clipper-v1'

interface Saved {
  campaignName: string
  sourceFiles: string[]
  reviewDir: string
  outputDir: string
  hashtags: string
  tag: string
  includeCta: boolean
  showCaptions?: boolean
  captionByRole?: Partial<CaptionByRole>
  maxFinals: number
  targetDuration?: number
  pieces: CampaignPiece[]
  // Resume sesudah tutup app / git pull: semua opsional agar simpanan lama tetap terbaca.
  status?: Record<string, string>
  transcripts?: Record<string, TranscriptSegment[]>
  activeSource?: string
  proposals?: Record<string, string>
  reviewIndex?: number
  renderQueue?: { id: string; label: string; state: string; outputPath?: string; description?: string; variation?: string; coverPath?: string }[]
  transcriptAiFixed?: Record<string, { corrections: number; fixedAt: string }>
  maxFinalsDefault5?: boolean
  variationsEnabled?: boolean
  renderVariations?: Record<string, RenderVariation>
  music?: Partial<CampaignMusicSettings>
}

function loadSaved(): Partial<Saved> {
  try {
    return JSON.parse(localStorage.getItem(storageKey) ?? '{}') as Partial<Saved>
  } catch {
    return {}
  }
}

const fileName = (path: string) => path.split(/[\\/]/).pop() ?? path

interface CampaignProgress {
  label: string
  total: number
  done: number
  ok: number
  failed: number
  current: string
  state: 'running' | 'done' | 'failed' | 'cancelled'
}

interface CampaignNotice { id: number; kind: 'ok' | 'fail' | 'info'; text: string }
const isMandatoryHook = (path: string) => /hook|wajib/i.test(fileName(path))

export function CampaignClipperPanel() {
  const [saved] = useState(loadSaved)
  const [campaignName, setCampaignName] = useState(saved.campaignName ?? '')
  const [sourceFiles, setSourceFiles] = useState<string[]>(saved.sourceFiles ?? [])
  const [reviewDir, setReviewDir] = useState(saved.reviewDir ?? '')
  const [outputDir, setOutputDir] = useState(saved.outputDir ?? '')
  const [hashtags, setHashtags] = useState(saved.hashtags ?? '')
  const [tag, setTag] = useState(saved.tag ?? '')
  const [includeCta, setIncludeCta] = useState(saved.includeCta ?? true)
  // Saklar caption kita per kolom Hook/Isi/CTA: bawaan hidup semua;
  // matikan per peran bila bagian itu di video sumber sudah ada teks
  // bawaannya. Simpanan lama (satu saklar global) jadi nilai awal ketiganya.
  const [captionByRole, setCaptionByRole] = useState<CaptionByRole>(
    () => normalizeCaptionByRole(saved.captionByRole, saved.showCaptions),
  )
  // Bawaan 5 video final saja; simpanan lama (bawaan 30) sekali dipindah ke 5,
  // sesudah itu pilihan pengguna tersimpan seperti biasa.
  const [maxFinals, setMaxFinals] = useState(saved.maxFinalsDefault5 ? (saved.maxFinals ?? 5) : 5)
  const [targetDuration, setTargetDuration] = useState(saved.targetDuration ?? 30)
  // Variasi render anti konten berulang: bawaan hidup, tersimpan per klip final.
  const [variationsEnabled, setVariationsEnabled] = useState(saved.variationsEnabled ?? true)
  const [renderVariations, setRenderVariations] = useState<Record<string, RenderVariation>>(saved.renderVariations ?? {})
  // Musik latar opsional: bawaan volume pelan 12% + fade 1 detik,
  // pilihan file/volume/fade tersimpan dan dipakai semua render final.
  const [music, setMusic] = useState<CampaignMusicSettings>(() => normalizeCampaignMusic(saved.music))
  const [pieces, setPieces] = useState<CampaignPiece[]>(saved.pieces ?? [])
  const [activeSource, setActiveSource] = useState(saved.activeSource ?? '')
  const [transcripts, setTranscripts] = useState<Record<string, TranscriptSegment[]>>(saved.transcripts ?? {})
  const [segments, setSegments] = useState<TranscriptSegment[]>(
    saved.activeSource ? (saved.transcripts?.[saved.activeSource] ?? []) : [],
  )
  const [proposals, setProposals] = useState<Record<string, string>>(saved.proposals ?? {})
  const [editingId, setEditingId] = useState<string | null>(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [status, setStatus] = useState<Record<string, string>>(() => sanitizeSavedStatus(saved.status ?? {}))
  const [reviewIndex, setReviewIndex] = useState(saved.reviewIndex ?? 0)
  const [transcriptAiFixed, setTranscriptAiFixed] = useState(saved.transcriptAiFixed ?? {})
  const [comboIndex, setComboIndex] = useState(0)
  const [comboPart, setComboPart] = useState(0)
  const [reviewTime, setReviewTime] = useState(0)
  const [reviewPlaying, setReviewPlaying] = useState(false)
  const [comboTime, setComboTime] = useState(0)
  const [comboPlaying, setComboPlaying] = useState(false)
  const [proxyByPiece, setProxyByPiece] = useState<Record<string, string>>({})
  const [proxyState, setProxyState] = useState<Record<string, string>>({})
  const [proxyNonce, setProxyNonce] = useState(0)
  const [progress, setProgress] = useState<CampaignProgress | null>(null)
  const [cancelRequested, setCancelRequested] = useState(false)
  const cancelRef = useRef(false)
  const [notices, setNotices] = useState<CampaignNotice[]>([])
  const [renderQueue, setRenderQueue] = useState<{ id: string; label: string; state: string; outputPath?: string; description?: string; variation?: string; coverPath?: string }[]>(
    (saved.renderQueue ?? []).map((row) => row.state === 'Merender…' || row.state === 'Menunggu'
      ? { ...row, state: 'Terputus saat app ditutup — render ulang' }
      : row),
  )
  const reviewVideoRef = useRef<HTMLVideoElement | null>(null)
  const pendingReviewPlayRef = useRef(false)
  const comboVideoRef = useRef<HTMLVideoElement | null>(null)
  const pendingComboPlayRef = useRef(false)
  const pendingComboSeekRef = useRef<number | null>(null)
  const importTranscriptRef = useRef<HTMLInputElement | null>(null)

  // Transkrip aktif (termasuk edit manual/koreksi AI) ikut tersimpan per file.
  useEffect(() => {
    if (!activeSource || !segments.length) return
    setTranscripts((prev) => (prev[activeSource] === segments ? prev : { ...prev, [activeSource]: segments }))
  }, [activeSource, segments])

  // Bawaan hanya 5 video final: skor tinggi, footage/produk menyebar.
  const combinations = useMemo(
    () => buildCombinations(pieces, includeCta, maxFinals, targetDuration),
    [pieces, includeCta, maxFinals, targetDuration],
  )
  // Judul cover spesifik per video dan tidak boleh sama antar-klip final.
  const coverTitles = useMemo(
    () => uniqueCoverTitles(combinations, campaignName),
    [combinations, campaignName],
  )

  useEffect(() => {
    const data: Saved = {
      campaignName, sourceFiles, reviewDir, outputDir, hashtags, tag, includeCta, showCaptions: captionByRole.hook && captionByRole.isi && captionByRole.cta, captionByRole, maxFinals, targetDuration, pieces,
      status, transcripts, activeSource, proposals, reviewIndex, renderQueue, transcriptAiFixed, maxFinalsDefault5: true, variationsEnabled, music, renderVariations: variationsEnabled ? { ...renderVariations, ...Object.fromEntries(combinations.map((combo, index) => [combo.id, { ...normalizeVariation(renderVariations[combo.id] ?? renderVariationFor(combo, index, campaignName), combo, campaignName), hookText: coverTitles.get(combo.id) ?? '', hookTitleVersion: 3 }])) } : renderVariations,
    }
    try {
      localStorage.setItem(storageKey, JSON.stringify(data))
    } catch {
      // localStorage penuh: simpan versi ramping (transkrip tanpa waktu per kata,
      // caption nanti proporsional) agar state inti tetap tidak hilang.
      try {
        const slim: Saved = {
          ...data,
          transcripts: Object.fromEntries(Object.entries(transcripts).map(([path, segs]) => [
            path, segs.map((seg) => ({ ...seg, words: [] })),
          ])),
        }
        localStorage.setItem(storageKey, JSON.stringify(slim))
      } catch { /* tetap penuh: lanjut di memori */ }
    }
  }, [campaignName, sourceFiles, reviewDir, outputDir, hashtags, tag, includeCta, captionByRole, maxFinals, targetDuration, pieces,
    status, transcripts, activeSource, proposals, reviewIndex, renderQueue, transcriptAiFixed, variationsEnabled, music, renderVariations, combinations, coverTitles])

  const reviewPieces = useMemo(() => sortForReview(pieces), [pieces])
  const dupIds = useMemo(() => duplicatePieceIds(pieces), [pieces])
  const currentPiece = reviewPieces[Math.min(reviewIndex, Math.max(0, reviewPieces.length - 1))]
  const currentCombo = combinations[Math.min(comboIndex, Math.max(0, combinations.length - 1))]
  // Variasi tiap klip final: yang sudah tersimpan dipakai lagi persis,
  // yang baru dapat preset berikutnya. Preview dan render memakai ini.
  const variationFor = (combo: typeof combinations[number], index: number): RenderVariation => ({
    ...normalizeVariation(variationsEnabled
      ? (renderVariations[combo.id] ?? renderVariationFor(combo, index, campaignName))
      : neutralVariation(combo, campaignName), combo, campaignName),
    hookText: coverTitles.get(combo.id) ?? '',
    hookTitleVersion: 3,
  })
  const currentVariation = currentCombo
    ? variationFor(currentCombo, Math.min(comboIndex, Math.max(0, combinations.length - 1)))
    : null
  const comboParts = currentCombo
    ? [currentCombo.hook, currentCombo.isi, currentCombo.cta].filter((p): p is CampaignPiece => !!p)
    : []
  // Preview gabungan = satu timeline Hook+Isi+CTA. comboTime adalah
  // waktu lokal di bagian yang sedang main; waktu globalnya offset
  // bagian itu + comboTime, totalnya perkiraan durasi klip final.
  const comboTimeline = currentCombo ? combinationPreviewTimeline(currentCombo) : []
  const activeComboPart = Math.min(comboPart, Math.max(0, comboTimeline.length - 1))
  const comboRow = comboTimeline[activeComboPart]
  const comboTotal = currentCombo ? combinationDuration(currentCombo) : 0
  const comboGlobalTime = comboRow
    ? Math.min(comboTotal, comboRow.offset + Math.min(comboTime, comboRow.duration))
    : 0
  const approvedCount = pieces.filter((p) => p.status === 'approved').length
  const pendingCount = pieces.filter((p) => p.status === 'pending').length
  const pendingHighCount = pieces.filter((p) => p.status === 'pending' && p.score >= 80).length
  const storedTranscriptPaths = sourceFiles.filter((path) =>
    (path === activeSource && segments.length) || transcripts[path]?.length)
  const unfixedTranscriptCount = storedTranscriptPaths.filter((path) => !transcriptAiFixed[path]).length
  const reviewProxyPath = currentPiece ? proxyByPiece[currentPiece.id] : undefined
  const reviewWindow = currentPiece ? piecePreviewWindow(currentPiece, true) : { start: 0, end: 0, duration: 0 }

  // Preview SELALU lewat proxy MP4 ringan per potongan: MOV/HEVC tidak
  // bisa diputar WebView, dan file sumber di luar scope asset protocol
  // (mis. F:\\bahan...) tampil hitam walau MP4. Backend membuka izin
  // asset protocol untuk file proxy-nya.
  const comboPiece = comboParts[activeComboPart]
  useEffect(() => {
    // Semua bagian klip gabungan disiapkan proxy-nya di depan, biar
    // sambungan Hook -> Isi -> CTA tidak berhenti menunggu proxy.
    const targets = [currentPiece, ...comboParts].filter((piece): piece is CampaignPiece => !!piece)
    for (const piece of targets) {
      if (proxyByPiece[piece.id] || proxyState[piece.id]?.startsWith('Membuat')) continue
      if (!isTauri()) {
        setProxyState((prev) => ({ ...prev, [piece.id]: 'Membuat proxy preview…' }))
        continue
      }
      setProxyState((prev) => ({ ...prev, [piece.id]: 'Membuat proxy preview…' }))
      campaignPreviewProxy(piece)
        .then((result) => {
          setProxyByPiece((prev) => ({ ...prev, [piece.id]: result.proxyPath }))
          setProxyState((prev) => ({ ...prev, [piece.id]: result.cached ? 'Proxy preview siap (cache)' : 'Proxy preview siap' }))
        })
        .catch((cause) => {
          setProxyState((prev) => ({
            ...prev,
            [piece.id]: `Proxy preview gagal: ${cause instanceof Error ? cause.message : String(cause)}`,
          }))
        })
    }
    // proxyState sengaja tidak jadi dependensi: status per potongan dijaga di dalam.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentPiece?.id, currentCombo?.id, proxyNonce])

  // Klik potongan: preview mulai persis di start potongan lalu jalan,
  // berhenti/loop di end — bukan memutar video sumber utuh.
  function selectReview(index: number) {
    pendingReviewPlayRef.current = true
    setReviewTime(0)
    setReviewIndex(index)
    // Potongan yang sama diklik lagi: video tidak remount, putar ulang dari start.
    const video = reviewVideoRef.current
    if (video && reviewPieces[index]?.id === currentPiece?.id && reviewProxyPath) {
      video.currentTime = reviewWindow.start
      void video.play().catch(() => setError('Preview belum bisa diputar. Tunggu proxy siap atau klik Coba lagi.'))
    }
  }

  function toggleReviewPlay() {
    const video = reviewVideoRef.current
    if (!video || !currentPiece) return
    if (!reviewProxyPath) {
      pendingReviewPlayRef.current = true
      return
    }
    if (video.paused) {
      if (video.currentTime < reviewWindow.start || video.currentTime >= reviewWindow.end - 0.05) {
        video.currentTime = reviewWindow.start
      }
      void video.play().catch(() => setError('Preview belum bisa diputar. Tunggu proxy siap atau klik Coba lagi.'))
    } else {
      video.pause()
    }
  }

  // Jaga batas end lebih rapat dari timeupdate: loop balik ke start potongan.
  useEffect(() => {
    if (!reviewPlaying || !currentPiece) return
    const timer = window.setInterval(() => {
      const video = reviewVideoRef.current
      if (!video) return
      if (video.currentTime >= reviewWindow.end - 0.03) {
        video.currentTime = reviewWindow.start
        setReviewTime(0)
      } else {
        setReviewTime(piecePreviewRelative(currentPiece, video.currentTime, true))
      }
    }, 50)
    return () => window.clearInterval(timer)
  }, [reviewPlaying, currentPiece, reviewWindow.start, reviewWindow.end])

  // --- Preview gabungan Tahap 2: Hook -> Isi -> CTA berurutan ---
  // Satu video element dipakai bergantian per bagian (proxy per
  // potongan), tetapi transport-nya satu garis waktu total klip final.
  function playComboVideo() {
    const video = comboVideoRef.current
    if (!video || !comboPiece || !proxyByPiece[comboPiece.id]) {
      pendingComboPlayRef.current = true
      return
    }
    void video.play().catch(() => {
      pendingComboPlayRef.current = true
      setError('Preview gabungan belum bisa diputar. Tunggu proxy siap, lalu klik Preview gabungan lagi.')
    })
  }

  function advanceComboPart() {
    if (!currentCombo) return
    if (activeComboPart < comboTimeline.length - 1) {
      pendingComboPlayRef.current = true
      pendingComboSeekRef.current = 0
      setComboTime(0)
      setComboPart(activeComboPart + 1)
    } else {
      pendingComboPlayRef.current = false
      setComboPlaying(false)
      setComboTime(comboRow?.duration ?? 0)
    }
  }

  function startComboPreview() {
    if (!currentCombo) return
    setError('')
    pendingComboPlayRef.current = true
    pendingComboSeekRef.current = 0
    setComboTime(0)
    if (activeComboPart !== 0) {
      setComboPart(0)
    } else {
      const video = comboVideoRef.current
      if (video && comboPiece && proxyByPiece[comboPiece.id]) {
        video.currentTime = 0
        playComboVideo()
      }
    }
  }

  function toggleComboPlay() {
    const video = comboVideoRef.current
    if (!currentCombo) return
    if (comboPlaying) {
      pendingComboPlayRef.current = false
      video?.pause()
      setComboPlaying(false)
      return
    }
    // Sudah di ujung klip: putar lagi dari Hook.
    if (comboGlobalTime >= comboTotal - 0.05) {
      startComboPreview()
      return
    }
    pendingComboPlayRef.current = true
    playComboVideo()
  }

  function seekCombo(globalSeconds: number) {
    if (!currentCombo) return
    const located = locateCombinationPreview(currentCombo, globalSeconds)
    pendingComboSeekRef.current = located.localSeconds
    setComboTime(located.localSeconds)
    if (located.partIndex !== activeComboPart) {
      if (comboPlaying) pendingComboPlayRef.current = true
      setComboPart(located.partIndex)
    } else {
      const video = comboVideoRef.current
      if (video && comboPiece && proxyByPiece[comboPiece.id]) {
        video.currentTime = located.localSeconds
      }
    }
  }

  // Batas pangkasan Isi dijaga rapat: lewat durasi plan langsung
  // lanjut bagian berikutnya, sama seperti render final.
  useEffect(() => {
    if (!comboPlaying || !comboRow) return
    const timer = window.setInterval(() => {
      const video = comboVideoRef.current
      if (!video) return
      if (video.currentTime >= comboRow.duration - 0.03) {
        advanceComboPart()
      } else {
        setComboTime(video.currentTime)
      }
    }, 50)
    return () => window.clearInterval(timer)
    // advanceComboPart membaca state terbaru tiap render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [comboPlaying, activeComboPart, comboRow?.duration, currentCombo?.id])

  async function guard(label: string, work: () => Promise<void>) {
    cancelRef.current = false
    setCancelRequested(false)
    setBusy(label)
    setError('')
    try { await work() } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy('')
      cancelRef.current = false
      setCancelRequested(false)
    }
  }

  // Batalkan proses panjang (transkrip/benerin AI/potong/render): file
  // yang sedang jalan diselesaikan dulu (invoke Whisper/FFmpeg tidak bisa
  // diputus di tengah), sisanya berhenti. Hasil yang beres sudah tersimpan
  // per file, jadi lanjut lagi tidak mengulang yang selesai.
  function requestCancel() {
    cancelRef.current = true
    setCancelRequested(true)
  }
  const isCancelled = () => cancelRef.current

  // Satu ringkasan saja: notif baru menggantikan yang lama, tidak menumpuk
  // ke bawah. Sukses/info hilang otomatis; error penting tetap tampil
  // sampai ditutup manual.
  useEffect(() => {
    const notice = notices[0]
    if (!notice || notice.kind === 'fail') return
    const timer = window.setTimeout(
      () => setNotices((prev) => prev.filter((n) => n.id !== notice.id)),
      6000,
    )
    return () => window.clearTimeout(timer)
  }, [notices])

  // Bar progress yang sudah selesai juga hilang otomatis biar tidak
  // menghalangi layar; yang gagal tetap tampil sebagai peringatan.
  useEffect(() => {
    if (!progress || (progress.state !== 'done' && progress.state !== 'cancelled')) return
    const timer = window.setTimeout(() => setProgress(null), 8000)
    return () => window.clearTimeout(timer)
  }, [progress])

  function notify(kind: CampaignNotice['kind'], text: string) {
    // Berhasil per file tidak perlu notif: progress bar sudah menunjukkannya.
    // Yang tampil cukup ringkasan akhir (dan kegagalan).
    if (kind === 'ok' && /^(Selesai|Render selesai|Transkrip beres|Transkrip ulang beres) \d+\//.test(text)) return
    setNotices([{ id: Date.now() + Math.random(), kind, text }])
    // Notif sistem hanya bila izin sudah diberikan; notif dalam app selalu tampil.
    try {
      if (kind !== 'info' && 'Notification' in window && Notification.permission === 'granted') {
        new Notification('Lemo Studio — Campaign Clipper', { body: text })
      }
    } catch { /* webview tanpa Notification: abaikan */ }
  }

  const addFiles = (files: string[]) =>
    setSourceFiles((prev) => [...new Set([...prev, ...files])])

  // Proyek Baru/Bersihkan: kosongkan state campaign di app saja
  // (nama, footage, transkrip, potongan, keputusan Setuju/Buang,
  // antrean render, variasi, musik) biar mulai bersih dari nol.
  // File footage, potongan mentah, dan hasil render di folder
  // pengguna TIDAK dihapus.
  function handleNewProject() {
    if (busy) return
    const confirmed = window.confirm(
      'Mulai proyek Clipper baru dari nol?\n\n'
      + 'State campaign di app dibersihkan: nama campaign, daftar footage, transkrip, potongan Hook/Isi/CTA, keputusan Setuju/Buang, dan antrean render.\n\n'
      + 'File footage, potongan mentah, dan hasil render di folder kamu TIDAK dihapus.',
    )
    if (!confirmed) return
    const fresh = freshCampaignProject()
    reviewVideoRef.current?.pause()
    comboVideoRef.current?.pause()
    pendingReviewPlayRef.current = false
    cancelRef.current = false
    setCancelRequested(false)
    setCampaignName(fresh.campaignName)
    setSourceFiles(fresh.sourceFiles)
    setReviewDir(fresh.reviewDir)
    setOutputDir(fresh.outputDir)
    setHashtags(fresh.hashtags)
    setTag(fresh.tag)
    setIncludeCta(fresh.includeCta)
    setCaptionByRole(fresh.captionByRole)
    setMaxFinals(fresh.maxFinals)
    setTargetDuration(fresh.targetDuration)
    setVariationsEnabled(fresh.variationsEnabled)
    setRenderVariations(fresh.renderVariations)
    setMusic(fresh.music)
    setPieces(fresh.pieces)
    setActiveSource(fresh.activeSource)
    setTranscripts(fresh.transcripts)
    setSegments(fresh.segments)
    setProposals(fresh.proposals)
    setEditingId(null)
    setError('')
    setStatus(fresh.status)
    setReviewIndex(fresh.reviewIndex)
    setTranscriptAiFixed(fresh.transcriptAiFixed)
    setComboIndex(0)
    setComboPart(0)
    setReviewTime(0)
    setReviewPlaying(false)
    setComboTime(0)
    setComboPlaying(false)
    pendingComboPlayRef.current = false
    pendingComboSeekRef.current = null
    setProxyByPiece({})
    setProxyState({})
    setProgress(null)
    setRenderQueue(fresh.renderQueue)
    try { localStorage.removeItem(storageKey) } catch { /* effect simpan menulis state kosong */ }
    notify('info', 'Proyek Clipper baru: state dibersihkan dari nol. File hasil di folder kamu tidak dihapus.')
  }

  async function handlePickFolder() {
    const folder = await pickFolder({ title: 'Pilih folder footage campaign' })
    if (!folder) return
    await guard('list', async () => {
      const result = await campaignListVideos(folder)
      addFiles(result.files)
      if (!result.files.length) setError('Folder itu tidak berisi video MP4/MOV/MKV/WEBM.')
    })
  }

  async function handlePickFiles() {
    addFiles(await pickFiles(
      [{ name: 'Video', extensions: ['mp4', 'mov', 'mkv', 'webm', 'avi', 'm4v'] }],
      { title: 'Pilih file footage campaign' },
    ))
  }

  /** Hook wajib: dipakai utuh satu file, tidak dipotong AI. */
  async function mandatoryHookPiece(path: string): Promise<CampaignPiece> {
    const { durationSeconds, height } = await campaignProbeMedia(path)
    return {
      id: `${fileName(path)}-hook-wajib`,
      sourcePath: path,
      sourceName: fileName(path),
      role: 'hook',
      start: 0,
      end: durationSeconds,
      text: '',
      reason: 'Hook wajib campaign, dipakai utuh tanpa dipotong AI',
      score: 100,
      status: 'pending',
      sourceHeight: height,
      captions: [],
    }
  }

  async function transcribeSource(path: string) {
    setActiveSource(path)
    const model = getWhisperModel()
    setStatus((s) => ({ ...s, [path]: `Whisper ${model} mentranskrip…` }))
    const result = await clipperTranscribe(path, 'id', {
      model,
      // Prompt istilah campaign/produk/nama file biar nama seperti
      // Patris/Rosalind/moccasin tidak salah dengar.
      initialPrompt: buildCampaignInitialPrompt({
        campaignName, hashtags, tag, sourcePath: path,
      }),
    })
    setTranscriptAiFixed((prev) => {
      if (!prev[path]) return prev
      const next = { ...prev }
      delete next[path]
      return next
    })
    setSegments(result.segments)
    setProposals({})
    setStatus((s) => ({
      ...s,
      [path]: result.segments.length
        ? `Transkrip Whisper ${result.model} ${result.segments.length} segmen — koreksi dulu, baru tandai`
        : 'Tidak ada omongan terdeteksi',
    }))
    return result.segments
  }

  const handleTranscribe = (path: string) => guard('transcribe', async () => { await transcribeSource(path) })

  const handleAiFix = () => guard('ai-fix', async () => {
    if (!hasGeminiApiKey()) throw new Error('API key AI belum diisi. Tambahkan Gemini/Groq di Pengaturan dulu.')
    const corrections = await correctTranscriptWithGemini(segments.map((s) => ({ id: s.id, text: s.text })))
    const next: Record<string, string> = {}
    for (const c of corrections) {
      const seg = segments.find((s) => s.id === c.segmentId)
      if (seg && seg.text.trim() !== c.correctedText.trim()) next[c.segmentId] = c.correctedText
    }
    setProposals(next)
    if (!Object.keys(next).length) setError('AI tidak menemukan koreksi kata. Transkrip sudah rapi.')
  })

  /**
   * Benerin SEMUA transkrip tersimpan pakai AI (Gemini, cadangan Groq):
   * hasil disimpan per file begitu selesai (aman ditutup di tengah),
   * waktu segmen/kata tidak digeser, lalu potongan file itu ditandai
   * ulang Hook/Isi/CTA dengan keputusan review lama tetap dipertahankan.
   */
  const handleFixAllTranscripts = () => guard('ai-fix-all', async () => {
    if (!hasGeminiApiKey()) throw new Error('API key AI belum diisi. Tambahkan Gemini/Groq di Pengaturan dulu.')
    const transcriptMap: Record<string, TranscriptSegment[]> = { ...transcripts }
    if (activeSource && segments.length) transcriptMap[activeSource] = segments
    const entries = sourceFiles
      .filter((path) => transcriptMap[path]?.length && !transcriptAiFixed[path])
      .map((path) => ({ path, segs: transcriptMap[path] }))
    if (!storedTranscriptPaths.length) {
      throw new Error('Belum ada transkrip tersimpan. Proses semua / transkrip file dulu, baru benerin pakai AI.')
    }
    if (!entries.length) {
      notify('info', 'Semua transkrip tersimpan sudah dibenerin AI. Tidak ada yang perlu diulang.')
      return
    }
    const total = entries.length
    let ok = 0
    let failed = 0
    let changedFiles = 0
    let cancelled = false
    let workingPieces = pieces
    setProgress({ label: 'Membenerin transkrip semua pakai AI', total, done: 0, ok: 0, failed: 0, current: fileName(entries[0].path), state: 'running' })
    for (let i = 0; i < entries.length; i++) {
      if (isCancelled()) {
        cancelled = true
        for (const rest of entries.slice(i)) {
          setStatus((prev) => ({ ...prev, [rest.path]: 'Dibatalkan sebelum dibenerin AI — klik Benerin transkrip semua buat lanjut' }))
        }
        break
      }
      const { path, segs } = entries[i]
      setProgress({ label: 'Membenerin transkrip semua pakai AI', total, done: i, ok, failed, current: fileName(path), state: 'running' })
      setStatus((prev) => ({ ...prev, [path]: 'AI membenerin transkrip…' }))
      try {
        const corrections = await correctTranscriptWithGemini(
          segs.map((seg) => ({ id: seg.id, text: seg.text })),
          undefined,
          { context: [campaignName, hashtags, tag, fileName(path)].filter(Boolean).join(' · ') },
        )
        const corrected = applyTranscriptCorrectionsPreservingTimes(segs, corrections)
        const changed = corrected.filter((seg, j) => seg.text !== segs[j].text).length
        if (changed) changedFiles += 1
        // Simpan hasil file ini sekarang juga, jangan tunggu semua selesai.
        setTranscripts((prev) => ({ ...prev, [path]: corrected }))
        if (path === activeSource) {
          setSegments(corrected)
          setProposals({})
        }
        let note = changed ? `${changed} segmen dibenerin AI` : 'transkrip sudah rapi, tidak ada koreksi AI'
        const hasPieces = workingPieces.some((piece) => piece.sourcePath === path)
        if (changed && hasPieces && !isMandatoryHook(path)) {
          try {
            setStatus((prev) => ({ ...prev, [path]: 'Transkrip dibenerin AI, AI menandai ulang Hook/Isi/CTA…' }))
            const marks = await classifyCampaignTranscript(corrected, campaignName)
            const fresh = preservePieceDecisions(
              workingPieces.filter((piece) => piece.sourcePath === path),
              piecesFromMarks(path, corrected, marks),
            )
            workingPieces = [...workingPieces.filter((piece) => piece.sourcePath !== path), ...fresh]
            note += `, ditandai ulang jadi ${fresh.length} potongan`
          } catch (retagCause) {
            workingPieces = refreshPieceTextFromSegments(workingPieces, path, corrected)
            note += `, tandai ulang gagal (${retagCause instanceof Error ? retagCause.message : String(retagCause)}), teks potongan diperbarui`
          }
          setPieces(workingPieces)
        } else if (changed && hasPieces) {
          workingPieces = refreshPieceTextFromSegments(workingPieces, path, corrected)
          setPieces(workingPieces)
        }
        setTranscriptAiFixed((prev) => ({
          ...prev,
          [path]: { corrections: changed, fixedAt: new Date().toISOString() },
        }))
        setStatus((prev) => ({ ...prev, [path]: `Transkrip dibenerin AI: ${note}` }))
        ok += 1
        notify('ok', `Transkrip beres ${i + 1}/${total}: ${fileName(path)} — ${note}`)
      } catch (cause) {
        failed += 1
        const message = cause instanceof Error ? cause.message : String(cause)
        setStatus((prev) => ({ ...prev, [path]: `Gagal benerin transkrip AI: ${message}` }))
        notify('fail', `Gagal benerin transkrip ${i + 1}/${total}: ${fileName(path)} — ${message}`)
      }
      setProgress({ label: 'Membenerin transkrip semua pakai AI', total, done: i + 1, ok, failed, current: fileName(path), state: 'running' })
    }
    if (changedFiles) setReviewIndex(0)
    if (cancelled) {
      setProgress(cancelledProgress('Membenerin transkrip semua pakai AI', total, ok + failed, ok, failed))
      notify('info', cancelSummary('Benerin transkrip pakai AI', total, ok + failed, ok, failed))
      return
    }
    setProgress({ label: 'Membenerin transkrip semua pakai AI', total, done: total, ok, failed, current: '', state: failed && !ok ? 'failed' : 'done' })
    notify(failed ? 'fail' : 'ok', failed
      ? `Benerin transkrip selesai: ${ok} berhasil, ${failed} gagal dari ${total} file. Yang gagal bisa diklik lagi, yang beres tidak diulang.`
      : `Benerin transkrip selesai: ${ok} file beres, ${changedFiles} file ada koreksi kata. Lanjut review Tahap 1.`)
  })


  /** Ekspor semua transkrip tersimpan buat dikoreksi di luar app. */
  async function handleExportTranscripts(kind: 'json' | 'txt') {
    const transcriptMap: Record<string, TranscriptSegment[]> = { ...transcripts }
    if (activeSource && segments.length) transcriptMap[activeSource] = segments
    const data = buildCampaignTranscriptExport({
      campaignName, hashtags, tag, sourceFiles, transcripts: transcriptMap,
    })
    if (!data.files.length) {
      setError('Belum ada transkrip tersimpan buat diekspor. Proses semua / transkrip file dulu.')
      notify('fail', 'Ekspor transkrip gagal: belum ada transkrip tersimpan. Proses semua dulu.')
      return
    }
    const slug = (campaignName || 'campaign').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'campaign'
    const content = kind === 'json' ? JSON.stringify(data, null, 2) : campaignTranscriptsToText(data)
    try {
      // Dialog Simpan native + backend menulis file. Download Blob
      // browser tidak jalan di WebView Tauri (klik tanpa respon).
      const savedPath = await saveTextFile(content, `transkrip-${slug}.${kind}`, [
        kind === 'json'
          ? { name: 'Transkrip JSON', extensions: ['json'] }
          : { name: 'Transkrip TXT', extensions: ['txt'] },
      ])
      if (!savedPath) {
        notify('info', 'Ekspor transkrip dibatalkan, file belum disimpan.')
        return
      }
      setError('')
      notify('ok', `Transkrip ${data.files.length} file tersimpan (${kind.toUpperCase()}): ${savedPath}. Koreksi teksnya saja, lalu Impor koreksi transkrip.`)
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause)
      setError(`Ekspor transkrip gagal: ${message}`)
      notify('fail', `Ekspor transkrip gagal: ${message}`)
    }
  }

  /**
   * Impor koreksi transkrip dari file JSON/TXT hasil ekspor: hanya teks
   * yang diambil, waktu segmen/kata asli tidak digeser. Sesudah masuk,
   * potongan file yang berubah ditandai ulang Hook/Isi/CTA (AI bila ada
   * key, cadangan lokal bila kuota habis) dan semuanya tersimpan otomatis.
   */
  const handleImportTranscripts = (file: File) => guard('import-transcripts', async () => {
    const imported = parseCampaignTranscriptImport(await file.text())
    const transcriptMap: Record<string, TranscriptSegment[]> = { ...transcripts }
    if (activeSource && segments.length) transcriptMap[activeSource] = segments
    const result = applyImportedTranscripts(transcriptMap, imported, sourceFiles)
    if (!result.matched.length) {
      throw new Error(`Tidak ada file impor yang cocok dengan footage campaign ini: ${result.unmatched.join(', ')}. Cek sourcePath/nama file-nya jangan diubah.`)
    }
    setTranscripts(result.transcripts)
    const active = result.matched.find((row) => row.path === activeSource)
    if (active) {
      setSegments(active.segments)
      setProposals({})
    }
    setTranscriptAiFixed((prev) => {
      const next = { ...prev }
      for (const row of result.matched) {
        next[row.path] = { corrections: row.changedSegments, fixedAt: new Date().toISOString() }
      }
      return next
    })
    const changed = result.matched.filter((row) => row.changedSegments > 0)
    let workingPieces = pieces
    let retagged = 0
    let localFallback = 0
    let cancelled = false
    const total = changed.length
    if (total) {
      setProgress({ label: 'Menandai ulang transkrip impor', total, done: 0, ok: 0, failed: 0, current: fileName(changed[0].path), state: 'running' })
    }
    for (let i = 0; i < changed.length; i++) {
      if (isCancelled()) { cancelled = true; break }
      const row = changed[i]
      setProgress({ label: 'Menandai ulang transkrip impor', total, done: i, ok: retagged, failed: 0, current: fileName(row.path), state: 'running' })
      setStatus((prev) => ({ ...prev, [row.path]: `Transkrip koreksi diimpor (${row.changedSegments} segmen berubah), menandai ulang Hook/Isi/CTA…` }))
      if (isMandatoryHook(row.path) || !workingPieces.some((piece) => piece.sourcePath === row.path)) {
        workingPieces = refreshPieceTextFromSegments(workingPieces, row.path, row.segments)
      } else {
        let marks
        try {
          if (!hasGeminiApiKey()) throw new Error('API key AI belum diisi')
          marks = await classifyCampaignTranscript(row.segments, campaignName)
        } catch {
          marks = localMarks(row.segments)
          localFallback += 1
        }
        const fresh = preservePieceDecisions(
          workingPieces.filter((piece) => piece.sourcePath === row.path),
          piecesFromMarks(row.path, row.segments, marks),
        )
        workingPieces = [...workingPieces.filter((piece) => piece.sourcePath !== row.path), ...fresh]
      }
      setPieces(workingPieces)
      retagged += 1
      setStatus((prev) => ({ ...prev, [row.path]: `Transkrip koreksi diimpor: ${row.changedSegments} segmen berubah, waktu tidak digeser, potongan ditandai ulang. Review lama dipertahankan.` }))
      setProgress({ label: 'Menandai ulang transkrip impor', total, done: i + 1, ok: retagged, failed: 0, current: fileName(row.path), state: 'running' })
    }
    if (total) {
      setReviewIndex(0)
      setProgress(cancelled
        ? cancelledProgress('Menandai ulang transkrip impor', total, retagged, retagged, 0)
        : { label: 'Menandai ulang transkrip impor', total, done: total, ok: retagged, failed: 0, current: '', state: 'done' })
    }
    const changedSegments = changed.reduce((sum, row) => sum + row.changedSegments, 0)
    notify(cancelled || result.unmatched.length ? 'info' : 'ok',
      (cancelled ? `${cancelSummary('Menandai ulang transkrip impor', total, retagged, retagged, 0)} Transkrip koreksinya sendiri sudah tersimpan. ` : '')
      + `Impor transkrip beres: ${result.matched.length} file cocok, ${changed.length} file berubah (${changedSegments} segmen), waktu tidak digeser, tersimpan otomatis.`
      + (localFallback ? ` ${localFallback} file ditandai lokal (estimasi) karena AI tidak tersedia/kuota habis.` : '')
      + (result.unmatched.length ? ` Tidak cocok dan dilewati: ${result.unmatched.join(', ')}.` : ''))
  })

  /**
   * Transkrip ulang SEMUA file dengan model Whisper pilihan Pengaturan
   * + prompt istilah campaign. Hasil tiap file langsung disimpan,
   * potongan ditandai ulang, keputusan Setuju/Buang lama dipertahankan
   * (potongan yang rentangnya sama tetap memakai file mentahnya).
   * Hook wajib tidak ditranskrip. Yang gagal mempertahankan hasil lama.
   */
  const handleRetranscribeAll = () => guard('retranscribe-all', async () => {
    const model = getWhisperModel()
    const entries = sourceFiles.filter((path) => !isMandatoryHook(path))
    if (!entries.length) throw new Error('Belum ada footage. Pilih folder footage dulu.')
    const total = entries.length
    let ok = 0
    let failed = 0
    let cancelled = false
    let workingPieces = pieces
    setProgress({ label: `Transkrip ulang semua pakai Whisper ${model}`, total, done: 0, ok: 0, failed: 0, current: fileName(entries[0]), state: 'running' })
    for (let i = 0; i < entries.length; i++) {
      if (isCancelled()) {
        cancelled = true
        for (const rest of entries.slice(i)) {
          setStatus((prev) => ({ ...prev, [rest]: 'Dibatalkan sebelum transkrip ulang — hasil lama tetap ada, klik Transkrip ulang semua buat lanjut' }))
        }
        break
      }
      const path = entries[i]
      setProgress({ label: `Transkrip ulang semua pakai Whisper ${model}`, total, done: i, ok, failed, current: fileName(path), state: 'running' })
      try {
        const segs = await transcribeSource(path)
        setTranscripts((prev) => ({ ...prev, [path]: segs }))
        // Transkrip baru belum dibenerin AI: tombol benerin semua hidup lagi.
        setTranscriptAiFixed((prev) => {
          if (!prev[path]) return prev
          const next = { ...prev }
          delete next[path]
          return next
        })
        let note = `${segs.length} segmen`
        if (segs.length) {
          try {
            const marks = hasGeminiApiKey()
              ? await classifyCampaignTranscript(segs, campaignName)
              : localMarks(segs)
            const fresh = preservePieceDecisions(
              workingPieces.filter((piece) => piece.sourcePath === path),
              piecesFromMarks(path, segs, marks),
            )
            workingPieces = [...workingPieces.filter((piece) => piece.sourcePath !== path), ...fresh]
            note += `, ditandai ulang jadi ${fresh.length} potongan`
          } catch (markCause) {
            workingPieces = refreshPieceTextFromSegments(workingPieces, path, segs)
            note += `, tandai ulang gagal (${markCause instanceof Error ? markCause.message : String(markCause)}), teks potongan diperbarui`
          }
          setPieces(workingPieces)
        }
        setStatus((prev) => ({ ...prev, [path]: `Transkrip ulang Whisper ${model}: ${note}. Review lama dipertahankan.` }))
        ok += 1
        notify('ok', `Transkrip ulang beres ${i + 1}/${total}: ${fileName(path)} — ${note}`)
      } catch (cause) {
        failed += 1
        const message = cause instanceof Error ? cause.message : String(cause)
        setStatus((prev) => ({ ...prev, [path]: `Gagal transkrip ulang, hasil lama dipertahankan: ${message}` }))
        notify('fail', `Gagal transkrip ulang ${i + 1}/${total}: ${fileName(path)} — ${message}`)
      }
      setProgress({ label: `Transkrip ulang semua pakai Whisper ${model}`, total, done: i + 1, ok, failed, current: fileName(path), state: 'running' })
    }
    setReviewIndex(0)
    if (cancelled) {
      setProgress(cancelledProgress(`Transkrip ulang semua pakai Whisper ${model}`, total, ok + failed, ok, failed))
      notify('info', cancelSummary('Transkrip ulang', total, ok + failed, ok, failed))
      return
    }
    setProgress({ label: `Transkrip ulang semua pakai Whisper ${model}`, total, done: total, ok, failed, current: '', state: failed && !ok ? 'failed' : 'done' })
    notify(failed ? 'fail' : 'ok', failed
      ? `Transkrip ulang selesai: ${ok} berhasil, ${failed} gagal dari ${total} file. Yang gagal hasil lamanya tetap ada, review tidak hilang.`
      : `Transkrip ulang selesai: ${ok} file pakai Whisper ${model}. Lanjut Benerin transkrip semua pakai AI, lalu review Tahap 1.`)
  })

  function acceptProposals(ids?: string[]) {
    const target = ids ?? Object.keys(proposals)
    setSegments((prev) => prev.map((s) => (target.includes(s.id) && proposals[s.id] ? withCorrectedText(s, proposals[s.id]) : s)))
    setProposals((prev) => {
      const next = { ...prev }
      target.forEach((id) => delete next[id])
      return next
    })
  }

  async function markPieces(path: string, segs: TranscriptSegment[], useAi: boolean) {
    let marks
    if (useAi) {
      if (!hasGeminiApiKey()) throw new Error('API key AI belum diisi. Tambahkan Gemini/Groq di Pengaturan dulu.')
      marks = await classifyCampaignTranscript(segs, campaignName)
    } else {
      marks = localMarks(segs)
    }
    const probe = await campaignProbeMedia(path).catch(() => null)
    const fresh = piecesFromMarks(path, segs, marks, { sourceHeight: probe?.height })
    setPieces((prev) => [...prev.filter((p) => p.sourcePath !== path), ...fresh])
    setStatus((s) => ({ ...s, [path]: `${fresh.length} potongan ditandai ${useAi ? 'AI' : 'lokal (estimasi)'}` }))
    return fresh
  }

  const handleMark = (useAi: boolean) => guard('mark', async () => {
    if (!activeSource) throw new Error('Pilih dan transkrip satu file dulu.')
    if (!segments.length) throw new Error('Transkrip kosong. Video tanpa omongan pakai tombol potongan utuh.')
    await markPieces(activeSource, segments, useAi)
  })

  /** Video tanpa omongan / hook wajib: satu potongan utuh. */
  async function wholePiece(path: string, role: CampaignRole) {
    const piece = role === 'hook' && isMandatoryHook(path)
      ? await mandatoryHookPiece(path)
      : { ...(await mandatoryHookPiece(path)), id: `${fileName(path)}-${role}-utuh`, role, score: 60, reason: 'Potongan utuh tanpa omongan' }
    setPieces((prev) => [...prev.filter((p) => p.id !== piece.id), piece])
    setStatus((s) => ({ ...s, [path]: `Potongan utuh ${roleLabel[role]} siap` }))
    return piece
  }
  const handleWholePiece = (path: string, role: CampaignRole) => guard('whole', async () => { await wholePiece(path, role) })

  /** Semua file: hook wajib utuh, sisanya Whisper -> AI tandai. */
  const handleProcessAll = () => guard('all', async () => {
    const total = sourceFiles.length
    const plan = resumePlan(sourceFiles, pieces, transcripts)
    const alreadyDone = new Set(plan.done)
    let ok = plan.done.length
    let failed = 0
    let cancelled = false
    let cancelledAt = 0
    if (plan.done.length) {
      notify('info', `Resume: ${plan.done.length} file sudah punya potongan, dilewati. ${plan.reuseTranscript.length} transkrip tersimpan dipakai lagi tanpa Whisper ulang.`)
    }
    setProgress({ label: 'Memproses semua footage', total, done: 0, ok: 0, failed: 0, current: '', state: 'running' })
    for (let i = 0; i < sourceFiles.length; i++) {
      if (isCancelled()) {
        cancelled = true
        cancelledAt = i
        for (const rest of sourceFiles.slice(i)) {
          if (!alreadyDone.has(rest)) {
            setStatus((s) => ({ ...s, [rest]: 'Dibatalkan sebelum diproses — klik Proses semua buat lanjut' }))
          }
        }
        break
      }
      const path = sourceFiles[i]
      setProgress({ label: 'Memproses semua footage', total, done: i, ok, failed, current: fileName(path), state: 'running' })
      try {
        if (alreadyDone.has(path)) {
          // Sudah diproses di sesi sebelumnya: jangan transkrip ulang.
        } else if (isMandatoryHook(path)) {
          const piece = await mandatoryHookPiece(path)
          setPieces((prev) => [...prev.filter((p) => p.id !== piece.id), piece])
          setStatus((s) => ({ ...s, [path]: 'Hook wajib utuh, tidak dipotong AI' }))
        } else {
          const savedSegs = transcripts[path]
          const segs = savedSegs?.length
            ? (setActiveSource(path), setSegments(savedSegs), savedSegs)
            : await transcribeSource(path)
          if (segs.length) await markPieces(path, segs, hasGeminiApiKey())
          else await wholePiece(path, 'isi')
        }
        if (!alreadyDone.has(path)) ok += 1
        notify('ok', `Selesai ${i + 1}/${total}: ${fileName(path)}`)
      } catch (cause) {
        failed += 1
        const message = cause instanceof Error ? cause.message : String(cause)
        setStatus((s) => ({ ...s, [path]: `Gagal: ${message}` }))
        notify('fail', `Gagal ${i + 1}/${total}: ${fileName(path)} — ${message}`)
      }
      setProgress({ label: 'Memproses semua footage', total, done: i + 1, ok, failed, current: fileName(path), state: 'running' })
    }
    if (cancelled) {
      setProgress(cancelledProgress('Memproses semua footage', total, cancelledAt, ok, failed))
      notify('info', cancelSummary('Proses semua', total, cancelledAt, ok, failed))
      return
    }
    setProgress({ label: 'Memproses semua footage', total, done: total, ok, failed, current: '', state: failed && !ok ? 'failed' : 'done' })
    notify(failed ? 'fail' : 'ok', failed
      ? `Proses semua selesai: ${ok} berhasil, ${failed} gagal dari ${total} file.`
      : `Proses semua selesai: ${ok} dari ${total} file berhasil. Lanjut review Tahap 1.`)
  })

  const handleCutRaw = () => guard('cut', async () => {
    if (!reviewDir.trim()) throw new Error('Pilih folder review dulu.')
    if (!pieces.length) throw new Error('Belum ada potongan ditandai.')
    const toCut = pieces.filter((piece) => piece.status === 'approved')
    if (!toCut.length) throw new Error('Belum ada potongan disetujui. Klik Setujui semua atau Setujui skor ≥80 dulu.')
    // Potong satu-satu: progress per potongan, bisa dibatalkan di tengah,
    // dan cutPath yang sudah beres langsung tersimpan.
    let cutOk = 0
    let cancelled = false
    const failed: { id: string; error?: string }[] = []
    setProgress({ label: 'Memotong mentah ke folder review', total: toCut.length, done: 0, ok: 0, failed: 0, current: toCut[0]?.sourceName ?? '', state: 'running' })
    for (let i = 0; i < toCut.length; i++) {
      if (isCancelled()) { cancelled = true; break }
      const piece = toCut[i]
      setProgress({ label: 'Memotong mentah ke folder review', total: toCut.length, done: i, ok: cutOk, failed: failed.length, current: piece.sourceName, state: 'running' })
      try {
        const result = await campaignCutPieces(reviewDir.trim(), [piece])
        const row = result.results[0]
        if (row?.ok) {
          cutOk += 1
          setPieces((prev) => prev.map((p) => (p.id === piece.id ? { ...p, cutPath: row.cutPath } : p)))
        } else {
          failed.push({ id: piece.id, error: row?.error })
        }
      } catch (cause) {
        failed.push({ id: piece.id, error: cause instanceof Error ? cause.message : String(cause) })
      }
      setProgress({ label: 'Memotong mentah ke folder review', total: toCut.length, done: i + 1, ok: cutOk, failed: failed.length, current: piece.sourceName, state: 'running' })
    }
    if (cancelled) {
      setProgress(cancelledProgress('Memotong mentah ke folder review', toCut.length, cutOk + failed.length, cutOk, failed.length))
      notify('info', cancelSummary('Potong mentah', toCut.length, cutOk + failed.length, cutOk, failed.length))
    } else {
      setProgress({ label: 'Memotong mentah ke folder review', total: toCut.length, done: toCut.length, ok: cutOk, failed: failed.length, current: '', state: failed.length && !cutOk ? 'failed' : 'done' })
      notify(failed.length ? 'fail' : 'ok', failed.length
        ? `Potong mentah selesai: ${cutOk} berhasil, ${failed.length} gagal.`
        : `Potong mentah selesai: ${cutOk} potongan masuk folder review.`)
    }
    if (failed.length) setError(`${failed.length} potongan gagal dipotong: ${failed[0].error ?? ''}`)
    setReviewIndex(0)
  })

  function reviewDecision(statusValue: 'approved' | 'rejected') {
    if (!currentPiece) return
    setPieces((prev) => prev.map((p) => (p.id === currentPiece.id ? { ...p, status: statusValue } : p)))
    if (reviewIndex < reviewPieces.length - 1) selectReview(reviewIndex + 1)
    else { reviewVideoRef.current?.pause(); setReviewTime(0) }
  }

  // Setujui massal biar tidak satu-satu: hanya yang masih menunggu review,
  // yang sudah Dibuang tidak dihidupkan lagi. Keputusan masuk state pieces
  // yang tersimpan otomatis; label MIRIP/DUPLIKAT tetap tampil.
  function approveBulk(minScore: number) {
    const count = pieces.filter((p) => p.status === 'pending' && p.score >= minScore).length
    if (!count) return
    setPieces((prev) => approvePieces(prev, minScore))
    notify('info', minScore > 0
      ? `${count} potongan skor ≥${minScore} disetujui. Keputusan tersimpan otomatis, duplikat tetap ditandai.`
      : `${count} potongan disetujui semua. Keputusan tersimpan otomatis, duplikat tetap ditandai.`)
  }

  // Review keyboard: Spasi play/jeda, panah ganti, Enter setuju, Delete buang.
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable) return
      if (!currentPiece) return
      if (event.key === ' ') {
        event.preventDefault()
        toggleReviewPlay()
      } else if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
        event.preventDefault()
        selectReview(Math.min(reviewIndex + 1, reviewPieces.length - 1))
      } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
        event.preventDefault()
        selectReview(Math.max(reviewIndex - 1, 0))
      } else if (event.key === 'Enter') {
        event.preventDefault()
        reviewDecision('approved')
      } else if (event.key === 'Delete' || event.key === 'Backspace') {
        event.preventDefault()
        reviewDecision('rejected')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const handleRenderAll = () => guard('render', async () => {
    if (!outputDir.trim()) throw new Error('Pilih folder hasil dulu.')
    if (!combinations.length) throw new Error('Belum ada kombinasi. Setujui minimal 1 Hook dan 1 Isi/Ending yang sudah dipotong.')
    const queue = combinations.map((combo, i) => ({
      id: combo.id,
      label: `${campaignName || 'campaign'}-${String(i + 1).padStart(2, '0')}`,
      state: 'Menunggu',
      description: buildDescription({ campaignName, combo, hashtags, tag, title: coverTitles.get(combo.id) }),
      variation: `${variationSummary(variationFor(combo, i))} · ${campaignMusicSummary(music)}`,
    }))
    setRenderQueue(queue)
    let renderOk = 0
    let renderFailed = 0
    let cancelled = false
    setProgress({ label: 'Merender klip final', total: combinations.length, done: 0, ok: 0, failed: 0, current: queue[0]?.label ?? '', state: 'running' })
    for (let i = 0; i < combinations.length; i++) {
      if (isCancelled()) {
        cancelled = true
        setRenderQueue((q) => q.map((row, j) => (j >= i && row.state === 'Menunggu'
          ? { ...row, state: 'Dibatalkan — render ulang buat lanjut' }
          : row)))
        break
      }
      const combo = combinations[i]
      setProgress({ label: 'Merender klip final', total: combinations.length, done: i, ok: renderOk, failed: renderFailed, current: queue[i].label, state: 'running' })
      setRenderQueue((q) => q.map((row, j) => (j === i ? { ...row, state: 'Merender…' } : row)))
      try {
        const result = await campaignRenderOne({
          outputDir: outputDir.trim(),
          fileName: queue[i].label,
          piecePaths: combo.plan.map((row) => row.piece.cutPath as string),
          pieceDurations: combo.plan.map((row) => row.duration),
          captions: combinationCaptions(combo, captionByRole),
          description: queue[i].description,
          variation: variationFor(combo, i),
          showHookText: captionByRole.hook,
          hookTextSeconds: hookTextSeconds(combo),
          musicPath: music.path.trim(),
          musicVolumePercent: music.volumePercent,
          musicFadeSeconds: music.fadeSeconds,
        })
        renderOk += 1
        setRenderQueue((q) => q.map((row, j) => (j === i ? { ...row, state: 'Selesai', outputPath: result.outputPath, coverPath: result.coverPath || undefined } : row)))
        notify('ok', `Render selesai ${i + 1}/${combinations.length}: ${queue[i].label}`)
      } catch (cause) {
        renderFailed += 1
        const message = cause instanceof Error ? cause.message : String(cause)
        setRenderQueue((q) => q.map((row, j) => (j === i
          ? { ...row, state: `Gagal: ${message}` }
          : row)))
        notify('fail', `Render gagal ${i + 1}/${combinations.length}: ${queue[i].label} — ${message}`)
      }
      setProgress({ label: 'Merender klip final', total: combinations.length, done: i + 1, ok: renderOk, failed: renderFailed, current: queue[i].label, state: 'running' })
    }
    if (cancelled) {
      setProgress(cancelledProgress('Merender klip final', combinations.length, renderOk + renderFailed, renderOk, renderFailed))
      notify('info', cancelSummary('Render antrean', combinations.length, renderOk + renderFailed, renderOk, renderFailed))
      return
    }
    setProgress({ label: 'Merender klip final', total: combinations.length, done: combinations.length, ok: renderOk, failed: renderFailed, current: '', state: renderFailed && !renderOk ? 'failed' : 'done' })
    notify(renderFailed ? 'fail' : 'ok', renderFailed
      ? `Render antrean selesai: ${renderOk} berhasil, ${renderFailed} gagal dari ${combinations.length} klip.`
      : `Render antrean selesai: ${renderOk} dari ${combinations.length} klip berhasil.`)
  })

  const previewSrc = (path?: string) => (path && isTauri() ? convertFileSrc(path) : '')

  // Saklar caption kita per kolom Hook/Isi/CTA: di Tahap 1 nempel di
  // kepala kolom perannya masing-masing, di Tahap 2 tampil bertiga.
  // Satu state yang sama, selalu sinkron. Preview potongan, preview
  // gabungan, teks hook cover, dan render final mengikuti per peran.
  const captionSwitch = (role: CampaignRole) => (
    <span className="campaign-caption-switch-wrap"
      title={`Caption kita kolom ${roleLabel[role]}. Matikan bila video sumber peran ini sudah ada teks bawaan biar tidak dobel. Preview dan render final mengikuti.`}>
      <button type="button" role="switch" aria-checked={captionByRole[role]}
        aria-label={`Caption ${roleLabel[role]}`}
        className={`campaign-caption-switch${captionByRole[role] ? ' on' : ''}`}
        onClick={() => setCaptionByRole((prev) => ({ ...prev, [role]: !prev[role] }))}>
        <span className="campaign-caption-switch-knob" />
      </button>
      Caption {roleLabel[role]}: {captionByRole[role] ? 'Hidup' : 'Mati'}
    </span>
  )
  const captionSwitches = (
    <span className="campaign-caption-switches">
      {(['hook', 'isi', 'cta'] as CampaignRole[]).map((role) => (
        <span key={role}>{captionSwitch(role)}</span>
      ))}
    </span>
  )
  return (
    <div className="campaign-clipper">
      {error && <p className="storage-notice" role="alert"><TriangleAlert size={15} /> {error}</p>}

      {progress && (
        <section className={`campaign-progress ${progress.state}`} aria-live="polite">
          <div className="campaign-progress-head">
            <strong>{progress.state === 'running' ? progress.label : progress.state === 'done' ? `${progress.label} — selesai` : progress.state === 'cancelled' ? `${progress.label} — dibatalkan` : `${progress.label} — gagal`}</strong>
            <span>
              {progress.total ? Math.round((progress.done / progress.total) * 100) : 100}%
              {' · '}file {Math.min(progress.done + (progress.state === 'running' ? 1 : 0), progress.total)} dari {progress.total}
              {' · '}{progress.ok} berhasil{progress.failed ? ` · ${progress.failed} gagal` : ''}
            </span>
            {progress.state === 'running' && (
              <button type="button" className="campaign-cancel" onClick={requestCancel}
                disabled={cancelRequested}
                title="Berhenti sesudah file yang sedang jalan selesai. Hasil yang sudah beres tetap tersimpan, sisanya bisa dilanjut tanpa mengulang.">
                <X size={14} /> {cancelRequested ? 'Membatalkan…' : 'Batalkan'}
              </button>
            )}
          </div>
          <div className="campaign-progress-bar" role="progressbar"
            aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.done}
            aria-label={progress.label}>
            <span style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 100}%` }} />
          </div>
          <span className="campaign-meta">
            {progress.state === 'running' && cancelRequested
              ? `Membatalkan… ${progress.current || 'file ini'} diselesaikan dulu, sisanya berhenti. Yang sudah beres tetap tersimpan.`
              : progress.state === 'running' && progress.current
                ? `Sedang diproses: ${progress.current}`
                : progress.state === 'done'
                  ? 'Semua beres. Hasilnya bisa direview di bawah.'
                  : progress.state === 'cancelled'
                    ? 'Dibatalkan. Hasil yang sudah beres tersimpan — klik lagi buat lanjut dari sisanya.'
                    : 'Ada yang gagal. Lihat notif dan status per file di bawah.'}
          </span>
        </section>
      )}

      {!!notices.length && (
        <section className="campaign-notices" aria-live="polite" aria-label="Notifikasi Campaign Clipper">
          {notices.slice(0, 1).map((notice) => (
            <p key={notice.id} className={`campaign-notice ${notice.kind}`}>
              <Bell size={14} /> <span>{notice.text}</span>
              <button type="button" aria-label="Tutup notif"
                onClick={() => setNotices((prev) => prev.filter((n) => n.id !== notice.id))}>
                <X size={14} />
              </button>
            </p>
          ))}
        </section>
      )}

      <section className="clipper-panel">
        <h3>Campaign</h3>
        <div className="clipper-options">
          <label className="form-field"><span>Nama campaign</span>
            <input value={campaignName} onChange={(e) => setCampaignName(e.target.value)} placeholder="Patris heels wanita" />
          </label>
          <label className="form-field"><span>Hashtag wajib</span>
            <input value={hashtags} onChange={(e) => setHashtags(e.target.value)} placeholder="#patris #heelswanita" />
          </label>
          <label className="form-field"><span>Tag wajib</span>
            <input value={tag} onChange={(e) => setTag(e.target.value)} placeholder="@patrisofficialstore" />
          </label>
        </div>
        <div className="clipper-actions">
          <button type="button" className="button" onClick={handleNewProject} disabled={!!busy}
            title="Bersihkan state campaign di app dan mulai dari nol. File footage, potongan mentah, dan hasil render di folder kamu tidak dihapus.">
            <Plus size={15} /> Proyek baru / Bersihkan
          </button>
          <button type="button" className="button" onClick={handlePickFolder} disabled={!!busy}>
            <FolderOpen size={15} /> Pilih folder footage
          </button>
          <button type="button" className="button button-secondary" onClick={handlePickFiles} disabled={!!busy}>
            Pilih file…
          </button>
          <button type="button" className="button button-primary" onClick={handleProcessAll}
            disabled={!!busy || !sourceFiles.length}>
            <Sparkles size={15} /> {busy === 'all' ? 'Memproses semua…' : `Proses semua (${sourceFiles.length} file)`}
          </button>
          <button type="button" className="button" onClick={handleFixAllTranscripts}
            disabled={!!busy || !storedTranscriptPaths.length || !unfixedTranscriptCount}>
            <Sparkles size={15} /> {busy === 'ai-fix-all'
              ? 'AI membenerin transkrip…'
              : storedTranscriptPaths.length && !unfixedTranscriptCount
                ? 'Transkrip semua sudah dibenerin AI'
                : `Benerin transkrip semua pakai AI (${unfixedTranscriptCount} file)`}
          </button>
          <button type="button" className="button" onClick={handleRetranscribeAll}
            disabled={!!busy || !sourceFiles.length}
            title="Transkrip ulang semua footage dengan model Whisper pilihan Pengaturan + prompt istilah campaign. Keputusan Setuju/Buang dipertahankan.">
            <Sparkles size={15} /> {busy === 'retranscribe-all'
              ? `Whisper ${getWhisperModel()} mentranskrip ulang…`
              : `Transkrip ulang semua (Whisper ${getWhisperModel()})`}
          </button>
          <button type="button" className="button" onClick={() => void handleExportTranscripts('json')}
            disabled={!!busy || !storedTranscriptPaths.length}
            title="Unduh semua transkrip tersimpan sebagai JSON berisi waktu per segmen/kata, buat dikoreksi di luar app lalu diimpor lagi.">
            <Download size={15} /> Ekspor transkrip JSON ({storedTranscriptPaths.length} file)
          </button>
          <button type="button" className="button" onClick={() => void handleExportTranscripts('txt')}
            disabled={!!busy || !storedTranscriptPaths.length}
            title="Unduh semua transkrip tersimpan sebagai TXT terbaca manusia dengan penanda waktu, buat dikoreksi di luar app lalu diimpor lagi.">
            <Download size={15} /> Ekspor transkrip TXT
          </button>
          <button type="button" className="button" onClick={() => importTranscriptRef.current?.click()}
            disabled={!!busy || !sourceFiles.length}
            title="Impor file JSON/TXT hasil ekspor yang teksnya sudah dikoreksi. Waktu segmen/kata asli tidak digeser, potongan ditandai ulang, tersimpan otomatis.">
            <Upload size={15} /> {busy === 'import-transcripts' ? 'Mengimpor transkrip…' : 'Impor koreksi transkrip'}
          </button>
          <input ref={importTranscriptRef} type="file" accept=".json,.txt,application/json,text/plain" hidden
            aria-label="Pilih file koreksi transkrip JSON atau TXT"
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) void handleImportTranscripts(file)
            }} />
        </div>
        <p className="clipper-hint">
          Alur transkrip-dulu: Whisper {getWhisperModel()} mentranskrip dengan prompt istilah campaign/produk (ganti model di Pengaturan), klik Benerin transkrip semua pakai AI buat koreksi kata semua file, lalu AI tandai ulang Hook/Isi/CTA. Waktu kata tidak digeser. Bahan lama yang transkripnya ngaco: klik Transkrip ulang semua, review Setuju/Buang tidak hilang. Transkrip juga bisa diekspor JSON/TXT, dikoreksi di luar app, lalu diimpor lagi — waktu tidak digeser dan potongan ditandai ulang.
          File bernama hook/wajib dipakai utuh, tidak dipotong AI.
          State tersimpan otomatis: tutup app / git pull aman, buka lagi lanjut dari sini tanpa mengulang.
        </p>
        <div className="campaign-list">
          {sourceFiles.map((path) => (
            <div key={path} className={activeSource === path ? 'campaign-row selected' : 'campaign-row'}>
              <strong>{fileName(path)}</strong>
              <div className="campaign-meta">
                {isMandatoryHook(path) && <span className="campaign-badge hook">HOOK WAJIB UTUH</span>}
                <span>{status[path] ?? (pieces.some((piece) => piece.sourcePath === path) ? 'Sudah diproses (tersimpan)' : 'Belum diproses')}</span>
              </div>
              <div className="clipper-actions">
                <button type="button" className="button button-secondary" disabled={!!busy}
                  onClick={() => void handleTranscribe(path)}>Transkrip</button>
                <button type="button" className="button button-secondary" disabled={!!busy}
                  onClick={() => void handleWholePiece(path, isMandatoryHook(path) ? 'hook' : 'isi')}>
                  Potongan utuh
                </button>
                <button type="button" className="button button-secondary" disabled={!!busy}
                  onClick={() => setSourceFiles((prev) => prev.filter((f) => f !== path))}>Buang dari daftar</button>
              </div>
            </div>
          ))}
          {!sourceFiles.length && <p className="clipper-hint">Belum ada footage. Pilih folder hasil unduhan campaign dulu.</p>}
        </div>
      </section>

      {segments.length > 0 && (
        <section className="clipper-panel clipper-step">
          <h3>Transkrip mentah — {fileName(activeSource)}</h3>
          <p className="clipper-hint">Edit manual per baris atau Edit by AI, setujui koreksinya, baru AI menandai titik potong.</p>
          <div className="clipper-actions">
            <button type="button" className="button" onClick={handleAiFix} disabled={!!busy}>
              <Sparkles size={15} /> {busy === 'ai-fix' ? 'AI mengoreksi…' : 'Edit by AI'}
            </button>
            {Object.keys(proposals).length > 0 && (
              <button type="button" className="button button-secondary" onClick={() => acceptProposals()}>
                Terima semua koreksi ({Object.keys(proposals).length})
              </button>
            )}
            <button type="button" className="button button-primary" onClick={() => void handleMark(true)} disabled={!!busy}>
              {busy === 'mark' ? 'AI menandai…' : 'AI tandai Hook/Isi/CTA'}
            </button>
            <button type="button" className="button button-secondary" onClick={() => void handleMark(false)} disabled={!!busy}>
              Tandai lokal (estimasi)
            </button>
          </div>
          <div className="campaign-list">
            {segments.map((segment) => (
              <div key={segment.id} className="campaign-row campaign-seg">
                <span className="campaign-meta">{formatTimestamp(segment.start)}–{formatTimestamp(segment.end)}</span>
                {editingId === segment.id ? (
                  <textarea autoFocus rows={2} defaultValue={segment.text}
                    aria-label={`Edit transkrip ${formatTimestamp(segment.start)}`}
                    onBlur={(e) => {
                      setSegments((prev) => prev.map((s) => (s.id === segment.id ? withCorrectedText(s, e.target.value.trim() || s.text) : s)))
                      setEditingId(null)
                    }} />
                ) : <span>{segment.text}</span>}
                {proposals[segment.id] && (
                  <>
                    <span>
                      {diffWords(segment.text, proposals[segment.id]).map((part, i) =>
                        part.kind === 'same' ? <span key={i}>{part.text} </span>
                          : part.kind === 'removed' ? <del key={i} className="clipper-diff-removed">{part.text} </del>
                            : <ins key={i} className="clipper-diff-added">{part.text} </ins>)}
                    </span>
                    <div className="clipper-actions">
                      <button type="button" className="button button-primary" onClick={() => acceptProposals([segment.id])}>
                        <Check size={14} /> Terima
                      </button>
                      <button type="button" className="button button-secondary"
                        onClick={() => setProposals((prev) => { const n = { ...prev }; delete n[segment.id]; return n })}>
                        <X size={14} /> Tolak
                      </button>
                    </div>
                  </>
                )}
                <div className="clipper-actions">
                  <button type="button" className="button button-secondary" onClick={() => setEditingId(segment.id)}>
                    Edit manual
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="clipper-panel clipper-step">
        <h3>Tahap 1 · Potongan mentah + review manual</h3>
        <div className="path-field">
          <input value={reviewDir} onChange={(e) => setReviewDir(e.target.value)}
            placeholder="Folder review potongan mentah" aria-label="Folder review" />
          <button type="button" className="button button-secondary" disabled={!!busy}
            onClick={async () => { const f = await pickFolder({ title: 'Pilih folder review' }); if (f) setReviewDir(f) }}>
            <FolderOpen size={15} /> Pilih folder…
          </button>
        </div>
        <div className="clipper-actions">
          <button type="button" className="button button-secondary" onClick={() => approveBulk(0)}
            disabled={!!busy || !pendingCount}
            title="Setujui semua potongan yang masih menunggu review sekaligus. Yang sudah Dibuang tetap dibuang, duplikat tetap ditandai, keputusan tersimpan otomatis.">
            <Check size={15} /> Setujui semua ({pendingCount} menunggu)
          </button>
          <button type="button" className="button button-secondary" onClick={() => approveBulk(80)}
            disabled={!!busy || !pendingHighCount}
            title="Setujui hanya potongan menunggu review dengan skor AI 80 ke atas. Yang sudah Dibuang tetap dibuang, duplikat tetap ditandai, keputusan tersimpan otomatis.">
            <Check size={15} /> Setujui skor ≥80 ({pendingHighCount})
          </button>
          <button type="button" className="button button-primary" onClick={handleCutRaw}
            disabled={!!busy || !approvedCount || !reviewDir.trim()}>
            <Scissors size={15} /> {busy === 'cut' ? 'Memotong mentah…' : `Potong mentah yang disetujui (${approvedCount})`}
          </button>
          <span className="clipper-hint">{approvedCount} disetujui · {pendingCount} menunggu · {dupIds.size} duplikat ditandai · Skor AI tertinggi tampil duluan · Spasi play · panah ganti · Enter setuju · Delete buang</span>
        </div>
        <div className="campaign-grid campaign-grid-review">
          <div className="campaign-source-groups">
            {Array.from(new Map(reviewPieces.map((piece, index) => [piece.sourcePath, { piece, index }])).keys()).map((sourcePath, groupIndex) => {
              const sourcePieces = reviewPieces
                .map((piece, index) => ({ piece, index }))
                .filter(({ piece }) => piece.sourcePath === sourcePath)
              const sourceName = sourcePieces[0]?.piece.sourceName ?? sourcePath
              return (
                <section key={sourcePath} className="campaign-source-group">
                  <div className="campaign-source-head">
                    <strong>Video {groupIndex + 1} · {sourceName}</strong>
                    <span className="campaign-meta">{sourcePieces.length} potongan · urutan Hook → Isi/Ending → CTA</span>
                  </div>
                  {(['hook', 'isi', 'cta'] as CampaignRole[]).map((role) => {
                    const rolePieces = sourcePieces.filter(({ piece }) => piece.role === role)
                    return (
                      <div key={role} className={`campaign-role-block ${role}`}>
                        <div className="campaign-column-head">
                          <span className={`campaign-badge ${role}`}>{roleLabel[role]}</span>
                          <span className="campaign-meta">{rolePieces.length} potongan</span>
                          {captionSwitch(role)}
                        </div>
                        <div className="campaign-role-list">
                          {rolePieces.map(({ piece, index }) => (
                            <button key={piece.id} type="button"
                              className={`campaign-row ${index === reviewIndex ? 'selected' : ''} ${piece.status}`}
                              onClick={() => selectReview(index)}>
                              <span className="campaign-meta">
                                <span className="campaign-badge">Skor {piece.score}</span>
                                {dupIds.has(piece.id) && <span className="campaign-badge dup">MIRIP/DUPLIKAT</span>}
                                <span>{piece.status === 'approved' ? 'Disetujui' : piece.status === 'rejected' ? 'Dibuang' : 'Menunggu review'}</span>
                                <span>{formatTimestamp(piece.start)}–{formatTimestamp(piece.end)}</span>
                              </span>
                              <span>{piece.text || piece.reason}</span>
                              <span className="campaign-meta">{piece.reason}{piece.cutPath ? ' · sudah dipotong mentah' : ' · belum dipotong'}</span>
                            </button>
                          ))}
                          {!rolePieces.length && <p className="clipper-hint">Belum ada potongan {roleLabel[role]} di video ini.</p>}
                        </div>
                      </div>
                    )
                  })}
                </section>
              )
            })}
            {!reviewPieces.length && <p className="clipper-hint">Belum ada potongan. Proses footage dulu di atas.</p>}
          </div>
          <div className="campaign-preview">
            <div className="campaign-stage">
              {currentPiece && (
                <video key={`${currentPiece.id}-${reviewProxyPath ?? 'proxy'}`} ref={reviewVideoRef}
                  src={previewSrc(reviewProxyPath)}
                  playsInline preload="metadata"
                  onClick={toggleReviewPlay}
                  onError={() => {
                    if (reviewProxyPath) setProxyState((prev) => ({ ...prev, [currentPiece.id]: 'Proxy preview gagal diputar WebView. Klik Coba lagi.' }))
                  }}
                  onPlay={() => setReviewPlaying(true)}
                  onPause={() => setReviewPlaying(false)}
                  onLoadedMetadata={(e) => {
                    e.currentTarget.currentTime = reviewWindow.start
                    setReviewTime(0)
                    if (pendingReviewPlayRef.current) {
                      pendingReviewPlayRef.current = false
                      void e.currentTarget.play()
                    }
                  }}
                  onTimeUpdate={(e) => {
                    const t = e.currentTarget.currentTime
                    if (t >= reviewWindow.end - 0.03) {
                      e.currentTarget.currentTime = reviewWindow.start
                      setReviewTime(0)
                    } else {
                      setReviewTime(piecePreviewRelative(currentPiece, t, true))
                    }
                  }}
                  onEnded={(e) => {
                    e.currentTarget.currentTime = reviewWindow.start
                    setReviewTime(0)
                    if (reviewPlaying) void e.currentTarget.play()
                  }} />
              )}
              <div className="campaign-safe" />
              {currentPiece && !reviewProxyPath && (
                <div className="campaign-proxy-status" role="status">
                  <strong>{proxyState[currentPiece.id] ?? 'Membuat proxy preview…'}</strong>
                  <span>MP4/MOV sumber dibuatkan proxy ringan dulu biar bisa diputar.</span>
                  {proxyState[currentPiece.id]?.includes('gagal') && (
                    <button type="button" onClick={() => {
                      setProxyState((prev) => ({ ...prev, [currentPiece.id]: '' }))
                      setProxyNonce((n) => n + 1)
                    }}>Coba lagi</button>
                  )}
                </div>
              )}
              {currentPiece && captionByRole[currentPiece.role] && activeCaption(currentPiece, reviewTime) && (
                <div className="campaign-caption">{activeCaption(currentPiece, reviewTime)}</div>
              )}
            </div>
            {currentPiece && (
              <>
                <div className="campaign-transport">
                  <button type="button" className="campaign-play" onClick={toggleReviewPlay}
                    aria-label={reviewPlaying ? 'Jeda preview potongan' : 'Putar preview potongan'}>
                    {reviewPlaying ? <Pause size={16} /> : <Play size={16} />}
                  </button>
                  <input type="range" min={0} max={reviewWindow.duration} step={0.01}
                    value={Math.min(reviewTime, reviewWindow.duration)}
                    aria-label="Posisi di dalam potongan"
                    onChange={(e) => {
                      const rel = Number(e.target.value)
                      setReviewTime(rel)
                      const video = reviewVideoRef.current
                      if (video) video.currentTime = reviewWindow.start + rel
                    }} />
                  <span className="campaign-time">
                    {formatTimestamp(reviewTime)} / {formatTimestamp(reviewWindow.duration)}
                  </span>
                </div>
                <span className="campaign-meta">
                  {roleLabel[currentPiece.role]} · Skor {currentPiece.score} · {reviewIndex + 1}/{reviewPieces.length}
                  {' · '}potongan {formatTimestamp(currentPiece.start)}–{formatTimestamp(currentPiece.end)} dari video sumber{proxyState[currentPiece.id] ? ` · ${proxyState[currentPiece.id]}` : ''}
                </span>
                <div className="campaign-review-actions">
                  <button type="button" className="approve" onClick={() => reviewDecision('approved')}>SETUJU ⏎</button>
                  <button type="button" className="reject" onClick={() => reviewDecision('rejected')}>BUANG ⌫</button>
                </div>
              </>
            )}
          </div>
        </div>
      </section>

      <section className="clipper-panel clipper-step">
        <h3>Tahap 2 · Gabung yang disetujui + render</h3>
        <div className="clipper-options">
          <label className="form-field"><span>CTA</span>
            <select value={includeCta ? 'ya' : 'tidak'} onChange={(e) => setIncludeCta(e.target.value === 'ya')}>
              <option value="ya">Pakai CTA bila ada</option>
              <option value="tidak">Tanpa CTA</option>
            </select>
          </label>
          <label className="form-field"><span>Jumlah video final maksimal (bawaan 5)</span>
            <input type="number" min={1} max={200} value={maxFinals}
              onChange={(e) => setMaxFinals(Number(e.target.value))} />
          </label>
          <label className="form-field"><span>Target durasi klip final (detik, 0 = apa adanya)</span>
            <input type="number" min={0} max={600} step={1} value={targetDuration}
              onChange={(e) => setTargetDuration(Math.max(0, Number(e.target.value)))} />
          </label>
          <label className="form-field"><span>Caption kita per kolom (preview + render final)</span>
            {captionSwitches}
          </label>
          <label className="form-field"><span>Variasi render anti konten berulang</span>
            <span className="campaign-caption-switch-wrap"
              title="Tiap klip final crop/zoom, warna, posisi caption, dan teks hook-nya beda dikit yang masuk akal. Tersimpan per klip, preview mengikuti render.">
              <button type="button" role="switch" aria-checked={variationsEnabled}
                aria-label="Variasi render"
                className={`campaign-caption-switch${variationsEnabled ? ' on' : ''}`}
                onClick={() => setVariationsEnabled((v) => !v)}>
                <span className="campaign-caption-switch-knob" />
              </button>
              Variasi render: {variationsEnabled ? 'Hidup' : 'Mati'}
            </span>
          </label>
          <div className="form-field campaign-music-field">
            <span>Musik latar (opsional, pelan di bawah suara)</span>
            <div className="path-field">
              <input value={music.path} aria-label="File musik latar"
                onChange={(e) => setMusic((prev) => ({ ...prev, path: e.target.value }))}
                placeholder="Kosong = tanpa musik latar" />
              <button type="button" className="button button-secondary" disabled={!!busy}
                onClick={async () => {
                  const picked = await pickFile(
                    [{ name: 'Musik', extensions: ['mp3', 'wav', 'm4a', 'aac', 'ogg', 'flac'] }],
                    { title: 'Pilih file musik latar' },
                  )
                  if (picked) setMusic((prev) => ({ ...prev, path: picked }))
                }}>
                <Music size={15} /> Pilih musik…
              </button>
              {music.path.trim() && (
                <button type="button" className="button button-secondary" disabled={!!busy}
                  aria-label="Hapus musik latar" title="Hapus musik latar"
                  onClick={() => setMusic((prev) => ({ ...prev, path: '' }))}>
                  <X size={15} />
                </button>
              )}
            </div>
            <div className="campaign-music-controls">
              <label>
                <span>Volume musik <strong>{music.volumePercent}%</strong></span>
                <input type="range" min={0} max={50} step={1} value={music.volumePercent}
                  aria-label="Volume musik latar"
                  onChange={(e) => setMusic((prev) => ({ ...prev, volumePercent: Number(e.target.value) }))} />
              </label>
              <label>
                <span>Fade in/out <strong>{music.fadeSeconds} detik</strong></span>
                <input type="range" min={0} max={3} step={0.5} value={music.fadeSeconds}
                  aria-label="Fade musik latar"
                  onChange={(e) => setMusic((prev) => ({ ...prev, fadeSeconds: Number(e.target.value) }))} />
              </label>
            </div>
            <span className="campaign-meta">{campaignMusicSummary(music)}. Musik diulang bila lebih pendek dari klip, dipotong pas durasi klip, pilihan tersimpan otomatis.</span>
          </div>
        </div>
        <div className="path-field">
          <input value={outputDir} onChange={(e) => setOutputDir(e.target.value)}
            placeholder="Folder hasil klip final" aria-label="Folder hasil" />
          <button type="button" className="button button-secondary" disabled={!!busy}
            onClick={async () => { const f = await pickFolder({ title: 'Pilih folder hasil' }); if (f) setOutputDir(f) }}>
            <FolderOpen size={15} /> Pilih folder…
          </button>
        </div>
        <p className="clipper-hint">
          {approvedCount} potongan disetujui · {combinations.length} video final (maksimal {maxFinals}). Video yang sudah lengkap Hook + Isi/Ending{includeCta ? ' + CTA' : ''} jadi klip utuh dipendekin, tidak disambung video lain; yang kurang bagian baru digabung lintas video skor tinggi menyebar footage/produk. Skornya ikut menilai produk yang sama, Hook 3 detik pertama, dan suara/gambar bersih.
          {targetDuration > 0 ? ` Target ${targetDuration} detik: Hook/CTA utuh, Isi/Ending menyesuaikan.` : ''}
          {`Caption kita per kolom — Hook ${captionByRole.hook ? 'hidup' : 'mati'}, Isi/Ending ${captionByRole.isi ? 'hidup' : 'mati'}, CTA ${captionByRole.cta ? 'hidup' : 'mati'}; yang hidup terbakar di atas zona keranjang, yang mati pakai teks bawaan video sumber saja.`}
          {variationsEnabled ? ' Variasi render hidup: tiap klip final crop/zoom, warna, posisi caption, dan teks hook kotak warna ala Canva 3 detik pertamanya beda dikit (tersimpan, preview mengikuti) biar tidak kelihatan konten berulang.' : ' Variasi render mati: semua klip final tampil apa adanya.'}
          {' '}Cover otomatis: teks hook/judul tampil 2–3 detik pertama dan frame cover JPG dibuat per klip final di folder hasil. Deskripsi + hashtag/tag wajib jadi file .txt.
          {' '}{music.path.trim() ? `Render final memakai ${campaignMusicSummary(music).toLowerCase()}, suara orangnya tetap di depan.` : 'Render final tanpa musik latar sampai file musik dipilih.'}
        </p>
        <div className="campaign-grid">
          <div className="campaign-list">
            {combinations.map((combo, index) => (
              <button key={combo.id} type="button"
                className={index === comboIndex ? 'campaign-row selected' : 'campaign-row'}
                onClick={() => {
                  comboVideoRef.current?.pause()
                  pendingComboPlayRef.current = false
                  pendingComboSeekRef.current = 0
                  setComboPlaying(false)
                  setComboIndex(index); setComboPart(0); setComboTime(0)
                }}>
                <strong>Klip {index + 1} · {combo.kind === 'utuh' ? 'Utuh 1 video' : 'Kombinasi'} · perkiraan {combinationDuration(combo).toFixed(1)} detik{targetDuration > 0 ? ` (target ${targetDuration} detik)` : ''}</strong>
                <span className="campaign-meta">
                  Hook: {combo.hook.sourceName} ({combo.plan[0].duration.toFixed(1)}d) · Isi: {combo.isi.sourceName} ({combo.plan[1].duration.toFixed(1)}d)
                  {combo.cta ? ` · CTA: ${combo.cta.sourceName} (${combo.plan[2].duration.toFixed(1)}d)` : ' · tanpa CTA'}
                </span>
                <span>{buildDescription({ campaignName, combo, hashtags, tag })}</span>
                <span className="campaign-meta">{variationSummary(variationFor(combo, index))}</span>
              </button>
            ))}
            {!combinations.length && <p className="clipper-hint">Setujui minimal 1 Hook dan 1 Isi/Ending yang sudah dipotong mentah.</p>}
          </div>
          <div className="campaign-preview">
            <div className="campaign-stage">
              {comboParts[activeComboPart] && (
                <video key={`${currentCombo?.id}-${activeComboPart}-${proxyByPiece[comboParts[activeComboPart].id] ?? 'proxy'}`} ref={comboVideoRef}
                  style={currentVariation ? {
                    transform: `scale(${currentVariation.zoom}) translate(${currentVariation.cropX * 100}%, ${currentVariation.cropY * 100}%)`,
                    filter: `brightness(${1 + currentVariation.brightness}) contrast(${currentVariation.contrast}) saturate(${currentVariation.saturation}) hue-rotate(${currentVariation.hue}deg)`,
                  } : undefined}
                  src={previewSrc(proxyByPiece[comboParts[activeComboPart].id])} playsInline preload="auto"
                  onClick={toggleComboPlay}
                  onPlay={() => setComboPlaying(true)}
                  onPause={() => { if (!pendingComboPlayRef.current) setComboPlaying(false) }}
                  onLoadedMetadata={(e) => {
                    const seek = pendingComboSeekRef.current
                    if (seek !== null) {
                      e.currentTarget.currentTime = seek
                      setComboTime(seek)
                      pendingComboSeekRef.current = null
                    }
                    if (pendingComboPlayRef.current) {
                      pendingComboPlayRef.current = false
                      void e.currentTarget.play().catch(() => {
                        pendingComboPlayRef.current = true
                      })
                    }
                  }}
                  onTimeUpdate={(e) => {
                    const t = e.currentTarget.currentTime
                    if (comboRow && t >= comboRow.duration - 0.03) {
                      advanceComboPart()
                    } else {
                      setComboTime(t)
                    }
                  }}
                  onEnded={advanceComboPart} />
              )}
              <div className="campaign-safe" />
              {comboParts[activeComboPart] && !proxyByPiece[comboParts[activeComboPart].id] && (
                <div className="campaign-proxy-status" role="status">
                  <strong>{proxyState[comboParts[activeComboPart].id] ?? 'Membuat proxy preview…'}</strong>
                  <span>Proxy ringan dibuat dulu biar preview gabungan bisa diputar.</span>
                </div>
              )}
              {captionByRole.hook && currentCombo && currentVariation?.hookText && comboGlobalTime < hookTextSeconds(currentCombo) && (
                <div className="campaign-hook-text" style={{ top: `${currentVariation.hookTopPercent}%` }}>
                  {hookBoxLines(currentVariation.hookText).map((line, lineIndex) => (
                    <span key={`${lineIndex}-${line}`} style={{ background: currentVariation.hookBoxColor, color: currentVariation.hookTextColor }}>{line}</span>
                  ))}
                </div>
              )}
              {comboParts[activeComboPart] && captionByRole[comboParts[activeComboPart].role] && activeCaption(comboParts[activeComboPart], Math.min(comboTime, comboRow?.duration ?? comboTime)) && (
                <div className="campaign-caption"
                  style={currentVariation ? { bottom: `${currentVariation.captionBottomPercent}%`, color: currentVariation.captionColor } : undefined}>
                  {activeCaption(comboParts[activeComboPart], Math.min(comboTime, comboRow?.duration ?? comboTime))}
                </div>
              )}
            </div>
            {currentCombo && (
              <>
              <div className="campaign-transport">
                <button type="button" className="campaign-play" onClick={toggleComboPlay}
                  aria-label={comboPlaying ? 'Jeda preview gabungan' : 'Putar preview gabungan'}>
                  {comboPlaying ? <Pause size={16} /> : <Play size={16} />}
                </button>
                <input type="range" min={0} max={comboTotal} step={0.01}
                  value={Math.min(comboGlobalTime, comboTotal)}
                  aria-label="Posisi di dalam klip gabungan"
                  onChange={(e) => seekCombo(Number(e.target.value))} />
                <span className="campaign-time">
                  {formatTimestamp(comboGlobalTime)} / {formatTimestamp(comboTotal)}
                </span>
              </div>
              <span className="campaign-meta">
                {comboPiece ? `${roleLabel[comboPiece.role]} · bagian ${activeComboPart + 1}/${comboTimeline.length}` : ''}
                {' · '}Hook {comboTimeline[0]?.duration.toFixed(1)}d + Isi {comboTimeline[1]?.duration.toFixed(1)}d
                {comboTimeline[2] ? ` + CTA ${comboTimeline[2].duration.toFixed(1)}d` : ''}
                {` = ${comboTotal.toFixed(1)} detik`}
              </span>
              <div className="clipper-actions">
                <button type="button" className="button" onClick={startComboPreview}>
                  <Play size={15} /> Preview gabungan
                </button>
                <button type="button" className="button button-secondary" onClick={() => {
                  void navigator.clipboard?.writeText(buildDescription({ campaignName, combo: currentCombo, hashtags, tag }))
                }}><Copy size={15} /> Salin deskripsi</button>
              </div>
              </>
            )}
          </div>
        </div>
        <div className="clipper-actions">
          <button type="button" className="button button-primary" onClick={handleRenderAll}
            disabled={!!busy || !combinations.length || !outputDir.trim()}>
            <Scissors size={15} /> {busy === 'render' ? 'Antrean render jalan…' : `Render antrean (${combinations.length} klip)`}
          </button>
        </div>
        {!!renderQueue.length && (
          <div className="campaign-queue">
            {renderQueue.map((row) => (
              <div key={row.id} className="campaign-row">
                <strong>{row.label}</strong>
                <span className="campaign-meta">{row.state}{row.outputPath ? ` · ${row.outputPath}` : ''}</span>
                <span>{row.description}</span>
                {row.variation && <span className="campaign-meta">{row.variation}</span>}
                {row.coverPath && (
                  <span className="campaign-cover-row">
                    <img className="campaign-cover-thumb" src={previewSrc(row.coverPath)} alt={`Cover ${row.label}`} />
                    <span className="campaign-meta">Cover JPG: {row.coverPath}</span>
                  </span>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
