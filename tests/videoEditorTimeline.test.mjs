import assert from 'node:assert/strict'
import test from 'node:test'
import {
  clampTrim,
  makeSegment,
  segmentAtTime,
  segmentEffectiveSeconds,
  segmentOffsets,
  splitSegmentAt,
  timelineDuration,
  timelineSignature,
} from '../src/lib/videoEditorTimeline.ts'

function segment(start, end, speed = 1, transitionAfter = 'none', transitionSeconds = 0.5) {
  const base = makeSegment('/video/produk.mp4', 'produk.mp4', 60)
  return { ...base, startSeconds: start, endSeconds: end, speed, transitionAfter, transitionSeconds }
}

test('durasi efektif mengikuti kecepatan dan overlap transisi', () => {
  const segments = [segment(1, 9, 2, 'fade', 0.5), segment(0, 6, 1)]
  assert.equal(segmentEffectiveSeconds(segments[0]), 4)
  assert.equal(timelineDuration(segments), 9.5)
  assert.deepEqual(segmentOffsets(segments), [0, 3.5])
})

test('potong di playhead membagi rentang sumber dengan benar', () => {
  const segments = [segment(2, 10, 2, 'fade', 0.5), segment(0, 4, 1)]
  // Playhead 1 dtk di garis waktu = 2 dtk sumber @2x -> potong di 4.
  const next = splitSegmentAt(segments, 0, 1)
  assert.equal(next.length, 3)
  assert.equal(next[0].endSeconds, 4)
  assert.equal(next[1].startSeconds, 4)
  assert.equal(next[1].endSeconds, 10)
  // Sambungan hasil potongan langsung, transisi asal pindah ke kanan.
  assert.equal(next[0].transitionAfter, 'none')
  assert.equal(next[1].transitionAfter, 'fade')
  assert.equal(timelineDuration(next), timelineDuration(segments))
  // Terlalu dekat tepi ditolak.
  assert.equal(splitSegmentAt(segments, 0, 0.01), null)
})

test('bagian di playhead dan clamp trim/kecepatan/volume', () => {
  const segments = [segment(0, 4, 1, 'fade', 0.5), segment(0, 4, 1)]
  assert.equal(segmentAtTime(segments, 3.8).index, 1)
  assert.equal(segmentAtTime(segments, 0.5).index, 0)
  const clamped = clampTrim(segments[0], {
    startSeconds: -5,
    endSeconds: 999,
    speed: 99,
    volume: 9,
  })
  assert.equal(clamped.startSeconds, 0)
  assert.equal(clamped.endSeconds, 60)
  assert.equal(clamped.speed, 4)
  assert.equal(clamped.volume, 2)
})

test('tanda tangan berubah saat garis waktu berubah', () => {
  const a = [segment(0, 4, 1)]
  const b = [segment(0, 5, 1)]
  assert.notEqual(timelineSignature(a), timelineSignature(b))
  assert.equal(timelineSignature(a), timelineSignature([segment(0, 4, 1)]))
})

import {
  clampExtraClip,
  extraClipEndAt,
  formatTimecode,
  multitrackDuration,
  peaksSlice,
} from '../src/lib/videoEditorTimeline.ts'

test('multi timeline: durasi total mengikuti jalur tambahan terpanjang', () => {
  const main = [segment(0, 6, 1)]
  const music = {
    id: 'm', trackId: 't', kind: 'musik', sourcePath: '/m.mp3', sourceName: 'm.mp3',
    sourceDuration: 30, startAtSeconds: 4, startSeconds: 0, endSeconds: 5,
    speed: 1, volume: 0.18, text: '',
  }
  const text = { ...music, id: 'x', kind: 'teks', startAtSeconds: 1, endSeconds: 2, text: 'Promo' }
  assert.equal(extraClipEndAt(music), 9)
  assert.equal(multitrackDuration(main, [music, text]), 9)
  assert.equal(clampExtraClip({ ...music, volume: 9, startAtSeconds: -2 }).volume, 2)
  assert.equal(formatTimecode(72.08), '01:12.08')
  assert.deepEqual(peaksSlice([0, 0.5, 1, 0.25], 4, 1, 3, 2), [0.5, 1])
})

import {
  applyNativeAudio,
  nativeAudioGain,
} from '../src/lib/videoEditorTimeline.ts'

test('jalur suara bawaan: gain bisu/hapus/volume diterapkan ke bagian', () => {
  const segments = [segment(0, 6, 1), { ...segment(0, 4, 1), volume: 0.5 }]
  assert.equal(nativeAudioGain({ muted: false, removed: false, volume: 0.35 }), 0.35)
  assert.equal(nativeAudioGain({ muted: true, removed: false, volume: 0.35 }), 0)
  assert.equal(nativeAudioGain({ muted: false, removed: true, volume: 0.35 }), 0)
  const applied = applyNativeAudio(segments, { muted: false, removed: false, volume: 0.35 })
  assert.equal(applied[0].volume, 0.35)
  assert.equal(applied[1].volume, 0.175)
  // Tanda tangan transkrip berubah saat suara bawaan / voice over berubah.
  const base = timelineSignature(segments)
  assert.notEqual(
    timelineSignature(segments, { muted: true, removed: false, volume: 1 }),
    base,
  )
  const vo = {
    id: 'vo', trackId: 'jalur-voiceover', kind: 'voiceover',
    sourcePath: '/vo.webm', sourceName: 'vo.webm', sourceDuration: 5,
    startAtSeconds: 1, startSeconds: 0, endSeconds: 5,
    speed: 1, volume: 1, text: '',
  }
  assert.notEqual(timelineSignature(segments, undefined, [vo]), base)
  assert.equal(multitrackDuration(segments, [vo]), 10)
})

import { formatScrubTime, playheadTimeFromX } from '../src/lib/videoEditorTimeline.ts'

test('playhead dari mouse: klik ruler dan seret pegangan ter-clamp', () => {
  // Area jalur mulai x=158 lebar 800, total 27 dtk.
  assert.equal(playheadTimeFromX(158, 158, 800, 27), 0)
  assert.equal(playheadTimeFromX(558, 158, 800, 27), 13.5)
  assert.equal(playheadTimeFromX(958, 158, 800, 27), 27)
  assert.equal(playheadTimeFromX(0, 158, 800, 27), 0)
  assert.equal(playheadTimeFromX(2000, 158, 800, 27), 27)
  assert.equal(playheadTimeFromX(558, 158, 0, 27), 0)
  assert.equal(formatScrubTime(12.04), '00:12,0')
  assert.equal(formatScrubTime(72.96), '01:12,9')
})
