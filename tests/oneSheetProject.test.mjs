import assert from 'node:assert/strict'
import test from 'node:test'
import {
  activeCaptionSegment,
  applyProjectEdit,
  captionChunkAtTime,
  captionChunks,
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

// --- Potong/trim/hapus/duplikat audio + caption di timeline ---

import {
  deleteNativeClips,
  deleteVoiceOverClips,
  duplicateCaptionClip,
  duplicateMusicClip,
  duplicateNativeClip,
  duplicateVoiceOverClip,
  splitCaptionAt,
  splitMusicAt,
  splitNativeAt,
  splitVoiceOverAt,
  trimCaptionClip,
  trimMusicClip,
  trimNativeClip,
  trimVoiceOverClip,
  voiceOverTimelineClips,
} from '../src/lib/oneSheetProject.ts'

function projectWithAll() {
  let p = loadVoiceOver(createOneSheetProject(), voLoad())
  // Tanpa buang hening: hasil edit VO = 10 dtk persis, gampang dihitung.
  p = applyProjectEdit(p, {
    voiceOver: {
      ...p.voiceOver,
      silence: { ...p.voiceOver.silence, removeSilence: false },
    },
  })
  p = loadVideo(p, 'C:/v/kemei.mp4', 'kemei.mp4', 30)
  p = loadMusic(p, {
    id: 'm1', trackId: 'jalur-musik', kind: 'musik', sourcePath: 'm.mp3',
    sourceName: 'm.mp3', sourceDuration: 40, startAtSeconds: 0,
    startSeconds: 0, endSeconds: 40, speed: 1, volume: 0.18, text: '',
  })
  p = setTranscript(p, [
    {
      id: 's1', start: 1, end: 3, text: 'halo bro',
      words: [
        { word: 'halo', start: 1, end: 2 },
        { word: 'bro', start: 2, end: 3 },
      ],
    },
    {
      id: 's2', start: 7, end: 8, text: 'kemei',
      words: [{ word: 'kemei', start: 7, end: 8 }],
    },
  ])
  return p
}

test('razor voice over: satu klip jadi dua, suara hasil tidak berubah', () => {
  const p = projectWithAll()
  const before = voiceOverPlan(p.voiceOver).processSegments
  const cut = splitVoiceOverAt(p, 4)
  assert.ok(cut)
  const groups = voiceOverTimelineClips(cut)
  assert.equal(groups.length, 2)
  near(groups[0].endAtSeconds, 4)
  near(groups[1].startAtSeconds, 4)
  near(groups[1].endAtSeconds, 10)
  // Suara sama persis (segmen bersebelahan), cache WAV tetap kena.
  assert.deepEqual(
    voiceOverPlan(cut.voiceOver).processSegments,
    [{ start: 0, end: 4 }, { start: 4, end: 10 }],
  )
  assert.equal(voiceOverSignature(cut), voiceOverSignature(p))
  assert.equal(before.length, 1)
  assert.equal(cut.transcriptStale, false)
  near(cut.transcript[1].words[0].start, 7)
  // Terlalu dekat tepi / di luar klip = null, bukan potong diam-diam.
  assert.equal(splitVoiceOverAt(p, 0.05), null)
  assert.equal(splitVoiceOverAt(p, 20), null)
})

test('hapus klip voice over: caption sesudahnya bergeser rapat', () => {
  let p = projectWithAll()
  p = splitVoiceOverAt(p, 4)
  const firstId = voiceOverTimelineClips(p)[0].id
  p = deleteVoiceOverClips(p, new Set([firstId]))
  const groups = voiceOverTimelineClips(p)
  assert.equal(groups.length, 1)
  near(groups[0].startAtSeconds, 0)
  near(groups[0].endAtSeconds, 6)
  // Kata di bagian terhapus hilang, kata sesudahnya maju 4 dtk.
  assert.equal(p.transcriptStale, false)
  assert.equal(p.transcript.length, 1)
  near(p.transcript[0].words[0].start, 3)
})

test('duplikat + trim voice over: caption ikut terdengar dua kali', () => {
  let p = projectWithAll()
  p = splitVoiceOverAt(p, 4)
  const firstId = voiceOverTimelineClips(p)[0].id
  p = duplicateVoiceOverClip(p, firstId)
  assert.ok(p)
  assert.equal(voiceOverTimelineClips(p).length, 3)
  near(voiceOverPlan(p.voiceOver).editedSeconds, 14)
  // Kata "halo bro" muncul di klip asli dan duplikatnya.
  const halo = p.transcript.flatMap((line) => line.words).filter((w) => w.word === 'halo')
  assert.equal(halo.length, 2)
  // Trim kanan klip pertama 1 dtk: total menyusut, caption tetap aman.
  const trimmed = trimVoiceOverClip(p, firstId, 'right', -1)
  assert.ok(trimmed)
  near(voiceOverPlan(trimmed.voiceOver).editedSeconds, 13)
  assert.equal(trimmed.transcriptStale, false)
})

test('razor/trim/duplikat musik: klip sendiri, caption tidak bergerak', () => {
  let p = projectWithAll()
  p = splitMusicAt(p, 10)
  assert.ok(p)
  assert.equal(p.musicClips.length, 2)
  near(p.musicClips[0].endSeconds, 10)
  near(p.musicClips[1].startAtSeconds, 10)
  near(p.musicClips[1].startSeconds, 10)
  const rightId = p.musicClips[1].id
  p = trimMusicClip(p, rightId, 'left', 2)
  near(p.musicClips[1].startAtSeconds, 12)
  near(p.musicClips[1].startSeconds, 12)
  p = duplicateMusicClip(p, p.musicClips[0].id)
  assert.equal(p.musicClips.length, 3)
  near(p.musicClips[1].startAtSeconds, 10)
  near(p.transcript[1].words[0].start, 7)
})

test('suara bawaan: razor linked, hapus per klip, duplikat lepas', () => {
  let p = projectWithAll()
  p = splitNativeAt(p, 12)
  assert.ok(p)
  assert.equal(p.videoSegments.length, 2)
  const firstId = p.videoSegments[0].id
  const secondId = p.videoSegments[1].id
  // Hapus suara klip pertama saja: video tetap, volume klip itu 0.
  const muted = deleteNativeClips(p, new Set([firstId]))
  assert.equal(muted.videoSegments.length, 2)
  assert.equal(muted.videoSegments[0].volume, 0)
  assert.equal(muted.videoSegments[1].volume, 1)
  assert.equal(muted.nativeAudio.muted, false)
  // Duplikat suara klip kedua: klip lepas di A1 sesudah asalnya.
  const dup = duplicateNativeClip(p, secondId)
  assert.ok(dup)
  assert.equal(dup.videoSegments.length, 2)
  assert.equal(dup.nativeClips.length, 1)
  near(dup.nativeClips[0].startAtSeconds, 30)
  near(dup.nativeClips[0].startSeconds, 12)
  // Klip lepas bisa di-trim dan dibelah sendiri.
  const trimmed = trimNativeClip(dup, dup.nativeClips[0].id, 'right', -6)
  near(trimmed.nativeClips[0].endSeconds, 24)
  const split = splitNativeAt(dup, 36)
  assert.equal(split.nativeClips.length, 2)
  assert.equal(split.videoSegments.length, 2)
})

test('caption: razor membelah kata, trim membuang kata luar, duplikat geser', () => {
  let p = projectWithAll()
  p = splitCaptionAt(p, 2)
  assert.ok(p)
  assert.equal(p.transcript.length, 3)
  assert.equal(p.transcript[0].text, 'halo')
  assert.equal(p.transcript[1].text, 'bro')
  near(p.transcript[1].start, 2)
  const trimmed = trimCaptionClip(p, p.transcript[1].id, 'left', 0.5)
  near(trimmed.transcript[1].start, 2.5)
  near(trimmed.transcript[1].words[0].start, 2.5)
  const dup = duplicateCaptionClip(p, p.transcript[0].id)
  assert.equal(dup.transcript.length, 4)
  near(dup.transcript[1].start, 2)
  near(dup.transcript[1].words[0].start, 2)
})


test('caption per kata: pilihan 1/2/3/4/7 memecah global lintas segmen', () => {
  const words = ['Pakai', 'audio', 'splitter', 'bentukku', '3,5mm', 'ini', 'aja', 'satu', 'sisi', 'buat', 'colokan', 'mikrofon', 'satunya', 'lagi']
  const transcript = [
    {
      id: 's1', start: 0, end: 5, text: words.slice(0, 5).join(' '),
      words: words.slice(0, 5).map((word, i) => ({ word, start: i, end: i + 0.9 })),
    },
    {
      id: 's2', start: 5, end: 14, text: words.slice(5).join(' '),
      words: words.slice(5).map((word, i) => ({ word, start: i + 5, end: i + 5.9 })),
    },
  ]
  const expected = {
    1: words,
    2: ['Pakai audio', 'splitter bentukku', '3,5mm ini', 'aja satu', 'sisi buat', 'colokan mikrofon', 'satunya lagi'],
    3: ['Pakai audio splitter', 'bentukku 3,5mm ini', 'aja satu sisi', 'buat colokan mikrofon', 'satunya lagi'],
    4: ['Pakai audio splitter bentukku', '3,5mm ini aja satu', 'sisi buat colokan mikrofon', 'satunya lagi'],
    7: ['Pakai audio splitter bentukku 3,5mm ini aja', 'satu sisi buat colokan mikrofon satunya lagi'],
  }
  for (const count of [1, 2, 3, 4, 7]) {
    const chunks = captionChunks(transcript, count)
    assert.deepEqual(chunks.map((chunk) => chunk.text), expected[count])
    assert.ok(chunks.every((chunk) => chunk.words.length <= count))
  }
  // Chunk 4 kata kedua melintasi batas segmen s1 -> s2.
  const four = captionChunks(transcript, 4)
  near(four[1].start, 4)
  near(four[1].end, 7.9)
  assert.equal(captionChunkAtTime(four, 5.2).text, '3,5mm ini aja satu')
  assert.equal(captionChunkAtTime(four, 14), null)
})

test('caption per kata: segmen tanpa timing kata disebar proporsional', () => {
  const chunks = captionChunks([
    { id: 's1', start: 2, end: 6, text: 'satu dua tiga empat', words: [] },
  ], 2)
  assert.deepEqual(chunks.map((chunk) => chunk.text), ['satu dua', 'tiga empat'])
  near(chunks[0].start, 2)
  near(chunks[0].end, 4)
  near(chunks[1].start, 4)
  near(chunks[1].end, 6)
})

test('caption style bawaan dan normalisasi aman di atas zona keranjang', () => {
  const p = createOneSheetProject()
  assert.equal(p.captionStyle.wordsPerCaption, 4)
  assert.equal(p.captionStyle.scalePercent, 85)
  assert.equal(p.captionStyle.yPercent, 58)
  const edited = applyProjectEdit(p, {
    captionStyle: {
      ...p.captionStyle,
      wordsPerCaption: 99,
      scalePercent: 999,
      xPercent: -50,
      yPercent: 99,
    },
  })
  assert.equal(edited.captionStyle.wordsPerCaption, 7)
  assert.equal(edited.captionStyle.scalePercent, 140)
  assert.equal(edited.captionStyle.xPercent, 20)
  assert.equal(edited.captionStyle.yPercent, 62)
})
