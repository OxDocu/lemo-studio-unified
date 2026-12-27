/**
 * Model proyek Kerja Satu Lembar: satu state untuk video, suara
 * bawaan, voice over (edit hening/manual + bersih/mastering +
 * penempatan), musik, transkrip, gaya caption, playhead, seleksi,
 * dan zoom. Murni tanpa DOM/Tauri supaya bisa di-unit-test.
 *
 * Aturan utama:
 * - Video dan voice over boleh dimuat urutan bebas; memuat yang satu
 *   tidak menghilangkan state yang lain.
 * - Satu playhead (detik garis waktu) untuk preview, waveform, dan
 *   baris caption aktif; selalu di-clamp ke durasi garis waktu.
 * - Durasi garis waktu = max(durasi video, akhir voice over hasil
 *   edit, akhir musik).
 * - Edit yang mengubah waktu sesudah transkrip dipetakan ulang lewat
 *   potongan waktu (captionTiming); bila tidak terpetakan dengan
 *   aman, transkrip ditandai basi, bukan digeser dengan tebakan.
 * - Signature hanya berubah bila state yang memengaruhi hasil
 *   berubah (playhead/seleksi/zoom tidak ikut).
 */

import {
  clipsDuration,
  clipsToProcessSegments,
  compactLevels,
  detectSilences,
  manualResultSeconds,
  mapSegmentsThrough,
  planKeepSegments,
  type KeepSegment,
  type ManualClip,
  type ManualSegment,
  type SplitKeep,
} from './audioEdit.ts'
import {
  mapSourceRangeToTimeline,
  pieceTimelineSeconds,
  piecesFromEditorSegments,
  piecesFromKeepSegments,
  remapTranscriptThroughPieces,
  transcriptMappingIsSafe,
  type TimePiece,
} from './captionTiming.ts'
import type { CaptionAlign } from './captions.ts'
import type { TranscriptSegment } from './transcript.ts'
import {
  DEFAULT_NATIVE_AUDIO,
  extraClipEndAt,
  makeSegment,
  timelineDuration,
  type EditorSegment,
  type ExtraClip,
  normalizeVideoAdjust,
  type NativeAudioSettings,
} from './videoEditorTimeline.ts'

export interface VoiceOverSilenceSettings {
  removeSilence: boolean
  /** Slider kepekaan 0..100, bawaan 55. */
  sensitivity: number
  trimStart: number
  /** 0 = sampai akhir garis waktu kerja. */
  trimEnd: number
  splitAt: number | null
  splitKeep: SplitKeep
}

export interface VoiceOverCleanSettings {
  presetId: 'bersih' | 'keras' | 'lembut' | null
  humRemoval: boolean
  noiseReduction: boolean
  breathReduction: boolean
  eqPreset: string
  compressorPreset: string
  mastering: boolean
  targetLufs: number
  maxTruePeakDbtp: number
}

export interface VoiceOverPlacement {
  startAtSeconds: number
  volume: number
  speed: number
}

export interface VoiceOverState {
  sourcePath: string
  sourceName: string
  sourceDuration: number
  /** Peaks + level frame hasil analisa (untuk waveform/tanda hening). */
  peaks: number[]
  levelsDb: number[]
  frameSeconds: number
  mode: 'otomatis' | 'manual'
  manualClips: ManualClip[]
  /** Blok merah yang sudah dihapus permanen; null = garis waktu file asli. */
  committedSegments: ManualSegment[] | null
  silence: VoiceOverSilenceSettings
  clean: VoiceOverCleanSettings
  placement: VoiceOverPlacement
}

export interface OneSheetCover {
  /** frame = frame video saat dipilih; image = gambar unggahan. */
  source: 'frame' | 'image'
  sourcePath: string
  sourceName: string
  /** Detik di file sumber untuk source frame; 0 untuk gambar. */
  frameSeconds: number
  text: string
}

