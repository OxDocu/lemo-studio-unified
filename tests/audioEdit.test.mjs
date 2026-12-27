import assert from 'node:assert/strict'
import test from 'node:test'
import {
  clipsDuration,
  clipsPeaks,
  clipsRangeGain,
  clipsToEditedSegments,
  clipsToProcessSegments,
  compactLevels,
  compactPeaks,
  deleteClipsRange,
  deleteManualRange,
  extractClips,
  detectSilences,
  formatSecondsTenths,
  insertClipsAt,
  intersectManualSegments,
  manualRangeGain,
  manualResultSeconds,
  mapSegmentsThrough,
  normalizeGainForRange,
  planKeepSegments,
  previewSchedule,
  remapClipsThroughKeep,
  resultTimeToWorking,
  sourceTimeToWorking,
  shiftMarkersForDelete,
  shiftMarkersForInsert,
  silenceClipsRange,
  silenceSettings,
  splitClipsAt,
  splitManualAt,
  touchClipsRange,
  touchManualRange,
  workingTimeToResult,
  workingTimeToSource,
} from '../src/lib/audioEdit.ts'

// Level frame 0,1 dtk: suara -20 dB, hening -70 dB.
function levels(pattern) {
  // pattern: [detik, db][]
  const out = []
  for (const [seconds, db] of pattern) {
    for (let i = 0; i < Math.round(seconds * 10); i += 1) out.push(db)
  }
  return out
}

test('deteksi hening lama dan jeda tengah 0,3 dtk di bawaan', () => {
  // 2 dtk suara, 3 dtk hening, 2 dtk suara, 0,3 dtk jeda, 2 dtk suara,
  // 2 dtk hening akhir. Total 11,3 dtk.
  const lv = levels([[2, -20], [3, -70], [2, -20], [0.3, -70], [2, -20], [2, -70]])
  const silences = detectSilences(lv, 0.1, 11.3, 55)
  assert.equal(silences.length, 3)
  assert.ok(Math.abs(silences[0].start - 2) < 0.11)
  assert.ok(Math.abs(silences[0].end - 5) < 0.11)
  assert.ok(Math.abs(silences[2].start - 9.3) < 0.11)
})

test('bawaan 55 menangkap hening pendek 0,4 dtk di tengah, pelan tidak', () => {
  // Tiga hening tengah 0,4 dtk di antara suara; keluhan pengguna:
  // yang pendek-pendek di tengah sebelumnya tidak ikut terhapus.
  const lv = levels([
    [1.5, -20], [0.4, -70], [1.5, -20], [0.4, -70],
    [1.5, -20], [0.4, -70], [1.5, -20],
  ])
  assert.equal(detectSilences(lv, 0.1, 7.2, 55).length, 3)
  assert.equal(detectSilences(lv, 0.1, 7.2, 10).length, 0)
  assert.ok(Math.abs(silenceSettings(55).minSilenceSeconds - 0.15) < 0.001)
  assert.ok(Math.abs(silenceSettings(55).thresholdDb - -40) < 0.001)
  // Sisa jeda total di hening tengah sekitar 0,08 dtk.
  assert.ok(Math.abs(silenceSettings(55).keepPauseSeconds * 2 - 0.08) < 0.001)
  const plan = planKeepSegments({
    durationSeconds: 7.2,
    trimStart: 0,
    trimEnd: 7.2,
    silences: detectSilences(lv, 0.1, 7.2, 55),
    removeSilence: true,
    sensitivity: 55,
    splitAt: null,
    splitKeep: 'keduanya',
  })
  // 3 x (0,4 - 0,08) dibuang.
  assert.ok(Math.abs(plan.removedSilenceSeconds - 0.96) < 0.01)
  assert.ok(Math.abs(plan.resultSeconds - 6.24) < 0.01)
})

test('bawaan menangkap jeda antar-kata 0,15-0,25 dtk level -42 dB', () => {
  // Pola dari file hasil pengguna: suara sekitar -16 dB, jeda tengah
  // 0,15 / 0,20 / 0,25 dtk pada level sekitar -42 dB frame 50 ms.
  const frame = (seconds, db) => Array(Math.round(seconds / 0.05)).fill(db)
  const lv = [
    ...frame(2, -16), ...frame(0.15, -42), ...frame(2, -16),
    ...frame(0.2, -42), ...frame(2, -16), ...frame(0.25, -42),
    ...frame(2, -16),
  ]
  const silences = detectSilences(lv, 0.05, 8.6, 55)
  assert.equal(silences.length, 3)
  assert.deepEqual(
    silences.map((silence) => Math.round((silence.end - silence.start) * 100) / 100),
    [0.15, 0.2, 0.25],
  )
  assert.equal(detectSilences(lv, 0.05, 8.6, 10).length, 0)
})

