import assert from 'node:assert/strict'
import test from 'node:test'
import { diffWords, remapSegmentWords, withCorrectedText } from '../src/lib/transcript.ts'

test('diff menandai kata salah dan koreksinya', () => {
  const parts = diffWords('sten holder buat vidio kol', 'stand holder buat video call')
  const removed = parts.filter((p) => p.kind === 'removed').map((p) => p.text).join(' ')
  const added = parts.filter((p) => p.kind === 'added').map((p) => p.text).join(' ')
  assert.match(removed, /sten/)
  assert.match(removed, /vidio/)
  assert.match(added, /stand/)
  assert.match(added, /video/)
  assert.ok(parts.some((p) => p.kind === 'same' && p.text.includes('holder')))
})

test('brand ziggy menjadi ZEEGY terlihat di diff', () => {
  const parts = diffWords('stand ziggy kokoh', 'stand ZEEGY kokoh')
  assert.ok(parts.some((p) => p.kind === 'removed' && p.text === 'ziggy'))
  assert.ok(parts.some((p) => p.kind === 'added' && p.text === 'ZEEGY'))
})

test('remap jumlah kata sama mempertahankan timestamp', () => {
  const segment = {
    id: 'seg-1', start: 10, end: 13, text: 'sten holder lipat',
    words: [
      { word: 'sten', start: 10, end: 10.6 },
      { word: 'holder', start: 10.6, end: 11.4 },
      { word: 'lipat', start: 11.4, end: 12.2 },
    ],
  }
  const words = remapSegmentWords(segment, 'stand holder lipat')
  assert.equal(words[0].word, 'stand')
  assert.equal(words[0].start, 10)
  assert.equal(words[2].end, 12.2)
})

test('remap kata digabung menyebar di rentang segmen', () => {
  const segment = {
    id: 'seg-2', start: 0, end: 4, text: 'sembilan puluh derajat',
    words: [
      { word: 'sembilan', start: 0, end: 1 },
      { word: 'puluh', start: 1, end: 2 },
      { word: 'derajat', start: 2, end: 3 },
    ],
  }
  const fixed = withCorrectedText(segment, '90 derajat')
  assert.equal(fixed.text, '90 derajat')
  assert.equal(fixed.words.length, 2)
  assert.equal(fixed.words[0].start, 0)
  assert.ok(fixed.words[1].end <= 3.001)
  assert.ok(fixed.words[1].start > fixed.words[0].start)
})