export interface CaptionStyleState {
  useCaption: boolean
  presetId: string
  useModel: boolean
  useAnimation: boolean
  animationId: string
  boxAnimationId: string
  xPercent: number
  yPercent: number
  align: CaptionAlign
  scalePercent: number
}

export interface OneSheetSelection {
  kind: 'video' | 'suara-bawaan' | 'voiceover' | 'musik' | 'caption' | null
  id: string | null
  range: { start: number; end: number } | null
}

export interface OneSheetProject {
  title: string
  videoSegments: EditorSegment[]
  nativeAudio: NativeAudioSettings
  voiceOver: VoiceOverState | null
  musicClips: ExtraClip[]
  transcript: TranscriptSegment[]
  /** Signature proyek saat transkrip dibuat/dipetakan terakhir. */
  transcriptSignature: string
  /** Potongan waktu saat transkrip dibuat, untuk pemetaan ulang. */
  transcriptPieces: TimePiece[]
  transcriptStale: boolean
  captionStyle: CaptionStyleState
  cover: OneSheetCover | null
  playheadSeconds: number
  selection: OneSheetSelection
  zoom: number
}

export const DEFAULT_CAPTION_STYLE: CaptionStyleState = {
  useCaption: true,
  presetId: 'stabilo-lime',
  useModel: true,
  useAnimation: true,
  animationId: 'pop',
  boxAnimationId: 'sorotan-berjalan',
  xPercent: 45,
  yPercent: 58,
  align: 'tengah',
  scalePercent: 100,
}

export function defaultVoiceOverClean(): VoiceOverCleanSettings {
  return {
    presetId: 'keras',
    humRemoval: true,
    noiseReduction: true,
    breathReduction: false,
    eqPreset: 'affiliate_shorts',
    compressorPreset: 'affiliate',
    mastering: true,
    targetLufs: -14,
    maxTruePeakDbtp: -1,
  }
}

export function createOneSheetProject(title = ''): OneSheetProject {
  return {
    title,
    videoSegments: [],
    nativeAudio: { ...DEFAULT_NATIVE_AUDIO },
    voiceOver: null,
    musicClips: [],
    transcript: [],
    transcriptSignature: '',
    transcriptPieces: [],
    transcriptStale: false,
    captionStyle: { ...DEFAULT_CAPTION_STYLE },
    cover: null,
    playheadSeconds: 0,
    selection: { kind: null, id: null, range: null },
    zoom: 1,
  }
}

// --- Voice over: rencana hasil edit (cermin Bersihkan Audio) --------

export function voiceOverBaseSegments(vo: VoiceOverState): ManualSegment[] {
  return vo.committedSegments ?? [{ start: 0, end: vo.sourceDuration }]
}

/** Durasi garis waktu kerja VO (sesudah blok merah dihapus permanen). */
export function voiceOverWorkingSeconds(vo: VoiceOverState): number {
  return manualResultSeconds(voiceOverBaseSegments(vo))
}

export interface VoiceOverPlan {
  /** Segmen file asli yang disimpan, urutan persis (untuk sidecar). */
  processSegments: ManualSegment[]
  /** Durasi hasil edit sebelum kecepatan penempatan. */
  editedSeconds: number
  removedSilenceSeconds: number
}

export function voiceOverPlan(vo: VoiceOverState): VoiceOverPlan {
  const base = voiceOverBaseSegments(vo)
  const working = manualResultSeconds(base)
  if (vo.mode === 'manual') {
    return {
      processSegments: clipsToProcessSegments(vo.manualClips, base, vo.sourceDuration),
      editedSeconds: clipsDuration(vo.manualClips),
      removedSilenceSeconds: Math.max(0, working - clipsDuration(vo.manualClips)),
    }
  }
  const levels = compactLevels(vo.levelsDb, vo.frameSeconds, base)
  const silences = detectSilences(levels, vo.frameSeconds, working, vo.silence.sensitivity)
  const plan = planKeepSegments({
    durationSeconds: working,
    trimStart: vo.silence.trimStart,
    trimEnd: vo.silence.trimEnd || working,
    silences,
    removeSilence: vo.silence.removeSilence,
    sensitivity: vo.silence.sensitivity,
    splitAt: vo.silence.splitAt,
    splitKeep: vo.silence.splitKeep,
  })
  return {
    processSegments: mapSegmentsThrough(plan.segments, base),
    editedSeconds: plan.resultSeconds,
    removedSilenceSeconds: plan.removedSilenceSeconds,
  }
}

