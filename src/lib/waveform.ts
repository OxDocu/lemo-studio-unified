/**
 * Waveform akurat: tiap batang adalah puncak MAKS di rentang waktunya
 * (bukan sampel titik yang bisa melewatkan puncak / menonjolkan
 * lembah), dan pemetaan segmen hasil edit ke detik file asli persis,
 * jadi waveform selaras klip, trim, buang hening, dan zoom.
 */

export interface WaveformSegment {
  start: number
  end: number
  gain?: number
  silence?: boolean
}

/** Puncak terbesar peaks dalam rentang detik [from, to) file asli. */
export function peakRangeMax(
  peaks: number[],
  sourceDuration: number,
  from: number,
  to: number,
): number {
  if (peaks.length === 0 || sourceDuration <= 0 || to <= from) return 0
  const begin = Math.min(
    peaks.length - 1,
    Math.max(0, Math.floor((from / sourceDuration) * peaks.length)),
  )
  const end = Math.min(
    peaks.length,
    Math.max(begin + 1, Math.ceil((to / sourceDuration) * peaks.length)),
  )
  let peak = 0
  for (let i = begin; i < end; i += 1) peak = Math.max(peak, peaks[i] ?? 0)
  return peak
}

/** Batang waveform untuk potongan [start, end) satu file. */
export function waveformBarsSlice(
  peaks: number[],
  sourceDuration: number,
  start: number,
  end: number,
  bars: number,
): number[] {
  if (bars <= 0 || end <= start) return []
  return Array.from({ length: bars }, (_, i) =>
    peakRangeMax(
      peaks,
      sourceDuration,
      start + (i / bars) * (end - start),
      start + ((i + 1) / bars) * (end - start),
    ),
  )
}

/**
 * Batang waveform hasil edit: segmen urut (hasil buang hening / klip
 * manual) dipetakan ke detik file asli; batang yang melintasi
 * sambungan mengambil puncak terbesar dari kedua sisi.
 */
export function waveformBarsFromSegments(
  peaks: number[],
  sourceDuration: number,
  segments: WaveformSegment[],
  bars: number,
): number[] {
  const total = segments.reduce(
    (sum, seg) => sum + Math.max(0, seg.end - seg.start),
    0,
  )
  if (bars <= 0 || total <= 0) return []
  // Posisi awal tiap segmen di garis waktu hasil edit.
  const starts: number[] = []
  let cursor = 0
  for (const seg of segments) {
    starts.push(cursor)
    cursor += Math.max(0, seg.end - seg.start)
  }
  return Array.from({ length: bars }, (_, i) => {
    const from = (i / bars) * total
    const to = ((i + 1) / bars) * total
    let peak = 0
    segments.forEach((seg, index) => {
      if (seg.silence) return
      const segStart = starts[index]
      const segEnd = segStart + Math.max(0, seg.end - seg.start)
      const overlapFrom = Math.max(from, segStart)
      const overlapTo = Math.min(to, segEnd)
      if (overlapTo <= overlapFrom) return
      const sourceFrom = seg.start + (overlapFrom - segStart)
      const sourceTo = seg.start + (overlapTo - segStart)
      peak = Math.max(
        peak,
        peakRangeMax(peaks, sourceDuration, sourceFrom, sourceTo)
          * (seg.gain ?? 1),
      )
    })
    return peak
  })
}