test('klik singkat di tengah hening pendek tidak memecah deteksi', () => {
  // Frame 50 ms: hening 0,45 dtk dengan satu frame napas -25 dB.
  const lv = [
    ...Array(20).fill(-20),
    -70, -70, -70, -70, -25, -70, -70, -70, -70,
    ...Array(20).fill(-20),
  ]
  assert.equal(detectSilences(lv, 0.05, 2.45, 55).length, 1)
  assert.equal(detectSilences(lv, 0.05, 2.45, 10).length, 0)
})

test('kepekaan agresif menangkap hening lebih pendek dan lebih berisik', () => {
  const lv = levels([[2, -20], [0.6, -38], [2, -20]])
  assert.equal(detectSilences(lv, 0.1, 4.6, 10).length, 0)
  assert.equal(detectSilences(lv, 0.1, 4.6, 95).length, 1)
  assert.ok(silenceSettings(95).thresholdDb > silenceSettings(10).thresholdDb)
})

test('buang hening menyisakan jeda napas dan memangkas tepi', () => {
  const plan = planKeepSegments({
    durationSeconds: 11.3,
    trimStart: 0,
    trimEnd: 11.3,
    silences: [
      { start: 2, end: 5 },
      { start: 9.3, end: 11.3 },
    ],
    removeSilence: true,
    sensitivity: 55,
    splitAt: null,
    splitKeep: 'keduanya',
  })
  // Hening tengah 3 dtk dibuang minus 2x jeda sisa; hening akhir
  // dibuang sampai sisa 0,05 dtk.
  const keep = silenceSettings(55).keepPauseSeconds
  assert.ok(Math.abs(plan.removedSilenceSeconds - (3 - 2 * keep + (2 - keep))) < 0.01)
  assert.ok(plan.resultSeconds < 7)
  assert.equal(plan.segments.length, 2)
  assert.ok(Math.abs(plan.segments[1].end - (9.3 + keep)) < 0.01)
})

test('trim dan bagi dua memilih bagian yang disimpan', () => {
  const base = {
    durationSeconds: 20,
    trimStart: 2,
    trimEnd: 18,
    silences: [],
    removeSilence: false,
    sensitivity: 55,
    splitAt: 10,
  }
  assert.deepEqual(
    planKeepSegments({ ...base, splitKeep: 'sebelum' }).segments,
    [{ start: 2, end: 10 }],
  )
  assert.deepEqual(
    planKeepSegments({ ...base, splitKeep: 'sesudah' }).segments,
    [{ start: 10, end: 18 }],
  )
  assert.deepEqual(
    planKeepSegments({ ...base, splitKeep: 'keduanya' }).segments,
    [{ start: 2, end: 18 }],
  )
})

test('tanpa buang hening hasil hanya rentang trim', () => {
  const plan = planKeepSegments({
    durationSeconds: 27,
    trimStart: 1,
    trimEnd: 26,
    silences: [{ start: 5, end: 9 }],
    removeSilence: false,
    sensitivity: 55,
    splitAt: null,
    splitKeep: 'keduanya',
  })
  assert.equal(plan.resultSeconds, 25)
  assert.equal(plan.removedSilenceSeconds, 0)
})

test('manual: hapus bagian terpilih membelah potongan', () => {
  const after = deleteManualRange([{ start: 0, end: 25 }], 8.2, 11.4)
  assert.deepEqual(after, [
    { start: 0, end: 8.2 },
    { start: 11.4, end: 25 },
  ])
  assert.ok(Math.abs(manualResultSeconds(after) - 21.8) < 0.001)
  // Hapus sampai tepi dan hapus semua.
  assert.deepEqual(deleteManualRange(after, 0, 8.2), [{ start: 11.4, end: 25 }])
  assert.deepEqual(deleteManualRange(after, 0, 25), [])
})

test('manual: potong di garis merah lalu volume hanya bagian terpilih', () => {
  const split = splitManualAt([{ start: 0, end: 25 }], 6)
  assert.equal(split.length, 2)
  const touched = touchManualRange(split, 8.2, 11.4, { gain: 0.7 })
  assert.equal(touched.length, 4)
  assert.equal(manualRangeGain(touched, 8.2, 11.4), 0.7)
  assert.equal(manualRangeGain(touched, 0, 6), 1)
  assert.ok(Math.abs(manualResultSeconds(touched) - 25) < 0.001)
})

