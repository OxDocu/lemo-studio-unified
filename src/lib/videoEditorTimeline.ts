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
  return next
}

/** Tanda tangan garis waktu: berubah = transkrip lama tidak cocok lagi. */
export function timelineSignature(segments: EditorSegment[]): string {
  return segments
    .map(
      (s) =>
        `${s.sourcePath}|${s.startSeconds.toFixed(3)}|${s.endSeconds.toFixed(3)}|` +
        `${s.speed}|${s.volume}|${s.transitionAfter}|${s.transitionSeconds}`,
    )
    .join(';;')
}

export function formatClock(seconds: number): string {
  const total = Math.max(0, Math.round(seconds))
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}
