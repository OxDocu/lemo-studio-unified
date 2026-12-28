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

/**
 * Petakan segmen garis waktu kerja (rapat) ke segmen file asli.
 * `baseSegments` adalah potongan file asli yang membentuk garis waktu
 * kerja saat ini, berurutan; durasi kerja = jumlah durasinya. Segmen
 * kerja yang melewati sambungan dibelah per potongan asli. Sentuhan
 * volume potongan asli dan segmen kerja dikalikan; fade hanya menempel
 * di tepi yang memang tepinya (fade kerja di awal/akhir segmen kerja,
 * fade asli di awal/akhir potongan aslinya), jadi proses sesudah
 * "Hapus blok merah" tidak membuang hening yang sama dua kali.
 */
export function mapSegmentsThrough(
  segments: ManualSegment[],
  baseSegments: ManualSegment[],
): ManualSegment[] {
  const base: { segment: ManualSegment; workStart: number; workEnd: number }[] = []
  let cursor = 0
  for (const segment of baseSegments) {
    const length = Math.max(0, segment.end - segment.start)
    base.push({ segment, workStart: cursor, workEnd: cursor + length })
    cursor += length
  }
  const out: ManualSegment[] = []
  for (const segment of segments) {
    for (const piece of base) {
      const overlapStart = Math.max(segment.start, piece.workStart)
      const overlapEnd = Math.min(segment.end, piece.workEnd)
      if (overlapEnd - overlapStart <= EPS) continue
      const mapped: ManualSegment = {
        start: piece.segment.start + (overlapStart - piece.workStart),
        end: piece.segment.start + (overlapEnd - piece.workStart),
      }
      const gain = (piece.segment.gain ?? 1) * (segment.gain ?? 1)
      if (Math.abs(gain - 1) > 0.001) mapped.gain = gain
      const fadeIn = Math.max(
        overlapStart <= segment.start + EPS ? segment.fadeInSeconds ?? 0 : 0,
        overlapStart <= piece.workStart + EPS ? piece.segment.fadeInSeconds ?? 0 : 0,
      )
      if (fadeIn > 0) mapped.fadeInSeconds = fadeIn
      const fadeOut = Math.max(
        overlapEnd >= segment.end - EPS ? segment.fadeOutSeconds ?? 0 : 0,
        overlapEnd >= piece.workEnd - EPS ? piece.segment.fadeOutSeconds ?? 0 : 0,
      )
      if (fadeOut > 0) mapped.fadeOutSeconds = fadeOut
      out.push(mapped)
    }
  }
  return cleanManual(out)
}

/**
 * Iris potongan (dengan sentuhan volume/fade) dengan rentang simpan:
 * bagian di luar rentang dibuang, sentuhan di dalam dipertahankan.
 * Dipakai saat blok merah dihapus sesudah ada edit manual, supaya
 * sentuhan manual tidak ikut hilang.
 */
export function intersectManualSegments(
  segments: ManualSegment[],
  keepRanges: KeepSegment[],
): ManualSegment[] {
  const out: ManualSegment[] = []
  for (const segment of segments) {
    for (const keep of keepRanges) {
      const start = Math.max(segment.start, keep.start)
      const end = Math.min(segment.end, keep.end)
      if (end - start <= EPS) continue
      const piece: ManualSegment = { start, end }
      if (segment.gain !== undefined) piece.gain = segment.gain
      if (start <= segment.start + EPS && segment.fadeInSeconds) {
        piece.fadeInSeconds = segment.fadeInSeconds
      }
      if (end >= segment.end - EPS && segment.fadeOutSeconds) {
        piece.fadeOutSeconds = segment.fadeOutSeconds
      }
      out.push(piece)
    }
  }
  return cleanManual(out)
}

function insideSegments(time: number, segments: KeepSegment[]): boolean {
  return segments.some((segment) => time >= segment.start && time < segment.end)
}

/**
 * Level frame garis waktu rapat: hanya frame yang tengahnya berada di
 * potongan yang disimpan. Deteksi hening sesudah blok merah dihapus
 * bekerja di garis waktu ini, bukan file asli lagi.
 */
export function compactLevels(
  levelsDb: number[],
  frameSeconds: number,
  baseSegments: KeepSegment[],
): number[] {
  if (frameSeconds <= 0) return levelsDb
  return levelsDb.filter((_, index) =>
    insideSegments((index + 0.5) * frameSeconds, baseSegments),
  )
}

