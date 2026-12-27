/**
 * Logika potong durasi audio: deteksi hening dari level frame (dBFS RMS
 * per frame dari sidecar) dan hitung rentang yang disimpan.
 *
 * Murni tanpa DOM/Tauri supaya bisa dites dan supaya tanda hening di
 * waveform persis sama dengan yang dibuang saat proses: frontend
 * mengirim keepSegments hasil hitungan ini ke sidecar.
 */

export interface SilenceRange {
  start: number
  end: number
}

export interface KeepSegment {
  start: number
  end: number
}

export type SplitKeep = 'keduanya' | 'sebelum' | 'sesudah'

export interface SilenceSettings {
  /** Ambang level: frame di bawah ini dianggap hening. */
  thresholdDb: number
  /** Hening lebih pendek dari ini dipertahankan (jeda napas). */
  minSilenceSeconds: number
  /** Sisa jeda yang tetap ditinggalkan di tiap sisi hening tengah. */
  keepPauseSeconds: number
}

/** Slider kepekaan 0 (pelan) .. 100 (agresif). */
export function silenceSettings(sensitivity: number): SilenceSettings {
  const s = Math.min(100, Math.max(0, sensitivity)) / 100
  // Kurva dibuat terasa di seluruh slider, bukan hanya di ujung agresif:
  // pelan hanya membuang diam panjang, posisi bawaan 55 sudah menangkap
  // hening pendek di tengah kalimat, lalu agresif sedikit lebih rapat.
  const toDefault = Math.min(s / 0.55, 1)
  const pastDefault = Math.max(0, (s - 0.55) / 0.45)
  return {
    // Pelan: hanya hening sangat senyap; bawaan -40 dB menangkap jeda
    // antar-kata pada rekaman voice over yang sudah dibersihkan (level
    // jedanya terukur sekitar -40 dB, jauh di bawah suara -16 dB);
    // agresif naik ke -34 dB untuk jeda yang lebih berisik.
    thresholdDb: -52 + toDefault * 12 + pastDefault * 6,
    // 0: >= 1,20 dtk; 55 (bawaan): >= 0,15 dtk; 100: >= 0,12 dtk.
    // Jeda pendek 0,15-0,25 dtk di tengah kalimat ikut dibuang di
    // posisi bawaan, sesuai keluhan pengguna pada file aslinya.
    minSilenceSeconds: 1.2 - toDefault * 1.05 - pastDefault * 0.03,
    // Sisa di tiap sisi. Bawaan 2 x 0,04 = jeda total sekitar 0,08 dtk,
    // cukup supaya sambungan tidak patah tetapi tidak terasa berhenti.
    keepPauseSeconds: 0.18 - toDefault * 0.14 - pastDefault * 0.01,
  }
}

/**
 * Tandai rentang hening dari level frame. `frameSeconds` durasi tiap
 * level. Rentang di tepi (awal/akhir file) ditandai apa adanya;
 * pemangkasan sisa jeda dilakukan di keepSegments.
 */
export function detectSilences(
  levelsDb: number[],
  frameSeconds: number,
  durationSeconds: number,
  sensitivity: number,
): SilenceRange[] {
  if (levelsDb.length === 0 || frameSeconds <= 0 || durationSeconds <= 0) return []
  const { thresholdDb, minSilenceSeconds } = silenceSettings(sensitivity)
  const quietFrames = levelsDb.map((level) => level < thresholdDb)
  // Napas/klik sangat singkat di tengah diam sering membuat satu-dua
  // frame 50 ms melonjak melewati ambang dan memecah hening pendek jadi
  // dua potongan yang sama-sama di bawah minimum. Di kepekaan tengah ke
  // atas, celah bising sesingkat itu dijembatani; di posisi pelan tidak.
  const bridgeFrames = sensitivity >= 75 ? 2 : sensitivity >= 35 ? 1 : 0
  if (bridgeFrames > 0) {
    let i = 0
    while (i < quietFrames.length) {
      if (quietFrames[i]) {
        i += 1
        continue
      }
      let j = i
      while (j < quietFrames.length && !quietFrames[j]) j += 1
      if (i > 0 && j < quietFrames.length && j - i <= bridgeFrames) {
        for (let k = i; k < j; k += 1) quietFrames[k] = true
      }
      i = j
    }
  }
  const silences: SilenceRange[] = []
  let runStart: number | null = null
  for (let i = 0; i <= levelsDb.length; i += 1) {
    const quiet = i < levelsDb.length && quietFrames[i]
    if (quiet && runStart === null) runStart = i
    if (!quiet && runStart !== null) {
      const start = runStart * frameSeconds
      const end = Math.min(durationSeconds, i * frameSeconds)
      // Epsilon: 3 frame 50 ms persis 0,15 dtk, tetapi selisih float
      // indeks frame bisa 0,149999... dan jeda itu hilang dari tanda.
      if (end - start >= minSilenceSeconds - 1e-9) silences.push({ start, end })
      runStart = null
    }
  }
  return silences
}

