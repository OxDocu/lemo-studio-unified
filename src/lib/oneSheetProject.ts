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
  clipDuration,
  clipsDuration,
  clipsToProcessSegments,
  compactLevels,
  detectSilences,
  manualResultSeconds,
  mapSegmentsThrough,
  planKeepSegments,
  splitClipsAt,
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
  extraClipSeconds,
  makeSegment,
  segmentOffsets,
  splitSegmentAt,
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
  /** Jumlah kata yang tampil sekaligus, 1..7 (bawaan 4). */
  wordsPerCaption: number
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
  /** Duplikat suara bawaan yang lepas dari klip video (lane A1). */
  nativeClips: ExtraClip[]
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
  // Jangkar tengah caption; dua baris bawaan selesai di atas zona
  // keranjang 65%, jadi produk di tengah layar tidak tertutup blok besar.
  yPercent: 58,
  align: 'tengah',
  scalePercent: 85,
  wordsPerCaption: 4,
}

export const WORDS_PER_CAPTION_MIN = 1
export const WORDS_PER_CAPTION_MAX = 7

export function normalizeWordsPerCaption(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_CAPTION_STYLE.wordsPerCaption
  return Math.min(
    WORDS_PER_CAPTION_MAX,
    Math.max(WORDS_PER_CAPTION_MIN, Math.round(value)),
  )
}