/** Peak waveform garis waktu rapat, sama seperti compactLevels. */
export function compactPeaks(
  peaks: number[],
  sourceDurationSeconds: number,
  baseSegments: KeepSegment[],
): number[] {
  if (peaks.length === 0 || sourceDurationSeconds <= 0) return peaks
  const kept = peaks.filter((_, index) =>
    insideSegments(((index + 0.5) / peaks.length) * sourceDurationSeconds, baseSegments),
  )
  return kept.length > 0 ? kept : peaks
}

/** Waktu garis waktu rapat -> waktu file asli (untuk Dengar asli). */
export function workingTimeToSource(
  time: number,
  baseSegments: ManualSegment[],
): number {
  let cursor = 0
  for (const segment of baseSegments) {
    const length = segment.end - segment.start
    if (time < cursor + length) {
      return segment.start + Math.max(0, time - cursor)
    }
    cursor += length
  }
  return baseSegments.length > 0 ? baseSegments[baseSegments.length - 1].end : time
}

/** Waktu file asli -> waktu garis waktu rapat; di celah terhapus lompat ke potongan berikut. */
export function sourceTimeToWorking(
  time: number,
  baseSegments: ManualSegment[],
): number {
  let cursor = 0
  for (const segment of baseSegments) {
    if (time < segment.start) return cursor
    if (time <= segment.end) return cursor + (time - segment.start)
    cursor += segment.end - segment.start
  }
  return cursor
}

/** Waktu transport gaya Audacity: mm:ss,t (persepuluh detik). */
export function formatSecondsTenths(seconds: number): string {
  const safe = Math.max(0, seconds)
  const totalTenths = Math.floor(safe * 10 + 1e-9)
  const minutes = Math.floor(totalTenths / 600)
  const restTenths = totalTenths % 600
  const whole = Math.floor(restTenths / 10)
  const tenth = restTenths % 10
  return `${String(minutes).padStart(2, '0')}:${String(whole).padStart(2, '0')},${tenth}`
}

/**
 * Waktu garis waktu kerja -> waktu file hasil proses. Segmen rencana
 * (buang hening/manual) berurutan di garis waktu kerja; posisi di
 * celah yang dibuang lompat ke awal potongan berikut, posisi sebelum
 * potongan pertama mulai dari 0.
 */
export function workingTimeToResult(
  time: number,
  segments: KeepSegment[],
): number {
  let cursor = 0
  for (const segment of segments) {
    if (time < segment.start) return cursor
    if (time <= segment.end) return cursor + (time - segment.start)
    cursor += segment.end - segment.start
  }
  return cursor
}

export interface PreviewPiece {
  /** Posisi mulai di file sumber yang sudah ter-decode di memori. */
  sourceStart: number
  /** Jeda dari titik Play, di garis waktu hasil edit. */
  delay: number
  duration: number
  gain: number
  /** Offset di dalam segmen asalnya, untuk envelope fade yang benar. */
  segmentOffset: number
  segmentDuration: number
  fadeInSeconds: number
  fadeOutSeconds: number
}

/**
 * Jadwal putar pratinjau dari segmen sumber, tanpa render/proses file.
 * Edit hanya mengubah daftar segmen di memori; WebAudio menjadwalkan
 * potongan buffer sumber yang sama berurutan (termasuk duplikat/tempel).
 */
export function previewSchedule(
  segments: ManualSegment[],
  startResultSeconds: number,
  stopResultSeconds?: number | null,
): PreviewPiece[] {
  const pieces: PreviewPiece[] = []
  let cursor = 0
  for (const segment of segments) {
    const length = Math.max(0, segment.end - segment.start)
    const overlapStart = Math.max(startResultSeconds, cursor)
    const overlapEnd = Math.min(stopResultSeconds ?? cursor + length, cursor + length)
    if (overlapEnd > overlapStart + EPS) {
      const segmentOffset = overlapStart - cursor
      pieces.push({
        sourceStart: segment.start + segmentOffset,
        delay: overlapStart - startResultSeconds,
        duration: overlapEnd - overlapStart,
        gain: segment.gain ?? 1,
        segmentOffset,
        segmentDuration: length,
        fadeInSeconds: segment.fadeInSeconds ?? 0,
        fadeOutSeconds: segment.fadeOutSeconds ?? 0,
      })
    }
    cursor += length
  }
  return pieces
}