export interface KeepPlan {
  segments: KeepSegment[]
  /** Durasi hasil akhir (jumlah rentang simpan). */
  resultSeconds: number
  /** Total hening yang dibuang di dalam rentang trim. */
  removedSilenceSeconds: number
}

/**
 * Rentang yang disimpan setelah trim awal/akhir, pilihan bagi dua, dan
 * (bila aktif) buang hening. Hening tengah tidak dibuang habis: sisa
 * jeda keepPauseSeconds ditinggalkan di kedua sisi supaya napas dan
 * awal kata tidak kepotong. Hening di tepi rentang dibuang habis
 * sampai ujungnya.
 */
export function planKeepSegments(options: {
  durationSeconds: number
  trimStart: number
  trimEnd: number
  silences: SilenceRange[]
  removeSilence: boolean
  sensitivity: number
  splitAt: number | null
  splitKeep: SplitKeep
}): KeepPlan {
  const duration = Math.max(0, options.durationSeconds)
  let start = Math.min(Math.max(0, options.trimStart), duration)
  let end = Math.min(Math.max(start, options.trimEnd), duration)
  if (options.splitAt !== null && options.splitKeep !== 'keduanya') {
    const split = Math.min(Math.max(start, options.splitAt), end)
    if (options.splitKeep === 'sebelum') end = split
    else start = split
  }
  if (end - start <= 0.01) {
    return { segments: [], resultSeconds: 0, removedSilenceSeconds: 0 }
  }
  if (!options.removeSilence) {
    return {
      segments: [{ start, end }],
      resultSeconds: end - start,
      removedSilenceSeconds: 0,
    }
  }
  const { keepPauseSeconds } = silenceSettings(options.sensitivity)
  const cuts: SilenceRange[] = []
  for (const silence of options.silences) {
    const s = Math.max(start, silence.start)
    const e = Math.min(end, silence.end)
    if (e - s <= 0.01) continue
    const padStart = s <= start + 0.01 ? 0 : keepPauseSeconds
    const padEnd = e >= end - 0.01 ? 0 : keepPauseSeconds
    const cutStart = s + padStart
    const cutEnd = e - padEnd
    if (cutEnd - cutStart > 0.01) cuts.push({ start: cutStart, end: cutEnd })
  }
  const segments: KeepSegment[] = []
  let cursor = start
  let removed = 0
  for (const cut of cuts) {
    if (cut.start > cursor) segments.push({ start: cursor, end: cut.start })
    removed += cut.end - cut.start
    cursor = Math.max(cursor, cut.end)
  }
  if (cursor < end) segments.push({ start: cursor, end })
  const kept = segments.filter((segment) => segment.end - segment.start > 0.01)
  return {
    segments: kept,
    resultSeconds: kept.reduce((sum, segment) => sum + segment.end - segment.start, 0),
    removedSilenceSeconds: removed,
  }
}

export function formatSecondsClock(seconds: number): string {
  const total = Math.max(0, Math.round(seconds))
  const minutes = Math.floor(total / 60)
  const rest = total % 60
  return `${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}`
}

