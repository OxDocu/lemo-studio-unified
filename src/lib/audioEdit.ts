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