export function normalizeCaptionStyle(
  style: CaptionStyleState,
): CaptionStyleState {
  const clamp = (value: number, min: number, max: number, fallback: number) =>
    Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback
  return {
    ...style,
    xPercent: clamp(style.xPercent, 20, 80, DEFAULT_CAPTION_STYLE.xPercent),
    // 62% masih menyisakan ruang dua baris sebelum garis keranjang 65%.
    yPercent: clamp(style.yPercent, 15, 62, DEFAULT_CAPTION_STYLE.yPercent),
    scalePercent: clamp(
      style.scalePercent, 50, 140, DEFAULT_CAPTION_STYLE.scalePercent,
    ),
    wordsPerCaption: normalizeWordsPerCaption(style.wordsPerCaption),
  }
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
    nativeClips: [],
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

function automaticVoiceOverPlan(vo: VoiceOverState) {
  const base = voiceOverBaseSegments(vo)
  const working = manualResultSeconds(base)
  const levels = compactLevels(vo.levelsDb, vo.frameSeconds, base)
  const silences = detectSilences(levels, vo.frameSeconds, working, vo.silence.sensitivity)
  return planKeepSegments({
    durationSeconds: working,
    trimStart: vo.silence.trimStart,
    trimEnd: vo.silence.trimEnd || working,
    silences,
    removeSilence: vo.silence.removeSilence,
    sensitivity: vo.silence.sensitivity,
    splitAt: vo.silence.splitAt,
    splitKeep: vo.silence.splitKeep,
  })
}

const voiceOverPlanCache = new WeakMap<VoiceOverState, VoiceOverPlan>()

export function voiceOverPlan(vo: VoiceOverState): VoiceOverPlan {
  const cached = voiceOverPlanCache.get(vo)
  if (cached) return cached
  const plan = computeVoiceOverPlan(vo)
  voiceOverPlanCache.set(vo, plan)
  return plan
}

function computeVoiceOverPlan(vo: VoiceOverState): VoiceOverPlan {
  const base = voiceOverBaseSegments(vo)
  const working = manualResultSeconds(base)
  if (vo.mode === 'manual') {
    return {
      processSegments: clipsToProcessSegments(vo.manualClips, base, vo.sourceDuration),
      editedSeconds: clipsDuration(vo.manualClips),
      removedSilenceSeconds: Math.max(0, working - clipsDuration(vo.manualClips)),
    }
  }
  const plan = automaticVoiceOverPlan(vo)
  return {
    processSegments: mapSegmentsThrough(plan.segments, base),
    editedSeconds: plan.resultSeconds,
    removedSilenceSeconds: plan.removedSilenceSeconds,
  }
}

/**
 * Klip hasil edit voice over saat ini dalam koordinat garis waktu
 * kerja. Mode otomatis: potongan simpan buang hening, semuanya satu
 * klip timeline (id sama). Mode manual: klip manual apa adanya.
 * Mematerialkan hasil otomatis ke klip manual tidak mengubah suara
 * hasil sama sekali, hanya membuatnya bisa dipotong di timeline.
 */
export function voiceOverEditedClips(vo: VoiceOverState): ManualClip[] {
  if (vo.mode === 'manual') return vo.manualClips.map((clip) => ({ ...clip }))
  return automaticVoiceOverPlan(vo).segments.map((segment) => ({
    id: 'voiceover',
    sourceStart: segment.start,
    sourceEnd: segment.end,
  }))
}

export interface VoiceOverTimelineClip {
  id: string
  /** Posisi di garis waktu proyek (termasuk penempatan + speed). */
  startAtSeconds: number
  endAtSeconds: number
  /** Posisi di hasil edit voice over (sebelum penempatan/speed). */
  editedStart: number
  editedEnd: number
  clips: ManualClip[]
}

/** Klip voice over seperti tampil di lane A2: potongan se-id = satu klip. */
export function voiceOverTimelineClips(
  project: OneSheetProject,
): VoiceOverTimelineClip[] {
  const vo = project.voiceOver
  if (!vo) return []
  const speed = vo.placement.speed > 0 ? vo.placement.speed : 1
  const offset = Math.max(0, vo.placement.startAtSeconds)
  const out: VoiceOverTimelineClip[] = []
  let cursor = 0
  voiceOverEditedClips(vo).forEach((clip, index) => {
    const length = clipDuration(clip)
    if (length <= 0) return
    const id = clip.id ?? `vo-${index}`
    const last = out[out.length - 1]
    if (last && last.id === id) {
      last.clips.push(clip)
      last.editedEnd = cursor + length
      last.endAtSeconds = offset + last.editedEnd / speed
    } else {
      out.push({
        id,
        startAtSeconds: offset + cursor / speed,
        endAtSeconds: offset + (cursor + length) / speed,
        editedStart: cursor,
        editedEnd: cursor + length,
        clips: [clip],
      })
    }
    cursor += length
  })
  return out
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
  const musicEnd = [...project.musicClips, ...(project.nativeClips ?? [])].reduce(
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
  // Segmen bersebelahan persis digabung: razor di timeline saja
  // tidak mengubah suara, jadi cache WAV mastering tetap kena.
  const merged: ManualSegment[] = []
  for (const segment of voiceOverPlan(vo).processSegments) {
    const last = merged[merged.length - 1]
    const sameTouch = last
      && Math.abs(last.end - segment.start) < 1e-6
      && (last.gain ?? 1) === (segment.gain ?? 1)
      && !(last.fadeOutSeconds ?? 0)
      && !(segment.fadeInSeconds ?? 0)
    if (last && sameTouch) {
      last.end = segment.end
      if (segment.fadeOutSeconds) last.fadeOutSeconds = segment.fadeOutSeconds
    } else {
      merged.push({ ...segment })
    }
  }
  return JSON.stringify({
    sourcePath: vo.sourcePath,
    processSegments: merged.map((s) => ({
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
    nativeClips: (project.nativeClips ?? []).map((c) => ({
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
  if (patch.captionStyle) {
    next = { ...next, captionStyle: normalizeCaptionStyle(patch.captionStyle) }
  }
  // Geser slider caption/judul/seleksi/zoom tidak mengubah waktu sama
  // sekali. Melewati pemetaan ulang transkrip di sini membuat kontrol
  // caption langsung merespons, bukan menunggu JSON.stringify potongan
  // waktu + signature pada setiap gerakan slider.
  const timeSafePatch = Object.keys(patch).every((key) => [
    'captionStyle', 'title', 'selection', 'zoom', 'playheadSeconds',
    'transcript', 'cover',
  ].includes(key))
  if (!timeSafePatch && next.transcript.length > 0 && !next.transcriptStale) {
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


// --- Potong/trim/hapus/duplikat klip audio + caption di timeline ---
//
// Semua operasi lewat applyProjectEdit, jadi caption mengikuti edit
// voice over/suara bawaan lewat pemetaan potongan waktu: kata yang
// terhapus hilang, kata sesudahnya bergeser rapat, duplikat kata
// ikut terdengar dua kali. Musik tidak memengaruhi caption.

const MIN_CLIP_SECONDS = 0.1
let clipCounter = 0
function newClipId(prefix: string): string {
  clipCounter += 1
  return `${prefix}-${Date.now().toString(36)}-${clipCounter}`
}

/** Voice over sebagai klip manual ber-id, siap diedit di timeline. */
function materializedVoiceOver(vo: VoiceOverState): VoiceOverState {
  const clips = voiceOverEditedClips(vo).map((clip, index) => ({
    ...clip,
    id: clip.id ?? `vo-${index}`,
  }))
  return { ...vo, mode: 'manual', manualClips: clips }
}

/** Razor/S pada lane Voice Over: belah klip di waktu garis waktu. */
export function splitVoiceOverAt(
  project: OneSheetProject,
  time: number,
): OneSheetProject | null {
  const vo = project.voiceOver
  if (!vo) return null
  const speed = vo.placement.speed > 0 ? vo.placement.speed : 1
  const editedAt = (time - Math.max(0, vo.placement.startAtSeconds)) * speed
  const groups = voiceOverTimelineClips(project)
  const group = groups.find(
    (g) => editedAt > g.editedStart + MIN_CLIP_SECONDS
      && editedAt < g.editedEnd - MIN_CLIP_SECONDS,
  )
  if (!group) return null
  const materialized = materializedVoiceOver(vo)
  const rightId = newClipId('vo')
  let cursor = 0
  const clips = splitClipsAt(materialized.manualClips, editedAt).map((clip) => {
    const length = clipDuration(clip)
    const start = cursor
    cursor += length
    if ((clip.id ?? '') !== group.id) return clip
    return { ...clip, id: start >= editedAt - 1e-6 ? rightId : group.id }
  })
  return applyProjectEdit(project, {
    voiceOver: { ...materialized, manualClips: clips },
    selection: { kind: 'voiceover', id: rightId, range: null },
  })
}

/** Trim tepi klip voice over; delta dalam detik garis waktu proyek. */
export function trimVoiceOverClip(
  project: OneSheetProject,
  id: string,
  edge: 'left' | 'right',
  deltaTimelineSeconds: number,
): OneSheetProject | null {
  const vo = project.voiceOver
  if (!vo) return null
  const speed = vo.placement.speed > 0 ? vo.placement.speed : 1
  const delta = deltaTimelineSeconds * speed
  const materialized = materializedVoiceOver(vo)
  const indexes = materialized.manualClips
    .map((clip, index) => ((clip.id ?? `vo-${index}`) === id ? index : -1))
    .filter((index) => index >= 0)
  if (indexes.length === 0) return null
  const clips = materialized.manualClips.map((clip) => ({ ...clip }))
  if (edge === 'left') {
    const first = clips[indexes[0]]
    first.sourceStart = Math.min(
      first.sourceEnd - MIN_CLIP_SECONDS,
      Math.max(0, first.sourceStart + delta),
    )
  } else {
    const last = clips[indexes[indexes.length - 1]]
    last.sourceEnd = Math.max(
      last.sourceStart + MIN_CLIP_SECONDS,
      Math.min(voiceOverWorkingSeconds(vo), last.sourceEnd + delta),
    )
  }
  return applyProjectEdit(project, {
    voiceOver: { ...materialized, manualClips: clips },
    selection: { kind: 'voiceover', id, range: null },
  })
}

/** Hapus klip voice over terpilih; sisanya bergeser rapat. */
export function deleteVoiceOverClips(
  project: OneSheetProject,
  ids: Set<string>,
): OneSheetProject {
  const vo = project.voiceOver
  if (!vo || ids.size === 0) return project
  const materialized = materializedVoiceOver(vo)
  const clips = materialized.manualClips.filter(
    (clip, index) => !ids.has(clip.id ?? `vo-${index}`),
  )
  return applyProjectEdit(project, {
    voiceOver: clips.length > 0 ? { ...materialized, manualClips: clips } : null,
    selection: { kind: null, id: null, range: null },
  })
}

/** Duplikat klip voice over tepat sesudah klip asalnya. */
export function duplicateVoiceOverClip(
  project: OneSheetProject,
  id: string,
): OneSheetProject | null {
  const vo = project.voiceOver
  if (!vo) return null
  const materialized = materializedVoiceOver(vo)
  const group = materialized.manualClips.filter(
    (clip, index) => (clip.id ?? `vo-${index}`) === id,
  )
  if (group.length === 0) return null
  const copyId = newClipId('vo')
  const copies = group.map((clip) => ({ ...clip, id: copyId }))
  const clips: ManualClip[] = []
  let inserted = false
  materialized.manualClips.forEach((clip, index) => {
    clips.push(clip)
    const isGroup = (clip.id ?? `vo-${index}`) === id
    const next = materialized.manualClips[index + 1]
    const nextIsGroup = next && (next.id ?? `vo-${index + 1}`) === id
    if (isGroup && !nextIsGroup && !inserted) {
      clips.push(...copies)
      inserted = true
    }
  })
  return applyProjectEdit(project, {
    voiceOver: { ...materialized, manualClips: clips },
    selection: { kind: 'voiceover', id: copyId, range: null },
  })
}

function splitExtraClipAt(
  clips: ExtraClip[],
  time: number,
): { clips: ExtraClip[]; rightId: string } | null {
  const index = clips.findIndex((clip) => {
    const start = clip.startAtSeconds
    const end = start + extraClipSeconds(clip)
    return time > start + MIN_CLIP_SECONDS && time < end - MIN_CLIP_SECONDS
  })
  if (index < 0) return null
  const clip = clips[index]
  const cutSource = clip.startSeconds + (time - clip.startAtSeconds) * clip.speed
  const rightId = newClipId(clip.kind === 'musik' ? 'musik' : 'suara')
  const left: ExtraClip = { ...clip, endSeconds: cutSource }
  const right: ExtraClip = {
    ...clip,
    id: rightId,
    startAtSeconds: time,
    startSeconds: cutSource,
  }
  return {
    clips: [...clips.slice(0, index), left, right, ...clips.slice(index + 1)],
    rightId,
  }
}

/** Razor/S pada lane Musik. */
export function splitMusicAt(
  project: OneSheetProject,
  time: number,
): OneSheetProject | null {
  const split = splitExtraClipAt(project.musicClips, time)
  if (!split) return null
  return applyProjectEdit(project, {
    musicClips: split.clips,
    selection: { kind: 'musik', id: split.rightId, range: null },
  })
}

/** Trim tepi klip musik/suara lepas; delta detik garis waktu. */
export function trimExtraClip(
  clip: ExtraClip,
  edge: 'left' | 'right',
  deltaTimelineSeconds: number,
): ExtraClip {
  const delta = deltaTimelineSeconds * clip.speed
  if (edge === 'left') {
    const startSeconds = Math.min(
      clip.endSeconds - MIN_CLIP_SECONDS * clip.speed,
      Math.max(0, clip.startSeconds + delta),
    )
    return {
      ...clip,
      startSeconds,
      startAtSeconds: Math.max(
        0,
        clip.startAtSeconds + (startSeconds - clip.startSeconds) / clip.speed,
      ),
    }
  }
  return {
    ...clip,
    endSeconds: Math.max(
      clip.startSeconds + MIN_CLIP_SECONDS * clip.speed,
      Math.min(clip.sourceDuration || clip.endSeconds, clip.endSeconds + delta),
    ),
  }
}

export function trimMusicClip(
  project: OneSheetProject,
  id: string,
  edge: 'left' | 'right',
  deltaTimelineSeconds: number,
): OneSheetProject | null {
  if (!project.musicClips.some((clip) => clip.id === id)) return null
  return applyProjectEdit(project, {
    musicClips: project.musicClips.map((clip) =>
      clip.id === id ? trimExtraClip(clip, edge, deltaTimelineSeconds) : clip),
    selection: { kind: 'musik', id, range: null },
  })
}

/** Duplikat klip musik tepat sesudah klip asalnya. */
export function duplicateMusicClip(
  project: OneSheetProject,
  id: string,
): OneSheetProject | null {
  const index = project.musicClips.findIndex((clip) => clip.id === id)
  if (index < 0) return null
  const clip = project.musicClips[index]
  const copy: ExtraClip = {
    ...clip,
    id: newClipId('musik'),
    startAtSeconds: clip.startAtSeconds + extraClipSeconds(clip),
  }
  const clips = [...project.musicClips]
  clips.splice(index + 1, 0, copy)
  return applyProjectEdit(project, {
    musicClips: clips,
    selection: { kind: 'musik', id: copy.id, range: null },
  })
}

/**
 * Razor/S pada lane Suara bawaan. Klip suara yang masih nempel video
 * dibelah bersama klip videonya (linked, seperti Premiere); klip
 * suara lepas hasil duplikat dibelah sendiri.
 */
export function splitNativeAt(
  project: OneSheetProject,
  time: number,
): OneSheetProject | null {
  const detached = splitExtraClipAt(project.nativeClips ?? [], time)
  if (detached) {
    return applyProjectEdit(project, {
      nativeClips: detached.clips,
      selection: { kind: 'suara-bawaan', id: detached.rightId, range: null },
    })
  }
  const offsets = segmentOffsets(project.videoSegments)
  const index = project.videoSegments.findIndex((segment, i) => {
    const seconds = (segment.endSeconds - segment.startSeconds) / segment.speed
    return time > offsets[i] + MIN_CLIP_SECONDS
      && time < offsets[i] + seconds - MIN_CLIP_SECONDS
  })
  if (index < 0) return null
  const next = splitSegmentAt(project.videoSegments, index, time)
  if (!next) return null
  return applyProjectEdit(project, {
    videoSegments: next,
    selection: { kind: 'suara-bawaan', id: next[index + 1].id, range: null },
  })
}

export function trimNativeClip(
  project: OneSheetProject,
  id: string,
  edge: 'left' | 'right',
  deltaTimelineSeconds: number,
): OneSheetProject | null {
  if (!(project.nativeClips ?? []).some((clip) => clip.id === id)) return null
  return applyProjectEdit(project, {
    nativeClips: (project.nativeClips ?? []).map((clip) =>
      clip.id === id ? trimExtraClip(clip, edge, deltaTimelineSeconds) : clip),
    selection: { kind: 'suara-bawaan', id, range: null },
  })
}

/**
 * Hapus klip suara bawaan terpilih: yang nempel video dibisukan per
 * klip saja (video tetap), yang lepas dibuang dari lane.
 */
export function deleteNativeClips(
  project: OneSheetProject,
  ids: Set<string>,
): OneSheetProject {
  if (ids.size === 0) return project
  return applyProjectEdit(project, {
    videoSegments: project.videoSegments.map((segment) =>
      ids.has(segment.id) ? { ...segment, volume: 0 } : segment),
    nativeClips: (project.nativeClips ?? []).filter((clip) => !ids.has(clip.id)),
    selection: { kind: null, id: null, range: null },
  })
}

/**
 * Duplikat klip suara bawaan sebagai klip suara lepas di lane A1,
 * tepat sesudah klip asalnya; video tidak ikut terduplikat.
 */
export function duplicateNativeClip(
  project: OneSheetProject,
  id: string,
): OneSheetProject | null {
  const detached = (project.nativeClips ?? []).find((clip) => clip.id === id)
  if (detached) {
    const copy: ExtraClip = {
      ...detached,
      id: newClipId('suara'),
      startAtSeconds: detached.startAtSeconds + extraClipSeconds(detached),
    }
    return applyProjectEdit(project, {
      nativeClips: [...(project.nativeClips ?? []), copy],
      selection: { kind: 'suara-bawaan', id: copy.id, range: null },
    })
  }
  const index = project.videoSegments.findIndex((segment) => segment.id === id)
  if (index < 0) return null
  const segment = project.videoSegments[index]
  const offsets = segmentOffsets(project.videoSegments)
  const seconds = (segment.endSeconds - segment.startSeconds) / segment.speed
  const copy: ExtraClip = {
    id: newClipId('suara'),
    trackId: 'jalur-suara-bawaan',
    kind: 'musik',
    sourcePath: segment.sourcePath,
    sourceName: segment.sourceName,
    sourceDuration: segment.sourceDuration,
    startAtSeconds: offsets[index] + seconds,
    startSeconds: segment.startSeconds,
    endSeconds: segment.endSeconds,
    speed: segment.speed,
    volume: Math.min(1, project.nativeAudio.volume * segment.volume),
    text: '',
  }
  return applyProjectEdit(project, {
    nativeClips: [...(project.nativeClips ?? []), copy],
    selection: { kind: 'suara-bawaan', id: copy.id, range: null },
  })
}

/** Razor/S pada lane Caption: belah baris + kata-katanya di titik potong. */
export function splitCaptionAt(
  project: OneSheetProject,
  time: number,
): OneSheetProject | null {
  const index = project.transcript.findIndex(
    (line) => time > line.start + MIN_CLIP_SECONDS
      && time < line.end - MIN_CLIP_SECONDS,
  )
  if (index < 0) return null
  const line = project.transcript[index]
  const leftWords = line.words.filter((word) => (word.start + word.end) / 2 < time)
  const rightWords = line.words.filter((word) => (word.start + word.end) / 2 >= time)
  const rightId = newClipId('caption')
  const left = {
    ...line,
    end: time,
    words: leftWords.map((word) => ({ ...word, end: Math.min(word.end, time) })),
    text: leftWords.length > 0
      ? leftWords.map((word) => word.word).join(' ')
      : line.text,
  }
  const right = {
    ...line,
    id: rightId,
    start: time,
    words: rightWords.map((word) => ({ ...word, start: Math.max(word.start, time) })),
    text: rightWords.length > 0
      ? rightWords.map((word) => word.word).join(' ')
      : line.text,
  }
  return applyProjectEdit(project, {
    transcript: [
      ...project.transcript.slice(0, index),
      left,
      right,
      ...project.transcript.slice(index + 1),
    ],
    selection: { kind: 'caption', id: rightId, range: null },
  })
}

/** Trim tepi baris caption; kata di luar rentang baru dibuang. */
export function trimCaptionClip(
  project: OneSheetProject,
  id: string,
  edge: 'left' | 'right',
  deltaTimelineSeconds: number,
): OneSheetProject | null {
  const line = project.transcript.find((item) => item.id === id)
  if (!line) return null
  const start = edge === 'left'
    ? Math.min(line.end - MIN_CLIP_SECONDS, Math.max(0, line.start + deltaTimelineSeconds))
    : line.start
  const end = edge === 'right'
    ? Math.max(line.start + MIN_CLIP_SECONDS, line.end + deltaTimelineSeconds)
    : line.end
  const words = line.words
    .filter((word) => word.end > start && word.start < end)
    .map((word) => ({
      ...word,
      start: Math.max(word.start, start),
      end: Math.min(word.end, end),
    }))
  return applyProjectEdit(project, {
    transcript: project.transcript.map((item) =>
      item.id === id
        ? {
            ...item,
            start,
            end,
            words,
            text: words.length > 0 ? words.map((word) => word.word).join(' ') : item.text,
          }
        : item),
    selection: { kind: 'caption', id, range: null },
  })
}

/** Duplikat baris caption tepat sesudah baris asalnya. */
export function duplicateCaptionClip(
  project: OneSheetProject,
  id: string,
): OneSheetProject | null {
  const index = project.transcript.findIndex((line) => line.id === id)
  if (index < 0) return null
  const line = project.transcript[index]
  const shift = line.end - line.start
  const copy = {
    ...line,
    id: newClipId('caption'),
    start: line.end,
    end: line.end + shift,
    words: line.words.map((word) => ({
      ...word,
      start: word.start + shift,
      end: word.end + shift,
    })),
  }
  const transcript = [...project.transcript]
  transcript.splice(index + 1, 0, copy)
  return applyProjectEdit(project, {
    transcript,
    selection: { kind: 'caption', id: copy.id, range: null },
  })
}

export interface CaptionChunk {
  id: string
  start: number
  end: number
  text: string
  words: { word: string; start: number; end: number }[]
}

/**
 * Kelompokkan seluruh kata transkrip menjadi caption pendek, persis
 * cara backend mengelompokkan kata untuk ASS. Mengelompokkan global
 * (bukan per segmen) membuat preview dan hasil render berganti teks
 * pada kata yang sama, termasuk di batas segmen.
 */
export function captionChunks(
  transcript: TranscriptSegment[],
  wordsPerCaption: number,
): CaptionChunk[] {
  const count = normalizeWordsPerCaption(wordsPerCaption)
  const words = transcript.flatMap((line) => {
    if (line.words.length > 0) return line.words
    const tokens = line.text.split(/\s+/).filter(Boolean)
    const span = Math.max(0.01, line.end - line.start)
    return tokens.map((word, index) => ({
      word,
      start: line.start + (span * index) / Math.max(1, tokens.length),
      end: line.start + (span * (index + 1)) / Math.max(1, tokens.length),
    }))
  }).filter((word) => word.word.trim() && word.end > word.start)
  const chunks: CaptionChunk[] = []
  for (let index = 0; index < words.length; index += count) {
    const group = words.slice(index, index + count)
    chunks.push({
      id: `caption-chunk-${index}`,
      start: group[0].start,
      end: group[group.length - 1].end,
      text: group.map((word) => word.word).join(' '),
      words: group,
    })
  }
  return chunks
}

export function captionChunkAtTime(
  chunks: CaptionChunk[],
  seconds: number,
): CaptionChunk | null {
  return chunks.find((chunk) => seconds >= chunk.start && seconds < chunk.end)
    ?? null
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
