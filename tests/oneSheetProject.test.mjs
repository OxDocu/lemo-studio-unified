import assert from 'node:assert/strict'
import test from 'node:test'
import {
  activeCaptionSegment,
  applyProjectEdit,
  clampPlayhead,
  createOneSheetProject,
  loadMusic,
  loadVideo,
  loadVoiceOver,
  oneSheetDuration,
  oneSheetSignature,
  setPlayhead,
  setTranscript,
  voiceOverPlan,
  voiceOverSignature,
} from '../src/lib/oneSheetProject.ts'

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`)

// Level frame 0,05 dtk: suara -16 dB, hening -60 dB di 4-6 dtk dari 10 dtk.
function levelsWithSilence() {
  return Array.from({ length: 200 }, (_, i) => {
    const t = i * 0.05
    return t >= 4 && t < 6 ? -60 : -16
  })
}

function voLoad() {
  return {
    sourcePath: 'C:/vo/kemei.aac',
    sourceName: 'kemei.aac',
    sourceDuration: 10,
    peaks: [0.5, 0.8],
    levelsDb: levelsWithSilence(),
    frameSeconds: 0.05,
  }
}

test('VO dulu lalu video: state VO tidak hilang', () => {
  let p = createOneSheetProject()
  p = loadVoiceOver(p, voLoad())
  p = applyProjectEdit(p, {
    voiceOver: {
      ...p.voiceOver,
      clean: { ...p.voiceOver.clean, targetLufs: -15 },
      placement: { startAtSeconds: 2, volume: 0.9, speed: 1 },
    },
  })
  p = loadVideo(p, 'C:/v/kemei.mp4', 'kemei.mp4', 30)
  assert.equal(p.videoSegments.length, 1)
  assert.equal(p.voiceOver.sourceName, 'kemei.aac')
  assert.equal(p.voiceOver.clean.targetLufs, -15)
  assert.equal(p.voiceOver.placement.startAtSeconds, 2)
  near(oneSheetDuration(p), 30)
})

test('video dulu lalu VO: segmen + caption style tidak hilang', () => {
  let p = createOneSheetProject()
  p = loadVideo(p, 'C:/v/a.mp4', 'a.mp4', 12)
  p = applyProjectEdit(p, {
    captionStyle: { ...p.captionStyle, presetId: 'kotak-kuning', yPercent: 50 },
    nativeAudio: { muted: true, removed: false, volume: 0.4 },
  })
  p = loadVoiceOver(p, voLoad())
  assert.equal(p.videoSegments.length, 1)
  assert.equal(p.captionStyle.presetId, 'kotak-kuning')
  assert.equal(p.nativeAudio.muted, true)
  assert.equal(p.voiceOver.sourceDuration, 10)
})

test('durasi = max(video, VO hasil edit buang hening + penempatan)', () => {
  let p = loadVoiceOver(createOneSheetProject(), voLoad())
  // Hening 4-6 dibuang menyisakan jeda 0,08: hasil +-8,08 dtk.
  const plan = voiceOverPlan(p.voiceOver)
  assert.ok(plan.editedSeconds > 8 && plan.editedSeconds < 8.2, String(plan.editedSeconds))
  assert.ok(plan.removedSilenceSeconds > 1.8)
  p = loadVideo(p, 'C:/v/pendek.mp4', 'pendek.mp4', 5)
  near(oneSheetDuration(p), plan.editedSeconds)
  p = applyProjectEdit(p, {
    voiceOver: {
      ...p.voiceOver,
      placement: { startAtSeconds: 3, volume: 1, speed: 2 },
    },
  })
  near(oneSheetDuration(p), Math.max(5, 3 + plan.editedSeconds / 2))
})

test('playhead clamp ke durasi dan tidak mengubah signature', () => {
  let p = loadVideo(createOneSheetProject(), 'C:/v/a.mp4', 'a.mp4', 12)
  const sig = oneSheetSignature(p)
  p = setPlayhead(p, 999)
  near(p.playheadSeconds, 12)
  p = setPlayhead(p, -5)
  near(p.playheadSeconds, 0)
  near(clampPlayhead(p, Number.NaN), 0)
  assert.equal(oneSheetSignature(p), sig)
  // Zoom/seleksi juga bukan state hasil.
  const q = { ...p, zoom: 4, selection: { kind: 'caption', id: 'x', range: null } }
  assert.equal(oneSheetSignature(q), sig)
})

test('signature berubah saat edit hasil, VO signature untuk cache WAV', () => {
  let p = loadVoiceOver(createOneSheetProject(), voLoad())
  const voSig = voiceOverSignature(p)
  const sig = oneSheetSignature(p)
  const moved = applyProjectEdit(p, {
    voiceOver: { ...p.voiceOver, placement: { startAtSeconds: 5, volume: 1, speed: 1 } },
  })
  // Geser penempatan: WAV mastering sama (cache kena), hasil beda.
  assert.equal(voiceOverSignature(moved), voSig)
  assert.notEqual(oneSheetSignature(moved), sig)
  const louder = applyProjectEdit(p, {
    voiceOver: { ...p.voiceOver, clean: { ...p.voiceOver.clean, targetLufs: -12 } },
  })
  assert.notEqual(voiceOverSignature(louder), voSig)
  const noSilence = applyProjectEdit(p, {
    voiceOver: {
      ...p.voiceOver,
      silence: { ...p.voiceOver.silence, removeSilence: false },
    },
  })
  assert.notEqual(voiceOverSignature(noSilence), voSig)
  near(voiceOverPlan(noSilence.voiceOver).editedSeconds, 10)
})

test('transkrip mengikuti buang hening sesudah transkrip', () => {
  let p = loadVoiceOver(createOneSheetProject(), voLoad())
  p = applyProjectEdit(p, {
    voiceOver: {
      ...p.voiceOver,
      silence: { ...p.voiceOver.silence, removeSilence: false },
    },
  })
  p = setTranscript(p, [
    {
      id: 's1', start: 1, end: 2, text: 'halo',
      words: [{ word: 'halo', start: 1, end: 2 }],
    },
    {
      id: 's2', start: 7, end: 8, text: 'bro',
      words: [{ word: 'bro', start: 7, end: 8 }],
    },
  ])
  // Nyalakan buang hening: kata sesudah hening 4-6 bergeser rapat.
  p = applyProjectEdit(p, {
    voiceOver: {
      ...p.voiceOver,
      silence: { ...p.voiceOver.silence, removeSilence: true },
    },
  })
  assert.equal(p.transcriptStale, false)
  near(p.transcript[0].words[0].start, 1)
  assert.ok(p.transcript[1].words[0].start > 5 && p.transcript[1].words[0].start < 5.2)
  // Playhead di kata kedua = baris caption aktif yang sama.
  p = setPlayhead(p, p.transcript[1].words[0].start + 0.1)
  assert.equal(activeCaptionSegment(p).id, 's2')
})

test('transkrip basi bila potongan lama tidak tercatat', () => {
  let p = loadVideo(createOneSheetProject(), 'C:/v/a.mp4', 'a.mp4', 20)
  p = {
    ...p,
    transcript: [{
      id: 's1', start: 1, end: 2, text: 'halo',
      words: [{ word: 'halo', start: 1, end: 2 }],
    }],
    transcriptPieces: [],
    transcriptStale: false,
  }
  p = applyProjectEdit(p, {
    videoSegments: p.videoSegments.map((s) => ({ ...s, endSeconds: 10 })),
  })
  assert.equal(p.transcriptStale, true)
})

test('ganti VO menandai transkrip lama basi, musik ikut durasi', () => {
  let p = loadVideo(createOneSheetProject(), 'C:/v/a.mp4', 'a.mp4', 10)
  p = setTranscript(p, [{
    id: 's1', start: 1, end: 2, text: 'halo',
    words: [{ word: 'halo', start: 1, end: 2 }],
  }])
  p = loadVoiceOver(p, voLoad())
  assert.equal(p.transcriptStale, true)
  p = loadMusic(p, {
    id: 'm1', trackId: 'jalur-musik', kind: 'musik', sourcePath: 'm.mp3',
    sourceName: 'm.mp3', sourceDuration: 40, startAtSeconds: 0,
    startSeconds: 0, endSeconds: 40, speed: 1, volume: 0.18, text: '',
  })
  near(oneSheetDuration(p), 40)
})

test('penyesuaian video per klip mengubah signature dan dinormalisasi', async () => {
  const { normalizeVideoAdjust } = await import('../src/lib/videoEditorTimeline.ts')
  const adjust = normalizeVideoAdjust({
    scaleXPercent: 80, scaleYPercent: 200, uniformScale: true,
    cropLeftPercent: 45, cropRightPercent: 45, brightness: 500,
  })
  assert.equal(adjust.scaleYPercent, 80)
  assert.equal(adjust.cropLeftPercent + adjust.cropRightPercent, 90)
  assert.equal(adjust.brightness, 100)
  let p = loadVideo(createOneSheetProject(), 'C:/v/a.mp4', 'a.mp4', 12)
  const sig = oneSheetSignature(p)
  p = applyProjectEdit(p, {
    videoSegments: p.videoSegments.map((segment) => ({ ...segment, adjust })),
  })
  assert.notEqual(oneSheetSignature(p), sig)
})

test('cover frame/gambar + teks mengubah signature hasil', () => {
  let p = loadVideo(createOneSheetProject(), 'C:/v/kemei.mp4', 'kemei.mp4', 30)
  assert.equal(p.cover, null)
  const sig = oneSheetSignature(p)
  p = applyProjectEdit(p, {
    cover: {
      source: 'frame', sourcePath: 'C:/v/kemei.mp4', sourceName: 'kemei.mp4',
      frameSeconds: 12.5, text: 'Cukur gampang',
    },
  })
  assert.equal(p.cover.frameSeconds, 12.5)
  assert.notEqual(oneSheetSignature(p), sig)
  const image = applyProjectEdit(p, {
    cover: {
      source: 'image', sourcePath: 'C:/v/cover.jpg', sourceName: 'cover.jpg',
      frameSeconds: 0, text: 'Cukur gampang',
    },
  })
  assert.notEqual(oneSheetSignature(image), oneSheetSignature(p))
})
