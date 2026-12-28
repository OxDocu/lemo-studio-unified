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

/**
 * Jalur SVG gelombang isi penuh gaya Audacity/Premiere: amplop atas
 * mengikuti puncak tiap ember persis (tanpa penghalusan yang memotong
 * puncak), dicerminkan ke bawah, lalu ditutup jadi satu bentuk isi.
 * Satu node SVG per klip menggantikan ratusan batang garis.
 */
export function waveformFilledPath(
  peaks: number[],
  width = 1000,
  height = 100,
): string {
  if (peaks.length === 0) return ''
  const mid = height / 2
  const amp = (peak: number) =>
    Math.max(0.04, Math.min(1, peak)) * mid * 0.96
  const x = (i: number) =>
    peaks.length === 1 ? width / 2 : (i / (peaks.length - 1)) * width
  const top = peaks.map(
    (peak, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${(mid - amp(peak)).toFixed(1)}`,
  )
  const bottom = peaks
    .map((peak, i) => `L${x(i).toFixed(1)},${(mid + amp(peak)).toFixed(1)}`)
    .reverse()
  return [...top, ...bottom, 'Z'].join(' ')
}

export type WaveformStyle = 'audacity' | 'isi' | 'cermin' | 'batang' | 'rms'

/**
 * Skala dB vertikal gaya Audacity: label dB di posisi amplitudo
 * linear yang benar (0 dB = amplitudo 1 di tepi, -6 dB ≈ 0,5,
 * -12 dB ≈ 0,25), dicerminkan di bawah garis nol.
 */
export const AUDACITY_DB_TICKS: { db: number; amp: number }[] = [0, -6, -12].map(
  (db) => ({ db, amp: 10 ** (db / 20) }),
)

/** Garis cermin: amplop atas + bawah sebagai garis, tanpa isi. */
export function waveformMirrorPath(peaks: number[], width = 1000, height = 100): string {
  if (peaks.length === 0) return ''
  const mid = height / 2
  const amp = (peak: number) => Math.max(0.04, Math.min(1, peak)) * mid * 0.96
  const x = (i: number) => (peaks.length === 1 ? width / 2 : (i / (peaks.length - 1)) * width)
  const top = peaks.map((peak, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${(mid - amp(peak)).toFixed(1)}`)
  const bottom = peaks.map((peak, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${(mid + amp(peak)).toFixed(1)}`)
  return [...top, ...bottom].join(' ')
}

/**
 * Perkiraan RMS dari ember puncak: rata-rata bergerak puncak sekitar
 * dikali 0,62. Data peaks yang tersimpan hanya puncak maks, jadi ini
 * pendekatan amplop energi, bukan RMS sampel asli.
 */
export function waveformRmsPeaks(peaks: number[], window = 5): number[] {
  if (peaks.length === 0) return []
  const half = Math.floor(window / 2)
  return peaks.map((_, i) => {
    let sum = 0; let count = 0
    for (let j = Math.max(0, i - half); j <= Math.min(peaks.length - 1, i + half); j += 1) {
      sum += peaks[j] ?? 0; count += 1
    }
    return Math.min(peaks[i] ?? 0, (sum / Math.max(1, count)) * 0.62)
  })
}