/** Akhir voice over di garis waktu (penempatan + hasil edit / speed). */
export function voiceOverEndSeconds(project: OneSheetProject): number {
  const vo = project.voiceOver
  if (!vo) return 0
  const speed = vo.placement.speed > 0 ? vo.placement.speed : 1
  return Math.max(0, vo.placement.startAtSeconds) + voiceOverPlan(vo).editedSeconds / speed
}

export function videoTimelineSeconds(project: OneSheetProject): number {
  return timelineDuration(project.videoSegments)
}

/** Durasi garis waktu satu lembar: yang terpanjang menang. */
export function oneSheetDuration(project: OneSheetProject): number {
  const musicEnd = project.musicClips.reduce(
    (max, clip) => Math.max(max, extraClipEndAt(clip)),
    0,
  )
  return Math.max(videoTimelineSeconds(project), voiceOverEndSeconds(project), musicEnd)
}

export function clampPlayhead(project: OneSheetProject, seconds: number): number {
  const total = oneSheetDuration(project)
  if (!Number.isFinite(seconds)) return 0
  return Math.min(Math.max(0, seconds), total)
}

export function setPlayhead(project: OneSheetProject, seconds: number): OneSheetProject {
  return { ...project, playheadSeconds: clampPlayhead(project, seconds) }
}

// --- Signature -------------------------------------------------------

function round(value: number): number {
  return Math.round(value * 1000) / 1000
}

/** Signature voice over saja: kunci cache WAV hasil mastering. */
export function voiceOverSignature(project: OneSheetProject): string {
  const vo = project.voiceOver
  if (!vo) return ''
  return JSON.stringify({
    sourcePath: vo.sourcePath,
    processSegments: voiceOverPlan(vo).processSegments.map((s) => ({
      start: round(s.start),
      end: round(s.end),
      gain: s.gain ?? null,
      fadeInSeconds: s.fadeInSeconds ?? null,
      fadeOutSeconds: s.fadeOutSeconds ?? null,
    })),
    clean: vo.clean,
  })
}

/** Signature seluruh hasil: berubah = render/transkrip lama tidak cocok. */
export function oneSheetSignature(project: OneSheetProject): string {
  return JSON.stringify({
    videoSegments: project.videoSegments.map((s) => ({
      sourcePath: s.sourcePath,
      startSeconds: round(s.startSeconds),
      endSeconds: round(s.endSeconds),
      speed: s.speed,
      volume: s.volume,
      transitionAfter: s.transitionAfter,
      transitionSeconds: s.transitionSeconds,
      adjust: normalizeVideoAdjust(s.adjust),
    })),
    nativeAudio: project.nativeAudio,
    voiceOver: project.voiceOver
      ? { signature: voiceOverSignature(project), placement: project.voiceOver.placement }
      : null,
    musicClips: project.musicClips.map((c) => ({
      sourcePath: c.sourcePath,
      startAtSeconds: round(c.startAtSeconds),
      startSeconds: round(c.startSeconds),
      endSeconds: round(c.endSeconds),
      speed: c.speed,
      volume: c.volume,
    })),
    captionStyle: project.captionStyle,
    cover: project.cover
      ? { ...project.cover, frameSeconds: round(project.cover.frameSeconds) }
      : null,
  })
}

// --- Muat fleksibel: video dulu atau voice over dulu -----------------

/**
 * Tambah video ke garis waktu. State lain (voice over, transkrip,
 * caption, musik) tidak disentuh; playhead di-clamp ulang.
 */
