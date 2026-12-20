import assert from 'node:assert/strict'
import test from 'node:test'
import {
  activeTextSync,
  alignExpectedWords,
  buildEstimateTextSync,
  buildWhisperTextSync,
  syncSceneTimings,
  wordSimilarity,
} from '../src/lib/textSync.ts'

function workflow(overrides = {}) {
  return {
    product: { productName: 'Stand Holder HP Lipat ZEEGY' },
    scenes: [
      {
        id: 'scene-1', title: 'Hook', duration: 3, imageId: 'p1',
        visualDescription: '', cameraMovement: 'static', transition: 'cut',
        onScreenText: 'Pegal pegangin HP terus?',
        narration: 'Masih sering pegal pegangin HP pas lagi video call?',
      },
      {
        id: 'scene-2', title: 'Produk', duration: 4, imageId: 'p1',
        visualDescription: '', cameraMovement: 'static', transition: 'fade',
        onScreenText: 'Stand ZEEGY kokoh',
        narration: 'Stand holder ZEEGY menopang smartphone dengan kokoh di atas meja',
      },
      {
        id: 'scene-3', title: 'CTA', duration: 3, imageId: 'p1',
        visualDescription: '', cameraMovement: 'static', transition: 'fade',
        onScreenText: 'Klik keranjang kiri bawah',
        narration: 'Yuk cek keranjang di kiri bawah',
      },
    ],
    audio: {
      voiceOver: { id: 'vo-1', fileName: 'narasi.wav', contentType: 'audio/wav', sizeBytes: 10 },
      music: null, voiceOverVolume: 100, musicVolume: 18,
      voiceOverStartOffsetMs: 0, musicStartOffsetMs: 0,
      musicFadeInSeconds: 0, musicFadeOutSeconds: 0,
    },
    ...overrides,
  }
}

const heard = [
  ['masih', 0.20, 0.48], ['sering', 0.50, 0.82], ['pegal', 0.84, 1.10],
  ['pegangin', 1.12, 1.55], ['hp', 1.57, 1.78], ['pas', 1.80, 1.95],
  ['lagi', 1.97, 2.18], ['video', 2.20, 2.52], ['call', 2.54, 2.86],
  // pause, then scene 2; brand heard approximately
  ['stand', 3.60, 3.92], ['holder', 3.94, 4.30], ['ziggy', 4.32, 4.72],
  ['menopang', 4.74, 5.20], ['smartphone', 5.22, 5.78], ['dengan', 5.80, 6.05],
  ['kokoh', 6.07, 6.42], ['di', 6.44, 6.56], ['atas', 6.58, 6.86], ['meja', 6.88, 7.20],
  ['yuk', 7.90, 8.10], ['cek', 8.12, 8.34], ['keranjang', 8.36, 8.86],
  ['di', 8.88, 9.00], ['kiri', 9.02, 9.30], ['bawah', 9.32, 9.72],
].map(([word, start, end]) => ({ word, start, end }))

test('brand ZEEGY aligns to an approximately heard word in sequence', () => {
  assert.ok(wordSimilarity('ZEEGY', 'ziggy') >= 0.42)
  const sync = buildWhisperTextSync(workflow(), {
    ok: true, language: 'id', model: 'base', durationSeconds: 10, words: heard,
  })
  const zeegy = sync.scenes[1].words.find((word) => word.text === 'ZEEGY')
  assert.ok(zeegy)
  assert.equal(zeegy.start, 4.32)
  assert.equal(zeegy.end, 4.72)
})

test('on-screen words follow heard times and scene boundaries sit in pauses', () => {
  const wf = workflow()
  wf.textSync = buildWhisperTextSync(wf, {
    ok: true, language: 'id', model: 'base', durationSeconds: 10, words: heard,
  })
  const timings = syncSceneTimings(wf)
  assert.equal(timings.length, 3)
  assert.equal(timings[0].start, 0)
  // Boundary between scene 1 (ends 2.86) and scene 2 (starts 3.60) is in the pause.
  assert.ok(timings[1].start > 2.86 && timings[1].start < 3.60)
  assert.ok(timings[2].start > 7.20 && timings[2].start < 7.90)
  assert.ok(timings[2].end > 9.72)
  const pegal = timings[0].words.find((word) => word.text.toLowerCase() === 'pegal')
  assert.equal(pegal.start, 0.84)
  for (const scene of timings) {
    for (const word of scene.words) {
      assert.ok(word.start >= scene.start - 0.001 && word.end <= scene.end + 0.001,
        `${word.text} inside its scene`)
    }
  }
})

test('voice-over offset shifts word times and boundaries', () => {
  const wf = workflow()
  wf.audio.voiceOverStartOffsetMs = 1000
  wf.textSync = buildWhisperTextSync(wf, {
    ok: true, language: 'id', model: 'base', durationSeconds: 10, words: heard,
  })
  const timings = syncSceneTimings(wf)
  assert.equal(timings[0].words[0].start, 1.84)
  assert.ok(timings[2].end > 10.72)
})

test('unmatched script words are interpolated, never dropped', () => {
  const aligned = alignExpectedWords(
    ['halo', 'kataaneh', 'dunia'],
    [{ word: 'halo', start: 0, end: 0.4 }, { word: 'dunia', start: 1.2, end: 1.7 }],
    0, 2,
  )
  assert.equal(aligned.length, 3)
  assert.equal(aligned[1].matched, false)
  assert.ok(aligned[1].start >= 0.4 && aligned[1].end <= 1.2)
})

test('estimate fallback is labelled and spreads words over scene durations', () => {
  const wf = workflow()
  const sync = buildEstimateTextSync(wf)
  assert.equal(sync.source, 'estimate')
  assert.equal(sync.matchedWords, 0)
  wf.textSync = sync
  const timings = syncSceneTimings(wf)
  assert.ok(Math.abs(timings[2].end - 10.45) < 0.6)
  assert.ok(timings[0].words.every((word) => word.end <= 3.45))
})

test('stale sync (different voice-over) is ignored', () => {
  const wf = workflow()
  wf.textSync = buildWhisperTextSync(wf, {
    ok: true, language: 'id', model: 'base', durationSeconds: 10, words: heard,
  })
  assert.ok(activeTextSync(wf))
  wf.audio.voiceOver = { ...wf.audio.voiceOver, id: 'vo-2' }
  assert.equal(activeTextSync(wf), null)
  assert.equal(syncSceneTimings(wf), null)
})