/** Potongan hasil edit manual: rentang simpan + sentuhan per bagian. */
export interface ManualSegment extends KeepSegment {
  /** Pengali volume bagian ini, 1 = asli. */
  gain?: number
  /** Fade masuk di awal bagian (detik). */
  fadeInSeconds?: number
  /** Fade keluar di akhir bagian (detik). */
  fadeOutSeconds?: number
}

const EPS = 0.01

function cleanManual(segments: ManualSegment[]): ManualSegment[] {
  for (const segment of segments) {
    if (segment.gain === undefined) delete segment.gain
    if (segment.fadeInSeconds === undefined) delete segment.fadeInSeconds
    if (segment.fadeOutSeconds === undefined) delete segment.fadeOutSeconds
  }
  const sorted = segments
    .filter((segment) => segment.end - segment.start > EPS)
    .sort((a, b) => a.start - b.start)
  const merged: ManualSegment[] = []
  for (const segment of sorted) {
    const last = merged[merged.length - 1]
    const sameTouch =
      last &&
      Math.abs((last.gain ?? 1) - (segment.gain ?? 1)) < 0.001 &&
      !(last.fadeOutSeconds ?? 0) &&
      !(segment.fadeInSeconds ?? 0)
    // Hanya gabung tumpang tindih; potongan bersebelahan hasil
    // Potong di sini harus tetap terlihat sebagai titik potong.
    if (last && sameTouch && segment.start < last.end - EPS) {
      last.end = Math.max(last.end, segment.end)
      if (segment.fadeOutSeconds) last.fadeOutSeconds = segment.fadeOutSeconds
    } else {
      merged.push({ ...segment })
    }
  }
  return merged
}

/** Bagi potongan di titik waktu (garis merah), sentuhan ikut terbagi. */
export function splitManualAt(segments: ManualSegment[], at: number): ManualSegment[] {
  const out: ManualSegment[] = []
  for (const segment of segments) {
    if (at > segment.start + EPS && at < segment.end - EPS) {
      out.push({ ...segment, end: at, fadeOutSeconds: undefined })
      out.push({ ...segment, start: at, fadeInSeconds: undefined })
    } else {
      out.push({ ...segment })
    }
  }
  for (const segment of out) {
    if (segment.fadeInSeconds === undefined) delete segment.fadeInSeconds
    if (segment.fadeOutSeconds === undefined) delete segment.fadeOutSeconds
  }
  return out
}

/** Hapus rentang terpilih dari potongan yang disimpan. */
export function deleteManualRange(
  segments: ManualSegment[],
  start: number,
  end: number,
): ManualSegment[] {
  const out: ManualSegment[] = []
  for (const segment of segments) {
    if (end <= segment.start || start >= segment.end) {
      out.push({ ...segment })
      continue
    }
    if (start > segment.start + EPS) {
      out.push({ ...segment, end: start, fadeOutSeconds: undefined })
    }
    if (end < segment.end - EPS) {
      out.push({ ...segment, start: end, fadeInSeconds: undefined })
    }
  }
  return cleanManual(out)
}

/**
 * Terapkan sentuhan (volume/fade) hanya ke bagian terpilih: potongan
 * dibelah dulu di kedua tepi pilihan supaya bagian di luar pilihan
 * tidak ikut berubah.
 */
export function touchManualRange(
  segments: ManualSegment[],
  start: number,
  end: number,
  touch: Partial<Pick<ManualSegment, 'gain' | 'fadeInSeconds' | 'fadeOutSeconds'>>,
): ManualSegment[] {
  const split = splitManualAt(splitManualAt(segments, start), end)
  return cleanManual(
    split.map((segment) => {
      const inside = segment.start >= start - EPS && segment.end <= end + EPS
      return inside ? { ...segment, ...touch } : segment
    }),
  )
}

export function manualResultSeconds(segments: ManualSegment[]): number {
  return segments.reduce((sum, segment) => sum + segment.end - segment.start, 0)
}

/** Volume bagian terpilih saat ini (1 bila pilihan belum jadi potongan). */
export function manualRangeGain(
  segments: ManualSegment[],
  start: number,
  end: number,
): number {
  const hit = segments.find(
    (segment) => segment.start < end - EPS && segment.end > start + EPS,
  )
  return hit?.gain ?? 1
}