test('manual: fade hanya di bagian terpilih, luar tidak berubah', () => {
  const faded = touchManualRange([{ start: 0, end: 25 }], 8.2, 11.4, {
    fadeInSeconds: 0.5,
    fadeOutSeconds: 0.5,
  })
  assert.deepEqual(faded, [
    { start: 0, end: 8.2 },
    { start: 8.2, end: 11.4, fadeInSeconds: 0.5, fadeOutSeconds: 0.5 },
    { start: 11.4, end: 25 },
  ])
})


test('hapus blok merah: garis waktu rapat, proses tidak dobel buang', () => {
  // File 45 dtk pola pengguna: hening terdeteksi total dibuang 5,6 dtk
  // (sisa jeda kecil tetap), hasil rapat 39,4 dtk.
  const silences = [
    { start: 0, end: 1.8 },
    { start: 10, end: 10.45 },
    { start: 20, end: 23.2 },
    { start: 44.4, end: 45 },
  ]
  const redPlan = planKeepSegments({
    durationSeconds: 45,
    trimStart: 0,
    trimEnd: 45,
    silences,
    removeSilence: true,
    sensitivity: 55,
    splitAt: null,
    splitKeep: 'keduanya',
  })
  assert.ok(redPlan.removedSilenceSeconds > 5)
  const committed = redPlan.segments
  const rapat = manualResultSeconds(committed)
  assert.ok(Math.abs(rapat - (45 - redPlan.removedSilenceSeconds)) < 0.001)
  // Sesudah dihapus permanen, rencana otomatis di garis waktu rapat
  // adalah identitas; dipetakan ke file asli hasilnya persis
  // committed, bukan dibuang sekali lagi.
  const identity = [{ start: 0, end: rapat }]
  assert.deepEqual(mapSegmentsThrough(identity, committed), committed)
  // Edit manual di hasil rapat: hapus 2 dtk pertama rapat.
  const manual = deleteManualRange(identity, 0, 2)
  const mapped = mapSegmentsThrough(manual, committed)
  assert.ok(Math.abs(manualResultSeconds(mapped) - (rapat - 2)) < 0.001)
  assert.ok(Math.abs(mapped[0].start - (committed[0].start + 2)) < 0.001)
})

test('petakan segmen melewati sambungan, gain dan fade dipertahankan', () => {
  const base = [
    { start: 2, end: 10, gain: 0.5, fadeInSeconds: 0.5 },
    { start: 14, end: 20 },
  ]
  // Garis waktu rapat 14 dtk; pilihan 6-10 melewati sambungan di 8.
  const mapped = mapSegmentsThrough(
    [{ start: 6, end: 10, gain: 0.7, fadeInSeconds: 0.5, fadeOutSeconds: 0.5 }],
    base,
  )
  assert.equal(mapped.length, 2)
  assert.deepEqual(
    mapped.map(({ start, end }) => [start, end]),
    [[8, 10], [14, 16]],
  )
  assert.ok(Math.abs(mapped[0].gain - 0.35) < 0.001)
  assert.equal(mapped[0].fadeInSeconds, 0.5)
  assert.equal(mapped[0].fadeOutSeconds, undefined)
  assert.equal(mapped[1].gain, 0.7)
  assert.equal(mapped[1].fadeOutSeconds, 0.5)
  // Fade potongan asli di awal garis waktu ikut terbawa identitas.
  const identity = mapSegmentsThrough([{ start: 0, end: 14 }], base)
  assert.equal(identity[0].fadeInSeconds, 0.5)
  assert.equal(identity[0].gain, 0.5)
})

test('irisan sentuhan manual dengan rentang simpan blok merah', () => {
  const manual = touchManualRange([{ start: 0, end: 25 }], 8.2, 11.4, { gain: 0.7 })
  const kept = intersectManualSegments(manual, [
    { start: 0, end: 9 },
    { start: 12, end: 25 },
  ])
  assert.ok(Math.abs(manualResultSeconds(kept) - 22) < 0.001)
  assert.equal(manualRangeGain(kept, 8.2, 9), 0.7)
  assert.equal(manualRangeGain(kept, 12, 25), 1)
})