export function loadVideo(
  project: OneSheetProject,
  sourcePath: string,
  sourceName: string,
  sourceDuration: number,
): OneSheetProject {
  const segment = makeSegment(sourcePath, sourceName, sourceDuration)
  const next: OneSheetProject = {
    ...project,
    title: project.title || sourceName.replace(/\.[^.]+$/, ''),
    videoSegments: [...project.videoSegments, segment],
    selection: { kind: 'video', id: segment.id, range: null },
  }
  return { ...next, playheadSeconds: clampPlayhead(next, next.playheadSeconds) }
}

export interface VoiceOverLoad {
  sourcePath: string
  sourceName: string
  sourceDuration: number
  peaks?: number[]
  levelsDb?: number[]
  frameSeconds?: number
}

/**
 * Muat/ganti voice over. Video, musik, dan gaya caption tetap;
 * transkrip lama (dari suara bawaan/VO sebelumnya) ditandai basi
 * karena sumber suaranya berubah.
 */
export function loadVoiceOver(
  project: OneSheetProject,
  load: VoiceOverLoad,
): OneSheetProject {
  const previous = project.voiceOver
  const vo: VoiceOverState = {
    sourcePath: load.sourcePath,
    sourceName: load.sourceName,
    sourceDuration: load.sourceDuration,
    peaks: load.peaks ?? [],
    levelsDb: load.levelsDb ?? [],
    frameSeconds: load.frameSeconds ?? 0.05,
    mode: previous?.mode ?? 'otomatis',
    manualClips: [{ sourceStart: 0, sourceEnd: load.sourceDuration }],
    committedSegments: null,
    silence: previous?.silence ?? {
      removeSilence: true,
      sensitivity: 55,
      trimStart: 0,
      trimEnd: 0,
      splitAt: null,
      splitKeep: 'keduanya',
    },
    clean: previous?.clean ?? defaultVoiceOverClean(),
    placement: previous?.placement ?? { startAtSeconds: 0, volume: 1, speed: 1 },
  }
  const next: OneSheetProject = {
    ...project,
    voiceOver: vo,
    selection: { kind: 'voiceover', id: null, range: null },
    transcriptStale: project.transcript.length > 0 ? true : project.transcriptStale,
  }
  return { ...next, playheadSeconds: clampPlayhead(next, next.playheadSeconds) }
}

export function loadMusic(project: OneSheetProject, clip: ExtraClip): OneSheetProject {
  const next = { ...project, musicClips: [...project.musicClips, clip] }
  return { ...next, playheadSeconds: clampPlayhead(next, next.playheadSeconds) }
}

// --- Pemetaan transkrip mengikuti edit --------------------------------

/**
 * Potongan waktu sumber suara transkrip -> garis waktu saat ini.
 * Ada voice over: sumber = file VO, potongan = hasil edit VO pada
 * penempatannya. Tanpa VO: sumber = file video, potongan segmen.
 */
export function transcriptPiecesFor(project: OneSheetProject): TimePiece[] {
  const vo = project.voiceOver
  if (vo) {
    return piecesFromKeepSegments(voiceOverPlan(vo).processSegments, {
      offsetSeconds: Math.max(0, vo.placement.startAtSeconds),
      speed: vo.placement.speed > 0 ? vo.placement.speed : 1,
    })
  }
  return piecesFromEditorSegments(project.videoSegments)
}

/** Balik satu rentang garis waktu ke rentang sumber lewat potongan lama. */
function timelineRangeToSource(
  pieces: TimePiece[],
  start: number,
  end: number,
): { start: number; end: number } | null {
  for (const piece of pieces) {
    const pieceEnd = piece.timelineStart + pieceTimelineSeconds(piece)
    if (start >= piece.timelineStart - 1e-6 && start < pieceEnd - 1e-9) {
      const speed = piece.speed && piece.speed > 0 ? piece.speed : 1
      const sourceStart = piece.sourceStart + (start - piece.timelineStart) * speed
      const clampedEnd = Math.min(end, pieceEnd)
      const sourceEnd = piece.sourceStart + (clampedEnd - piece.timelineStart) * speed
      if (sourceEnd - sourceStart <= 1e-9) return null
      return { start: sourceStart, end: sourceEnd }
    }
  }
  return null
}