/** Waktu file hasil proses -> waktu garis waktu kerja (playhead). */
export function resultTimeToWorking(
  time: number,
  segments: KeepSegment[],
): number {
  let cursor = 0
  for (const segment of segments) {
    const length = segment.end - segment.start
    if (time < cursor + length) {
      return segment.start + Math.max(0, time - cursor)
    }
    cursor += length
  }
  return segments.length > 0 ? segments[segments.length - 1].end : time
}

/**
 * Klip garis waktu edit manual (urutan hasil edit, bukan rentang file).
 * `sourceStart/sourceEnd` menunjuk garis waktu kerja (sesudah blok
 * merah dihapus, koordinat rapat); posisi klip di hasil adalah jumlah
 * durasi klip sebelumnya. Model urutan ini yang memungkinkan
 * potong/salin/tempel/duplikat/trim/hening seperti Audacity: hasil
 * bisa lebih panjang dari file, urutan bisa berubah, dan hapus
 * menggeser sisanya rapat (ripple), bukan meninggalkan celah.
 */
export interface ManualClip {
  /** Identitas klip timeline; potongan se-id = satu klip di timeline. */
  id?: string
  sourceStart: number
  sourceEnd: number
  gain?: number
  fadeInSeconds?: number
  fadeOutSeconds?: number
  /** Klip hening buatan: durasi = sourceEnd-sourceStart, suara nol. */
  silence?: boolean
}

export function clipDuration(clip: ManualClip): number {
  return Math.max(0, clip.sourceEnd - clip.sourceStart)
}

export function clipsDuration(clips: ManualClip[]): number {
  return clips.reduce((sum, clip) => sum + clipDuration(clip), 0)
}

function cleanClips(clips: ManualClip[]): ManualClip[] {
  return clips
    .filter((clip) => clipDuration(clip) > EPS)
    .map((clip) => {
      const out: ManualClip = { ...clip }
      if (out.gain === undefined) delete out.gain
      if (!out.fadeInSeconds) delete out.fadeInSeconds
      if (!out.fadeOutSeconds) delete out.fadeOutSeconds
      if (!out.silence) delete out.silence
      return out
    })
}

/** Bagi urutan klip di waktu hasil; fade hanya tetap di tepi luar. */
export function splitClipsAt(clips: ManualClip[], at: number): ManualClip[] {
  const out: ManualClip[] = []
  let cursor = 0
  for (const clip of clips) {
    const length = clipDuration(clip)
    const clipStart = cursor
    const clipEnd = cursor + length
    if (at > clipStart + EPS && at < clipEnd - EPS) {
      const offset = at - clipStart
      out.push({ ...clip, sourceEnd: clip.sourceStart + offset, fadeOutSeconds: undefined })
      out.push({ ...clip, sourceStart: clip.sourceStart + offset, fadeInSeconds: undefined })
    } else {
      out.push({ ...clip })
    }
    cursor = clipEnd
  }
  return cleanClips(out)
}

/** Salin klip di rentang hasil (untuk clipboard/duplikat/trim). */
export function extractClips(
  clips: ManualClip[],
  start: number,
  end: number,
): ManualClip[] {
  const split = splitClipsAt(splitClipsAt(clips, start), end)
  const out: ManualClip[] = []
  let cursor = 0
  for (const clip of split) {
    const length = clipDuration(clip)
    if (cursor >= start - EPS && cursor + length <= end + EPS) out.push({ ...clip })
    cursor += length
  }
  return cleanClips(out)
}

/** Hapus rentang hasil dan geser sisanya rapat. */
export function deleteClipsRange(
  clips: ManualClip[],
  start: number,
  end: number,
): ManualClip[] {
  const split = splitClipsAt(splitClipsAt(clips, start), end)
  const out: ManualClip[] = []
  let cursor = 0
  for (const clip of split) {
    const length = clipDuration(clip)
    const inside = cursor >= start - EPS && cursor + length <= end + EPS
    if (!inside) out.push({ ...clip })
    cursor += length
  }
  return cleanClips(out)
}

/** Sisipkan klip clipboard di waktu hasil (tempel). */
export function insertClipsAt(
  clips: ManualClip[],
  at: number,
  inserted: ManualClip[],
): ManualClip[] {
  if (inserted.length === 0) return cleanClips(clips)
  const split = splitClipsAt(clips, at)
  const out: ManualClip[] = []
  let cursor = 0
  let done = false
  for (const clip of split) {
    if (!done && cursor >= at - EPS) {
      out.push(...inserted.map((piece) => ({ ...piece })))
      done = true
    }
    out.push({ ...clip })
    cursor += clipDuration(clip)
  }
  if (!done) out.push(...inserted.map((piece) => ({ ...piece })))
  return cleanClips(out)
}

