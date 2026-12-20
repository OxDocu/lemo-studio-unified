import assert from 'node:assert/strict'
import test from 'node:test'
import { segmentsToSrt, segmentsToWordsJson } from '../src/lib/captionExport.ts'

const segments = [
  {
    id: 'seg-2', start: 4, end: 6.5, text: 'stand holder lipat',
    words: [
      { word: 'stand', start: 4, end: 4.6 },
      { word: 'holder', start: 4.6, end: 5.4 },
      { word: 'lipat', start: 5.4, end: 6.5 },
    ],
  },
  {
    id: 'seg-1', start: 0.5, end: 2.25, text: 'pegal pegangin HP?',
    words: [
      { word: 'pegal', start: 0.5, end: 1 },
      { word: 'pegangin', start: 1, end: 1.8 },
      { word: 'HP?', start: 1.8, end: 2.25 },
    ],
  },
]

test('words JSON memakai timing kata asli, terurut, dalam milidetik', () => {
  const words = JSON.parse(segmentsToWordsJson(segments))
  assert.deepEqual(words[0], { text: 'pegal', start_ms: 500, end_ms: 1000 })
  assert.deepEqual(words[2], { text: 'HP?', start_ms: 1800, end_ms: 2250 })
  assert.deepEqual(words[3], { text: 'stand', start_ms: 4000, end_ms: 4600 })
  assert.equal(words.length, 6)
})

test('segmen manual tanpa timing kata disebar di rentang segmen', () => {
  const words = JSON.parse(segmentsToWordsJson([
    { id: 'manual', start: 10, end: 13, text: 'cek keranjang bawah', words: [] },
  ]))
  assert.equal(words.length, 3)
  assert.equal(words[0].text, 'cek')
  assert.equal(words[0].start_ms, 10000)
  assert.ok(words[2].end_ms <= 13000)
  assert.ok(words[1].start_ms > words[0].start_ms)
  for (const word of words) assert.ok(word.end_ms > word.start_ms)
})

test('words JSON menjepit waktu negatif dan kata berdurasi nol', () => {
  const words = JSON.parse(segmentsToWordsJson([
    {
      id: 'aneh', start: -1, end: 0, text: 'halo dunia',
      words: [
        { word: 'halo', start: -0.5, end: -0.5 },
        { word: 'dunia', start: 0.2, end: 0.2 },
      ],
    },
    { id: 'kosong', start: 5, end: 6, text: '   ', words: [] },
  ]))
  assert.deepEqual(words, [
    { text: 'halo', start_ms: 0, end_ms: 10 },
    { text: 'dunia', start_ms: 200, end_ms: 210 },
  ])
  assert.equal(segmentsToWordsJson([]), '[]')
})

test('SRT format HH:MM:SS,mmm dengan nomor urut dan baris kosong', () => {
  const srt = segmentsToSrt(segments)
  assert.equal(
    srt,
    '1\n00:00:00,500 --> 00:00:02,250\npegal pegangin HP?\n\n' +
      '2\n00:00:04,000 --> 00:00:06,500\nstand holder lipat\n',
  )
})

test('SRT menangani jam, pembulatan milidetik, dan akhir tidak valid', () => {
  const srt = segmentsToSrt([
    { id: 'a', start: 3661.9996, end: 3661.9996, text: 'lewat  satu\njam', words: [] },
    { id: 'b', start: 59.9999, end: 61.001, text: 'menit berikutnya', words: [] },
  ])
  // Terurut dari awal: segmen b (59,9999 -> 00:01:00,000) lebih dulu.
  assert.match(srt, /^1\n00:01:00,000 --> 00:01:01,001\nmenit berikutnya\n/)
  assert.match(srt, /2\n01:01:02,000 --> 01:01:02,100\nlewat satu jam\n$/)
  assert.equal(segmentsToSrt([]), '')
})