test('level dan peak garis waktu rapat hanya dari potongan simpan', () => {
  const base = [{ start: 2, end: 4 }, { start: 6, end: 7 }]
  const lv = levels([[2, -70], [2, -20], [2, -70], [1, -20]])
  const compact = compactLevels(lv, 0.1, base)
  assert.equal(compact.length, 30)
  assert.ok(compact.every((level) => level === -20))
  const peaks = Array.from({ length: 70 }, (_, i) => i)
  const keptPeaks = compactPeaks(peaks, 7, base)
  assert.equal(keptPeaks.length, 30)
  assert.equal(workingTimeToSource(2.5, base), 6.5)
  assert.equal(sourceTimeToWorking(6.5, base), 2.5)
  assert.equal(sourceTimeToWorking(5, base), 2)
})

test('transport: waktu persepuluh dan pemetaan hasil ke waveform rapat', () => {
  assert.equal(formatSecondsTenths(18.44), '00:18,4')
  assert.equal(formatSecondsTenths(65.09), '01:05,0')
  // Rencana hasil membuang 4-6 dan 10-12 dari garis waktu kerja.
  const segments = [
    { start: 0, end: 4 },
    { start: 6, end: 10 },
    { start: 12, end: 15 },
  ]
  assert.equal(workingTimeToResult(3.5, segments), 3.5)
  assert.equal(workingTimeToResult(5, segments), 4)
  assert.equal(workingTimeToResult(7, segments), 5)
  assert.equal(workingTimeToResult(15, segments), 11)
  assert.equal(resultTimeToWorking(5, segments), 7)
  assert.equal(resultTimeToWorking(8, segments), 12)
  assert.equal(resultTimeToWorking(11, segments), 15)
})


test('klip: potong/salin/tempel/duplikat urutan hasil rapat', () => {
  const awal = [{ sourceStart: 0, sourceEnd: 25 }]
  // Salin 8-11 lalu tempel di 20: hasil 28 dtk, urutan sumber berulang.
  const salinan = extractClips(awal, 8, 11)
  assert.deepEqual(salinan, [{ sourceStart: 8, sourceEnd: 11 }])
  const ditempel = insertClipsAt(awal, 20, salinan)
  assert.equal(clipsDuration(ditempel), 28)
  assert.deepEqual(
    ditempel.map((clip) => [clip.sourceStart, clip.sourceEnd]),
    [[0, 20], [8, 11], [20, 25]],
  )
  // Potong (cut) = salin + hapus ripple; sisanya rapat tanpa celah.
  const dipotong = deleteClipsRange(awal, 8, 11)
  assert.equal(clipsDuration(dipotong), 22)
  assert.deepEqual(
    dipotong.map((clip) => [clip.sourceStart, clip.sourceEnd]),
    [[0, 8], [11, 25]],
  )
  // Duplikat pilihan tepat sesudah pilihan.
  const duplikat = insertClipsAt(awal, 11, extractClips(awal, 8, 11))
  assert.equal(clipsDuration(duplikat), 28)
  assert.deepEqual(
    clipsToEditedSegments(duplikat).map((segment) => [segment.start, segment.end]),
    [[0, 11], [11, 14], [14, 28]],
  )
})

test('klip: hening, trim ke pilihan, bagi dua, volume, fade', () => {
  const awal = [{ sourceStart: 0, sourceEnd: 25 }]
  const hening = silenceClipsRange(awal, 8, 11)
  assert.equal(clipsDuration(hening), 25)
  assert.equal(hening[1].silence, true)
  assert.equal(hening[1].gain, 0)
  // Trim ke pilihan menyisakan pilihan saja.
  assert.deepEqual(extractClips(awal, 8, 11), [{ sourceStart: 8, sourceEnd: 11 }])
  // Bagi dua di garis merah.
  assert.deepEqual(
    splitClipsAt(awal, 6).map((clip) => [clip.sourceStart, clip.sourceEnd]),
    [[0, 6], [6, 25]],
  )
  const disentuh = touchClipsRange(awal, 8, 11, { gain: 0.7, fadeInSeconds: 0.5 })
  assert.equal(clipsRangeGain(disentuh, 8, 11), 0.7)
  assert.equal(clipsRangeGain(disentuh, 0, 6), 1)
  assert.equal(disentuh[1].fadeInSeconds, 0.5)
  assert.equal(disentuh[0].fadeInSeconds, undefined)
})

