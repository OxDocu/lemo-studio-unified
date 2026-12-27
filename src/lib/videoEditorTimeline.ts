// Helper murni garis waktu Potong Video (tanpa Tauri, bisa di-unit-test
// dengan node --test). Cermin aturan backend video_editor.rs.

export type EditorTransitionKind =
  | 'none'
  | 'fade'
  | 'slide'
  | 'zoom'
  | 'whip'
  | 'glitch'
  | 'blur'

export interface VideoAdjust {
  scaleXPercent: number
  scaleYPercent: number
  uniformScale: boolean
  positionXPercent: number
  positionYPercent: number
  rotationDegrees: number
  flipHorizontal: boolean
  flipVertical: boolean
  cropLeftPercent: number
  cropRightPercent: number
  cropTopPercent: number
  cropBottomPercent: number
  brightness: number
  contrast: number
  saturation: number
  sharpness: number
}

export const DEFAULT_VIDEO_ADJUST: VideoAdjust = {
  scaleXPercent: 100,
  scaleYPercent: 100,
  uniformScale: true,
  positionXPercent: 0,
  positionYPercent: 0,
  rotationDegrees: 0,
  flipHorizontal: false,
  flipVertical: false,
  cropLeftPercent: 0,
  cropRightPercent: 0,
  cropTopPercent: 0,
  cropBottomPercent: 0,
  brightness: 0,
  contrast: 0,
  saturation: 0,
  sharpness: 0,
}

function clampNumber(value: number, min: number, max: number, fallback: number): number {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback
}

/** Normalisasi penyesuaian video; crop berlawanan tidak boleh menelan gambar. */
export function normalizeVideoAdjust(input?: Partial<VideoAdjust> | null): VideoAdjust {
  const next = { ...DEFAULT_VIDEO_ADJUST, ...(input ?? {}) }
  next.scaleXPercent = clampNumber(next.scaleXPercent, 10, 300, 100)
  next.scaleYPercent = next.uniformScale
    ? next.scaleXPercent
    : clampNumber(next.scaleYPercent, 10, 300, 100)
  next.positionXPercent = clampNumber(next.positionXPercent, -50, 50, 0)
  next.positionYPercent = clampNumber(next.positionYPercent, -50, 50, 0)
  next.rotationDegrees = clampNumber(next.rotationDegrees, -180, 180, 0)
  for (const key of ['cropLeftPercent','cropRightPercent','cropTopPercent','cropBottomPercent'] as const) {
    next[key] = clampNumber(next[key], 0, 45, 0)
  }
  if (next.cropLeftPercent + next.cropRightPercent > 90) {
    next.cropRightPercent = 90 - next.cropLeftPercent
  }
  if (next.cropTopPercent + next.cropBottomPercent > 90) {
    next.cropBottomPercent = 90 - next.cropTopPercent
  }
  for (const key of ['brightness','contrast','saturation','sharpness'] as const) {
    next[key] = clampNumber(next[key], -100, 100, 0)
  }
  return next
}

export interface EditorSegment {
  id: string
  sourcePath: string
  sourceName: string
  /** Durasi file sumber (detik), untuk batas trim. */
  sourceDuration: number
  startSeconds: number
  endSeconds: number
  speed: number
  volume: number
  transitionAfter: EditorTransitionKind
  transitionSeconds: number
  adjust?: VideoAdjust
}

export const MIN_SEGMENT_SECONDS = 0.1
export const MIN_SPEED = 0.25
export const MAX_SPEED = 4
export const MAX_VOLUME = 2

export function segmentEffectiveSeconds(segment: EditorSegment): number {
  return Math.max(0, segment.endSeconds - segment.startSeconds) / segment.speed
}

/** Total hasil: jumlah bagian efektif dikurangi overlap transisi. */
export function timelineDuration(segments: EditorSegment[]): number {
  let total = segments.reduce((sum, s) => sum + segmentEffectiveSeconds(s), 0)
  for (let i = 0; i < segments.length - 1; i++) {
    if (segments[i].transitionAfter !== 'none') total -= segments[i].transitionSeconds
  }
  return Math.max(0, total)
}

/** Offset mulai tiap bagian di garis waktu hasil (transisi overlap). */
export function segmentOffsets(segments: EditorSegment[]): number[] {
  const offsets: number[] = []
  let cursor = 0
  segments.forEach((segment, index) => {
    offsets.push(cursor)
    cursor += segmentEffectiveSeconds(segment)
    if (index < segments.length - 1 && segment.transitionAfter !== 'none') {
      cursor -= segment.transitionSeconds
    }
  })
  return offsets
}

/** Bagian yang sedang tampil pada waktu garis waktu `time`. */
export function segmentAtTime(
  segments: EditorSegment[],
  time: number,
): { index: number; localSeconds: number } | null {
  if (segments.length === 0) return null
  const offsets = segmentOffsets(segments)
  for (let i = segments.length - 1; i >= 0; i--) {
    if (time >= offsets[i]) {
      return { index: i, localSeconds: time - offsets[i] }
    }
  }
  return { index: 0, localSeconds: 0 }
}