/** Ganti rentang hasil dengan hening sepanjang rentang itu. */
export function silenceClipsRange(
  clips: ManualClip[],
  start: number,
  end: number,
): ManualClip[] {
  if (end - start <= EPS) return cleanClips(clips)
  const without = deleteClipsRange(clips, start, end)
  return insertClipsAt(without, start, [
    { sourceStart: 0, sourceEnd: end - start, gain: 0, silence: true },
  ])
}

/** Sentuhan volume/fade hanya ke rentang hasil terpilih. */
export function touchClipsRange(
  clips: ManualClip[],
  start: number,
  end: number,
  touch: Partial<Pick<ManualClip, 'gain' | 'fadeInSeconds' | 'fadeOutSeconds'>>,
): ManualClip[] {
  const split = splitClipsAt(splitClipsAt(clips, start), end)
  const out: ManualClip[] = []
  let cursor = 0
  for (const clip of split) {
    const length = clipDuration(clip)
    const inside = cursor >= start - EPS && cursor + length <= end + EPS
    out.push(inside && !clip.silence ? { ...clip, ...touch } : { ...clip })
    cursor += length
  }
  return cleanClips(out)
}

/** Volume klip pertama yang kena rentang (1 bila belum ada sentuhan). */
export function clipsRangeGain(
  clips: ManualClip[],
  start: number,
  end: number,
): number {
  let cursor = 0
  for (const clip of clips) {
    const length = clipDuration(clip)
    if (!clip.silence && cursor < end - EPS && cursor + length > start + EPS) {
      return clip.gain ?? 1
    }
    cursor += length
  }
  return 1
}

/** Segmen rencana di koordinat hasil (untuk playhead hasil/bagian). */
export function clipsToEditedSegments(clips: ManualClip[]): ManualSegment[] {
  const out: ManualSegment[] = []
  let cursor = 0
  for (const clip of clips) {
    const length = clipDuration(clip)
    const segment: ManualSegment = { start: cursor, end: cursor + length }
    if (clip.gain !== undefined) segment.gain = clip.gain
    if (clip.fadeInSeconds) segment.fadeInSeconds = clip.fadeInSeconds
    if (clip.fadeOutSeconds) segment.fadeOutSeconds = clip.fadeOutSeconds
    out.push(segment)
    cursor += length
  }
  return out
}

/**
 * Klip urutan hasil -> segmen file asli untuk sidecar, urutan
 * dipertahankan persis (duplikat/tempel tidak digabung). Klip hening
 * jadi potongan gain 0; dipecah per durasi file asli bila heningnya
 * lebih panjang dari file.
 */
export function clipsToProcessSegments(
  clips: ManualClip[],
  baseSegments: ManualSegment[],
  sourceDurationSeconds: number,
): ManualSegment[] {
  const out: ManualSegment[] = []
  for (const clip of clips) {
    const length = clipDuration(clip)
    if (length <= EPS) continue
    if (clip.silence) {
      const chunk = Math.max(0.01, sourceDurationSeconds || length)
      let left = length
      while (left > EPS) {
        const piece = Math.min(chunk, left)
        out.push({ start: 0, end: piece, gain: 0 })
        left -= piece
      }
      continue
    }
    const segment: ManualSegment = { start: clip.sourceStart, end: clip.sourceEnd }
    if (clip.gain !== undefined) segment.gain = clip.gain
    if (clip.fadeInSeconds) segment.fadeInSeconds = clip.fadeInSeconds
    if (clip.fadeOutSeconds) segment.fadeOutSeconds = clip.fadeOutSeconds
    out.push(...mapSegmentsThrough([segment], baseSegments))
  }
  return out
}

/**
 * Petakan sumber klip dari garis waktu kerja lama ke garis waktu
 * rapat baru sesudah blok merah dihapus: bagian klip yang kena
 * hening terbuang ikut hilang, sisanya menunjuk koordinat rapat.
 * Urutan/duplikat/sentuhan klip dipertahankan.
 */
