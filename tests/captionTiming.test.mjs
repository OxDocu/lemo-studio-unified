import assert from 'node:assert/strict'
import test from 'node:test'
import {
  mapSourceRangeToTimeline,
  mapSourceTimeToTimeline,
  piecesDuration,
  piecesFromEditorSegments,
  piecesFromKeepSegments,
  piecesFromManualClips,
  remapTranscriptThroughPieces,
  transcriptMappingIsSafe,
} from '../src/lib/captionTiming.ts'

function segment(id, words) {
  return {
    id,
    start: words[0].start,
    end: words[words.length - 1].end,
    text: words.map((w) => w.word).join(' '),
    words,
  }
}

const w = (word, start, end) => ({ word, start, end })
const near = (actual, expected) =>
  assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} != ${expected}`)

test('buang hening: kata sesudah hening bergeser rapat', () => {
  // Sumber 0-10, hening 4-6 dibuang.
  const pieces = piecesFromKeepSegments([
    { start: 0, end: 4 },
    { start: 6, end: 10 },
  ])
  near(piecesDuration(pieces), 8)
  const out = remapTranscriptThroughPieces(
    [segment('s1', [w('halo', 1, 2), w('bro', 7, 8)])],
    pieces,
  )
  assert.equal(out.length, 1)
  near(out[0].words[0].start, 1)
  near(out[0].words[1].start, 5)
  near(out[0].words[1].end, 6)
})

test('hapus manual: kata terhapus hilang, sisanya rapat', () => {
  // Klip hasil: 0-3 lalu 5-10 (3-5 dihapus).
  const pieces = piecesFromManualClips([
    { sourceStart: 0, sourceEnd: 3 },
    { sourceStart: 5, sourceEnd: 10 },
  ])
  const out = remapTranscriptThroughPieces(
    [segment('s1', [w('satu', 1, 2), w('hapus', 3.5, 4.5), w('tiga', 6, 7)])],
    pieces,
  )
  assert.equal(out.length, 2)
  assert.deepEqual(out.map((s) => s.text), ['satu', 'tiga'])
  near(out[1].words[0].start, 4)
})

test('kata terpotong sebagian dipotong ke sisa yang terdengar', () => {
  const pieces = piecesFromManualClips([{ sourceStart: 0, sourceEnd: 4 }])
  const out = remapTranscriptThroughPieces([segment('s1', [w('panjang', 3, 5)])], pieces)
  assert.equal(out.length, 1)
  near(out[0].words[0].start, 3)
  near(out[0].words[0].end, 4)
})

test('tempel: potongan disisipkan menggeser kata sesudahnya', () => {
  // Hasil: 0-5, sisipan 20-22, lanjut 5-10.
  const pieces = piecesFromManualClips([
    { sourceStart: 0, sourceEnd: 5 },
    { sourceStart: 20, sourceEnd: 22 },
    { sourceStart: 5, sourceEnd: 10 },
  ])
  const out = remapTranscriptThroughPieces(
    [
      segment('s1', [w('awal', 1, 2), w('akhir', 8, 9)]),
      segment('s2', [w('sisipan', 20.5, 21.5)]),
    ],
    pieces,
  )
  const byText = Object.fromEntries(out.map((s) => [s.text, s]))
  near(byText['awal'].words[0].start, 1)
  near(byText['sisipan'].words[0].start, 5.5)
  near(byText['akhir'].words[0].start, 10)
})

test('duplikat: kata muncul dua kali di posisi barunya', () => {
  const pieces = piecesFromManualClips([
    { sourceStart: 0, sourceEnd: 4 },
    { sourceStart: 0, sourceEnd: 4 },
  ])
  const out = remapTranscriptThroughPieces([segment('s1', [w('ulang', 1, 2)])], pieces)
  assert.equal(out.length, 2)
  near(out[0].words[0].start, 1)
  near(out[1].words[0].start, 5)
  assert.equal(out[1].id, 's1#2')
})

test('trim awal-akhir: kata di luar trim hilang, waktu mulai dari nol', () => {
  const pieces = piecesFromKeepSegments([{ start: 2, end: 8 }])
  const out = remapTranscriptThroughPieces(
    [segment('s1', [w('sebelum', 0, 1), w('di', 3, 4), w('sesudah', 9, 10)])],
    pieces,
  )
  assert.equal(out.length, 1)
  assert.deepEqual(out[0].words.map((x) => x.word), ['di'])
  near(out[0].start, 1)
})

test('klip hening buatan memakan durasi dan menggeser kata', () => {
  const pieces = piecesFromManualClips([
    { sourceStart: 0, sourceEnd: 3 },
    { sourceStart: 0, sourceEnd: 2, silence: true },
    { sourceStart: 3, sourceEnd: 6 },
  ])
  const out = remapTranscriptThroughPieces(
    [segment('s1', [w('satu', 1, 2), w('dua', 4, 5)])],
    pieces,
  )
  assert.equal(out.length, 2)
  near(out[1].words[0].start, 6)
})

test('offset voice over dan speed keseluruhan', () => {
  const pieces = piecesFromKeepSegments([{ start: 0, end: 10 }], {
    offsetSeconds: 2,
    speed: 2,
  })
  near(piecesDuration(pieces), 7)
  near(mapSourceTimeToTimeline(pieces, 4), 4)
  assert.equal(mapSourceTimeToTimeline(pieces, 11), null)
})

test('segmen video: trim, speed, dan transisi overlap', () => {
  const base = {
    sourcePath: 'a.mp4',
    sourceName: 'a.mp4',
    sourceDuration: 30,
    volume: 1,
    transitionAfter: 'none',
    transitionSeconds: 0,
  }
  const pieces = piecesFromEditorSegments([
    { ...base, id: '1', startSeconds: 0, endSeconds: 10, speed: 2, transitionAfter: 'fade', transitionSeconds: 1 },
    { ...base, id: '2', startSeconds: 10, endSeconds: 20, speed: 1 },
  ])
  // Segmen 1: 10 dtk sumber / speed 2 = 5 dtk hasil, transisi overlap 1.
  near(pieces[1].timelineStart, 4)
  const ranges = mapSourceRangeToTimeline(pieces, 8, 12)
  // 8-10 pada speed 2 -> 4-5; 10-12 -> 4-6; gabung jadi 4-6.
  assert.equal(ranges.length, 1)
  near(ranges[0].start, 4)
  near(ranges[0].end, 6)
})

test('segmen tanpa kata dipetakan dari rentangnya, terhapus hilang', () => {
  const pieces = piecesFromKeepSegments([{ start: 5, end: 10 }])
  const out = remapTranscriptThroughPieces(
    [
      { id: 'a', start: 0, end: 2, text: 'hilang', words: [] },
      { id: 'b', start: 6, end: 8, text: 'ada', words: [] },
    ],
    pieces,
  )
  assert.equal(out.length, 1)
  assert.equal(out[0].id, 'b')
  near(out[0].start, 1)
  near(out[0].end, 3)
})

test('keamanan pemetaan: tanpa potongan berarti transkrip ulang', () => {
  const seg = [segment('s1', [w('halo', 0, 1)])]
  assert.equal(transcriptMappingIsSafe(seg, []), false)
  assert.equal(transcriptMappingIsSafe(seg, piecesFromKeepSegments([{ start: 0, end: 2 }])), true)
  assert.equal(transcriptMappingIsSafe([], []), true)
})