test('klip: proses mempertahankan urutan/duplikat dan hening gain 0', () => {
  const base = [{ start: 2, end: 12 }, { start: 14, end: 24 }]
  const clips = [
    { sourceStart: 8, sourceEnd: 11 },
    { sourceStart: 0, sourceEnd: 3, silence: true, gain: 0 },
    { sourceStart: 8, sourceEnd: 11, gain: 0.5 },
  ]
  const segments = clipsToProcessSegments(clips, base, 24)
  // Klip pertama melewati sambungan base di rapat 10; duplikat tetap
  // muncul lagi sesudah hening, tidak digabung/dibuang.
  assert.deepEqual(
    segments.map((segment) => [segment.start, segment.end, segment.gain ?? 1]),
    [[10, 12, 1], [14, 15, 1], [0, 3, 0], [10, 12, 0.5], [14, 15, 0.5]],
  )
  // Hening lebih panjang dari file dipecah gain 0.
  const panjang = clipsToProcessSegments(
    [{ sourceStart: 0, sourceEnd: 50, silence: true, gain: 0 }],
    base,
    24,
  )
  assert.equal(panjang.reduce((sum, s) => sum + s.end - s.start, 0), 50)
  assert.ok(panjang.every((segment) => segment.gain === 0))
})

test('klip: remap sesudah blok merah, peak hasil, normalkan, penanda', () => {
  const clips = [
    { sourceStart: 8, sourceEnd: 11, gain: 0.7 },
    { sourceStart: 0, sourceEnd: 2, silence: true, gain: 0 },
    { sourceStart: 8, sourceEnd: 11 },
  ]
  // Blok merah membuang 9-10 dari garis waktu kerja lama.
  const remapped = remapClipsThroughKeep(clips, [
    { start: 0, end: 9 },
    { start: 10, end: 25 },
  ])
  assert.deepEqual(
    remapped.map((clip) => [clip.sourceStart, clip.sourceEnd, clip.silence ?? false]),
    [[8, 9, false], [9, 10, false], [0, 2, true], [8, 9, false], [9, 10, false]],
  )
  assert.equal(remapped[0].gain, 0.7)
  // Peak hasil: hening nol, volume mengecilkan bar.
  const peaks = clipsPeaks(
    [
      { sourceStart: 0, sourceEnd: 5, gain: 0.5 },
      { sourceStart: 0, sourceEnd: 5, silence: true, gain: 0 },
    ],
    Array(10).fill(0.8),
    10,
    10,
  )
  assert.deepEqual(peaks.slice(0, 5), Array(5).fill(0.4))
  assert.deepEqual(peaks.slice(5), Array(5).fill(0))
  // Normalkan pilihan berpuncak 0,445 -> gain 2 (batas sidecar).
  const gain = normalizeGainForRange(
    [{ sourceStart: 0, sourceEnd: 10 }],
    0,
    10,
    Array(10).fill(0.445),
    10,
  )
  assert.ok(Math.abs(gain - 2) < 0.001)
  assert.equal(
    normalizeGainForRange([{ sourceStart: 0, sourceEnd: 10 }], 0, 10, Array(10).fill(0), 10),
    null,
  )
  assert.deepEqual(shiftMarkersForDelete([2, 9, 15], 8, 11), [2, 12])
  assert.deepEqual(shiftMarkersForInsert([2, 15], 11, 3), [2, 18])
})


test('pratinjau buffer: hapus/potong/tempel berurutan tanpa render', () => {
  let clips = [{ sourceStart: 0, sourceEnd: 10 }]
  clips = deleteClipsRange(clips, 2, 4) // hapus -> 8 dtk
  const salinan = extractClips(clips, 1, 3)
  clips = deleteClipsRange(clips, 1, 3) // potong -> 6 dtk
  clips = insertClipsAt(clips, 3, salinan) // tempel -> 8 dtk
  const pieces = previewSchedule(clipsToProcessSegments(clips, [{start:0,end:10}], 10), 0)
  assert.equal(pieces.reduce((sum,p)=>sum+p.duration,0), 8)
  assert.deepEqual(pieces.map(p=>[p.sourceStart,p.delay,p.duration]), [[0,0,1],[5,1,2],[1,3,1],[4,4,1],[7,5,3]])
  // Play dari tengah hanya menjadwalkan sisa buffer yang sama.
  assert.deepEqual(previewSchedule(clipsToProcessSegments(clips,[{start:0,end:10}],10),4,6).map(p=>[p.sourceStart,p.delay,p.duration]), [[4,0,1],[7,1,1]])
})