/** Waktu sumber untuk waktu garis waktu di dalam satu bagian. */
export function sourceTimeAt(segment: EditorSegment, localSeconds: number): number {
  return segment.startSeconds + localSeconds * segment.speed
}

let counter = 0
export function newSegmentId(): string {
  counter += 1
  return `bagian-${Date.now().toString(36)}-${counter}`
}

export function makeSegment(
  sourcePath: string,
  sourceName: string,
  sourceDuration: number,
): EditorSegment {
  return {
    id: newSegmentId(),
    sourcePath,
    sourceName,
    sourceDuration,
    startSeconds: 0,
    endSeconds: Math.max(MIN_SEGMENT_SECONDS, sourceDuration),
    speed: 1,
    volume: 1,
    transitionAfter: 'none',
    transitionSeconds: 0.5,
    adjust: { ...DEFAULT_VIDEO_ADJUST },
  }
}

/**
 * Potong bagian `index` pada waktu garis waktu `time` (playhead).
 * Mengembalikan daftar baru, atau null bila playhead tidak di dalam
 * bagian itu / terlalu dekat tepi.
 */
export function splitSegmentAt(
  segments: EditorSegment[],
  index: number,
  time: number,
): EditorSegment[] | null {
  const segment = segments[index]
  if (!segment) return null
  const offsets = segmentOffsets(segments)
  const local = time - offsets[index]
  const effective = segmentEffectiveSeconds(segment)
  if (local < MIN_SEGMENT_SECONDS || effective - local < MIN_SEGMENT_SECONDS) return null
  const cutSource = sourceTimeAt(segment, local)
  const left: EditorSegment = { ...segment, endSeconds: cutSource }
  const right: EditorSegment = {
    ...segment,
    id: newSegmentId(),
    startSeconds: cutSource,
  }
  // Transisi setelah bagian asal pindah ke potongan kanan; sambungan
  // hasil potongan adalah potong langsung.
  left.transitionAfter = 'none'
  return [...segments.slice(0, index), left, right, ...segments.slice(index + 1)]
}

export function clampTrim(segment: EditorSegment, patch: Partial<EditorSegment>): EditorSegment {
  const next = { ...segment, ...patch }
  next.startSeconds = Math.min(
    Math.max(0, next.startSeconds),
    Math.max(0, next.endSeconds - MIN_SEGMENT_SECONDS),
  )
  next.endSeconds = Math.max(
    next.startSeconds + MIN_SEGMENT_SECONDS,
    Math.min(next.endSeconds, next.sourceDuration || next.endSeconds),
  )
  next.speed = Math.min(MAX_SPEED, Math.max(MIN_SPEED, next.speed || 1))
  next.volume = Math.min(MAX_VOLUME, Math.max(0, next.volume))
  next.transitionSeconds = Math.min(5, Math.max(0.1, next.transitionSeconds || 0.5))
  next.adjust = normalizeVideoAdjust(next.adjust)
  return next
}

/** Pengaturan jalur Suara bawaan (terpisah dari volume per klip). */
export interface NativeAudioSettings {
  muted: boolean
  removed: boolean
  /** 0..1, pengali volume suara bawaan semua bagian. */
  volume: number
}

export const DEFAULT_NATIVE_AUDIO: NativeAudioSettings = {
  muted: false,
  removed: false,
  volume: 1,
}

/** Gain efektif suara bawaan: bisu/dihapus = 0, selain itu volume-nya. */
export function nativeAudioGain(settings: NativeAudioSettings): number {
  if (settings.muted || settings.removed) return 0
  return Math.min(1, Math.max(0, settings.volume))
}

/** Bagian dengan volume suara bawaan diterapkan (untuk render/transkrip). */
export function applyNativeAudio(
  segments: EditorSegment[],
  settings: NativeAudioSettings,
): EditorSegment[] {
  const gain = nativeAudioGain(settings)
  return segments.map((segment) => ({ ...segment, volume: segment.volume * gain }))
}

/**
 * Tanda tangan garis waktu: berubah = transkrip lama tidak cocok lagi.
 * Ikut menghitung suara bawaan + klip voice over karena transkrip
 * mendengar VO bila ada, selain itu suara bawaan hasil potongan.
 */
