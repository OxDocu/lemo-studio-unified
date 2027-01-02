import assert from 'node:assert/strict'
import test from 'node:test'
import { BATCH_TARGET_OPTIONS, DEFAULT_QUALITY, QUALITY_OPTIONS, planBatch } from '../src/lib/converter.ts'

test('kualitas bawaan tinggi agar MOV ke MP4 tidak turun kelihatan', () => {
  assert.equal(DEFAULT_QUALITY, 'tinggi')
  assert.match(QUALITY_OPTIONS[0].hint, /CRF 16/)
})

test('batch MOV jadi MP4 di folder asal', () => {
  const items = planBatch([
    'F:\\bahan\\clara.MOV',
    'F:\\bahan\\leona.mov',
    'F:\\bahan\\sudah.mp4',
  ], 'otomatis', '')
  assert.equal(items[0].outputPath, 'F:\\bahan\\clara.mp4')
  assert.equal(items[1].outputPath, 'F:\\bahan\\leona.mp4')
  assert.match(items[2].skipReason, /Sudah \.mp4/)
})

test('batch ke folder hasil, nama bentrok diberi -hasil, dedupe input', () => {
  const items = planBatch([
    '/video/a/clip.mov',
    '/video/b/clip.mov',
    '/video/a/clip.mov',
  ], 'mp4', '/hasil')
  assert.equal(items.length, 2)
  assert.equal(items[0].outputPath, '/hasil/clip.mp4')
  assert.equal(items[1].outputPath, '/hasil/clip-hasil.mp4')
})

test('batch campuran otomatis dan pasangan tidak cocok dilewati', () => {
  const items = planBatch(['suara.aac', 'foto.png', 'klip.mkv', 'aneh.xyz'], 'otomatis', '')
  assert.deepEqual(items.map((i) => i.targetFormat), ['mp3', 'jpg', 'mp4', ''])
  assert.match(items[3].skipReason, /belum didukung/)
  const wrong = planBatch(['suara.mp3'], 'mp4', '')
  assert.match(wrong[0].skipReason, /tidak bisa jadi/)
})

test('video bisa ambil suara jadi WAV dan MP3, labelnya jelas', () => {
  for (const source of ['hujan1.mp4', 'klip.mov', 'klip.webm', 'klip.mkv', 'klip.avi']) {
    const wav = planBatch([`G:\\Project_hujan\\${source}`], 'wav', 'G:\\Project_hujan\\Audio_hujan')
    assert.equal(wav[0].skipReason, '', source)
    assert.match(wav[0].outputPath, /\.wav$/, source)
    const mp3 = planBatch([source], 'mp3', '')
    assert.equal(mp3[0].skipReason, '', source)
  }
  assert.match(BATCH_TARGET_OPTIONS.find((o) => o.value === 'wav').label, /ambil suara video/)
  assert.match(BATCH_TARGET_OPTIONS.find((o) => o.value === 'mp3').label, /ambil suara video/)
})
