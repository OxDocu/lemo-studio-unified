import assert from 'node:assert/strict'
import test from 'node:test'
import {
  detectSilences,
  planKeepSegments,
  silenceSettings,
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

test('deteksi hening lama, jeda napas pendek dipertahankan', () => {
  // 2 dtk suara, 3 dtk hening, 2 dtk suara, 0,3 dtk jeda, 2 dtk suara,
  // 2 dtk hening akhir. Total 11,3 dtk.
  const lv = levels([[2, -20], [3, -70], [2, -20], [0.3, -70], [2, -20], [2, -70]])
  const silences = detectSilences(lv, 0.1, 11.3, 55)
  assert.equal(silences.length, 2)
  assert.ok(Math.abs(silences[0].start - 2) < 0.11)
  assert.ok(Math.abs(silences[0].end - 5) < 0.11)
  assert.ok(Math.abs(silences[1].start - 9.3) < 0.11)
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
  assert.ok(Math.abs(silenceSettings(55).minSilenceSeconds - 0.35) < 0.001)
  // Sisa jeda total di hening tengah sekitar 0,12 dtk.
  assert.ok(Math.abs(silenceSettings(55).keepPauseSeconds * 2 - 0.12) < 0.001)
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
  // 3 x (0,4 - 0,12) dibuang.
  assert.ok(Math.abs(plan.removedSilenceSeconds - 0.84) < 0.01)
  assert.ok(Math.abs(plan.resultSeconds - 6.36) < 0.01)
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