export function timelineSignature(
  segments: EditorSegment[],
  nativeAudio: NativeAudioSettings = DEFAULT_NATIVE_AUDIO,
  extras: ExtraClip[] = [],
): string {
  const main = segments
    .map(
      (s) =>
        `${s.sourcePath}|${s.startSeconds.toFixed(3)}|${s.endSeconds.toFixed(3)}|` +
        `${s.speed}|${s.volume}|${s.transitionAfter}|${s.transitionSeconds}`,
    )
    .join(';;')
  const voice = extras
    .filter((clip) => clip.kind === 'voiceover')
    .map(
      (clip) =>
        `${clip.sourcePath}|${clip.startAtSeconds.toFixed(3)}|` +
        `${clip.startSeconds.toFixed(3)}|${clip.endSeconds.toFixed(3)}|${clip.speed}`,
    )
    .join(';;')
  return `${main}##${nativeAudio.muted}|${nativeAudio.removed}|${nativeAudio.volume}##${voice}`
}

export function formatClock(seconds: number): string {
  const total = Math.max(0, Math.round(seconds))
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

/** Waktu playhead dari posisi mouse di area jalur (klik ruler / seret pegangan). */
export function playheadTimeFromX(
  clientX: number,
  laneLeft: number,
  laneWidth: number,
  total: number,
): number {
  if (laneWidth <= 0 || total <= 0) return 0
  const ratio = Math.min(1, Math.max(0, (clientX - laneLeft) / laneWidth))
  return ratio * total
}

/** Label tooltip saat playhead diseret, mis. 00:12,0. */
export function formatScrubTime(seconds: number): string {
  const safe = Math.max(0, seconds)
  const m = Math.floor(safe / 60)
  const s = Math.floor(safe - m * 60)
  const tenth = Math.floor((safe - Math.floor(safe)) * 10)
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${tenth}`
}

/** Jenis jalur tambahan multi timeline. */
export type ExtraTrackKind = 'video' | 'teks' | 'musik' | 'voiceover'

export interface ExtraClip {
  id: string
  trackId: string
  kind: ExtraTrackKind
  sourcePath: string
  sourceName: string
  sourceDuration: number
  /** Posisi mulai di garis waktu hasil (detik). */
  startAtSeconds: number
  /** Rentang sumber (video/musik); teks: endSeconds = durasi tampil. */
  startSeconds: number
  endSeconds: number
  speed: number
  volume: number
  text: string
}

export interface ExtraTrack {
  id: string
  kind: ExtraTrackKind
  name: string
}

export function extraClipSeconds(clip: ExtraClip): number {
  if (clip.kind === 'teks') return Math.max(0, clip.endSeconds)
  return Math.max(0, clip.endSeconds - clip.startSeconds) / Math.max(0.01, clip.speed)
}

export function extraClipEndAt(clip: ExtraClip): number {
  return clip.startAtSeconds + extraClipSeconds(clip)
}

/** Total garis waktu termasuk jalur tambahan yang melewati utama. */
export function multitrackDuration(segments: EditorSegment[], extras: ExtraClip[]): number {
  return extras.reduce(
    (total, clip) => Math.max(total, extraClipEndAt(clip)),
    timelineDuration(segments),
  )
}

export function clampExtraClip(clip: ExtraClip): ExtraClip {
  const next = { ...clip }
  next.startAtSeconds = Math.max(0, next.startAtSeconds || 0)
  next.speed = Math.min(MAX_SPEED, Math.max(MIN_SPEED, next.speed || 1))
  next.volume = Math.min(MAX_VOLUME, Math.max(0, next.volume))
  if (next.kind === 'teks') {
    next.endSeconds = Math.min(60, Math.max(MIN_SEGMENT_SECONDS, next.endSeconds || 3))
    next.text = next.text.slice(0, 120)
  } else {
    next.startSeconds = Math.min(
      Math.max(0, next.startSeconds),
      Math.max(0, next.endSeconds - MIN_SEGMENT_SECONDS),
    )
    next.endSeconds = Math.max(
      next.startSeconds + MIN_SEGMENT_SECONDS,
      Math.min(next.endSeconds, next.sourceDuration || next.endSeconds),
    )
  }
  return next
}

/** Timecode presisi mm:ss.cs untuk zoom/potong per frame. */
export function formatTimecode(seconds: number): string {
  const safe = Math.max(0, seconds)
  const m = Math.floor(safe / 60)
  const s = safe - m * 60
  return `${String(m).padStart(2, '0')}:${s.toFixed(2).padStart(5, '0')}`
}

/** Irisan peaks waveform untuk rentang sumber [start,end) dari durasi. */
export function peaksSlice(
  peaks: number[],
  sourceDuration: number,
  start: number,
  end: number,
  bars: number,
): number[] {
  if (peaks.length === 0 || sourceDuration <= 0 || bars <= 0) return []
  const from = Math.max(0, Math.floor((start / sourceDuration) * peaks.length))
  const to = Math.min(peaks.length, Math.max(from + 1, Math.ceil((end / sourceDuration) * peaks.length)))
  const slice = peaks.slice(from, to)
  return Array.from({ length: bars }, (_, i) => {
    const index = Math.min(slice.length - 1, Math.floor((i / bars) * slice.length))
    return slice[index] ?? 0
  })
}