export function remapClipsThroughKeep(
  clips: ManualClip[],
  keepRanges: KeepSegment[],
): ManualClip[] {
  const offsets: { keep: KeepSegment; rapatStart: number }[] = []
  let cursor = 0
  for (const keep of keepRanges) {
    offsets.push({ keep, rapatStart: cursor })
    cursor += keep.end - keep.start
  }
  const out: ManualClip[] = []
  for (const clip of clips) {
    if (clip.silence) {
      out.push({ ...clip })
      continue
    }
    for (const { keep, rapatStart } of offsets) {
      const start = Math.max(clip.sourceStart, keep.start)
      const end = Math.min(clip.sourceEnd, keep.end)
      if (end - start <= EPS) continue
      const piece: ManualClip = {
        sourceStart: rapatStart + (start - keep.start),
        sourceEnd: rapatStart + (end - keep.start),
      }
      if (clip.gain !== undefined) piece.gain = clip.gain
      if (start <= clip.sourceStart + EPS && clip.fadeInSeconds) {
        piece.fadeInSeconds = clip.fadeInSeconds
      }
      if (end >= clip.sourceEnd - EPS && clip.fadeOutSeconds) {
        piece.fadeOutSeconds = clip.fadeOutSeconds
      }
      out.push(piece)
    }
  }
  return cleanClips(out)
}

/**
 * Peak waveform urutan hasil: tiap klip mengambil peak sumbernya
 * (garis waktu kerja) sebanding durasinya, diskala volume klip;
 * klip hening peak nol. `sourcePeaks` tersebar rata di
 * `sourceDurationSeconds` garis waktu kerja.
 */
export function clipsPeaks(
  clips: ManualClip[],
  sourcePeaks: number[],
  sourceDurationSeconds: number,
  totalBars = 360,
): number[] {
  const total = clipsDuration(clips)
  if (total <= 0 || sourcePeaks.length === 0 || sourceDurationSeconds <= 0) return []
  const bars = Math.max(1, totalBars)
  const out: number[] = []
  for (let index = 0; index < bars; index += 1) {
    const time = ((index + 0.5) / bars) * total
    let cursor = 0
    let peak = 0
    for (const clip of clips) {
      const length = clipDuration(clip)
      if (time >= cursor && time < cursor + length) {
        if (!clip.silence) {
          const sourceTime = clip.sourceStart + (time - cursor)
          const peakIndex = Math.min(
            sourcePeaks.length - 1,
            Math.max(0, Math.floor((sourceTime / sourceDurationSeconds) * sourcePeaks.length)),
          )
          peak = sourcePeaks[peakIndex] * (clip.gain ?? 1)
        }
        break
      }
      cursor += length
    }
    out.push(peak)
  }
  return out
}

/**
 * Gain normalkan rentang hasil ke puncak -1 dB (0,89): dihitung dari
 * peak sumber terbesar di rentang, dibatasi 0..2 seperti validasi
 * sidecar. Null bila rentang senyap/tidak ada peak.
 */
export function normalizeGainForRange(
  clips: ManualClip[],
  start: number,
  end: number,
  sourcePeaks: number[],
  sourceDurationSeconds: number,
): number | null {
  if (sourcePeaks.length === 0 || sourceDurationSeconds <= 0) return null
  let loudest = 0
  let cursor = 0
  for (const clip of clips) {
    const length = clipDuration(clip)
    const overlapStart = Math.max(start, cursor)
    const overlapEnd = Math.min(end, cursor + length)
    if (!clip.silence && overlapEnd > overlapStart) {
      const sourceFrom = clip.sourceStart + (overlapStart - cursor)
      const sourceTo = clip.sourceStart + (overlapEnd - cursor)
      const fromIndex = Math.max(
        0,
        Math.floor((sourceFrom / sourceDurationSeconds) * sourcePeaks.length),
      )
      const toIndex = Math.min(
        sourcePeaks.length - 1,
        Math.ceil((sourceTo / sourceDurationSeconds) * sourcePeaks.length),
      )
      for (let i = fromIndex; i <= toIndex; i += 1) {
        loudest = Math.max(loudest, sourcePeaks[i])
      }
    }
    cursor += length
  }
  if (loudest <= 0.001) return null
  return Math.min(2, 0.89 / loudest)
}

/** Geser penanda sesudah rentang dihapus (ripple) atau disisipi. */
export function shiftMarkersForDelete(
  markers: number[],
  start: number,
  end: number,
): number[] {
  return markers
    .filter((marker) => marker < start - EPS || marker >= end - EPS)
    .map((marker) => (marker >= end - EPS ? marker - (end - start) : marker))
}

export function shiftMarkersForInsert(
  markers: number[],
  at: number,
  insertedSeconds: number,
): number[] {
  return markers.map((marker) => (marker >= at - EPS ? marker + insertedSeconds : marker))
}