/**
 * Petakan transkrip dari potongan lama ke potongan baru. Null bila
 * ada kata yang tidak bisa dibalik ke sumber (mis. transkrip dibuat
 * sebelum potongan dicatat) — pemanggil menandai basi.
 */
export function remapTranscriptBetweenPieces(
  transcript: TranscriptSegment[],
  oldPieces: TimePiece[],
  newPieces: TimePiece[],
): TranscriptSegment[] | null {
  if (transcript.length === 0) return []
  if (!transcriptMappingIsSafe(transcript, oldPieces)) return null
  if (!transcriptMappingIsSafe(transcript, newPieces)) return null
  const sourceSegments: TranscriptSegment[] = []
  for (const segment of transcript) {
    if (segment.words.length === 0) {
      const range = timelineRangeToSource(oldPieces, segment.start, segment.end)
      if (!range) return null
      sourceSegments.push({ ...segment, start: range.start, end: range.end, words: [] })
      continue
    }
    const words = []
    for (const word of segment.words) {
      const range = timelineRangeToSource(oldPieces, word.start, word.end)
      if (!range) return null
      words.push({ ...word, start: range.start, end: range.end })
    }
    sourceSegments.push({
      ...segment,
      start: words[0].start,
      end: words[words.length - 1].end,
      words,
    })
  }
  // Kata yang seluruhnya terhapus di edit baru hilang (aman); kata
  // yang tersisa harus terpetakan, kalau tidak ada satu pun tersisa
  // padahal transkrip ada, anggap tidak aman.
  const mapped = remapTranscriptThroughPieces(sourceSegments, newPieces)
  const anyWordMapped = mapped.some(
    (segment) => segment.words.length > 0 || mapSourceRangeToTimeline(newPieces, segment.start, segment.end).length > 0,
  )
  if (!anyWordMapped && transcript.some((segment) => segment.words.length > 0)) return null
  return mapped
}

/**
 * Terapkan perubahan proyek (edit video/VO/musik). Bila transkrip ada
 * dan waktu berubah, transkrip dipetakan ulang; gagal petakan =
 * ditandai basi. Playhead selalu di-clamp ke durasi baru.
 */
export function applyProjectEdit(
  project: OneSheetProject,
  patch: Partial<OneSheetProject>,
): OneSheetProject {
  let next: OneSheetProject = { ...project, ...patch }
  if (next.transcript.length > 0 && !next.transcriptStale) {
    const newPieces = transcriptPiecesFor(next)
    const samePieces =
      JSON.stringify(newPieces) === JSON.stringify(project.transcriptPieces)
    if (!samePieces) {
      const remapped = remapTranscriptBetweenPieces(
        project.transcript,
        project.transcriptPieces,
        newPieces,
      )
      if (remapped) {
        next = {
          ...next,
          transcript: remapped,
          transcriptPieces: newPieces,
          transcriptSignature: oneSheetSignature(next),
          transcriptStale: false,
        }
      } else {
        next = { ...next, transcriptStale: true }
      }
    }
  }
  return { ...next, playheadSeconds: clampPlayhead(next, next.playheadSeconds) }
}

/** Catat transkrip baru pada keadaan proyek saat ini. */
export function setTranscript(
  project: OneSheetProject,
  transcript: TranscriptSegment[],
): OneSheetProject {
  return {
    ...project,
    transcript,
    transcriptPieces: transcriptPiecesFor(project),
    transcriptSignature: oneSheetSignature(project),
    transcriptStale: false,
  }
}

/** Baris caption aktif pada playhead (satu playhead untuk semua). */
export function activeCaptionSegment(
  project: OneSheetProject,
): TranscriptSegment | null {
  const t = project.playheadSeconds
  return (
    project.transcript.find((line) => t >= line.start && t < line.end) ?? null
  )
}

export type { KeepSegment }
