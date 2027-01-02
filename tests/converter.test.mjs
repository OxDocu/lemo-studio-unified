import assert from 'node:assert/strict'
import test from 'node:test'
import { BATCH_TARGET_OPTIONS, DEFAULT_QUALITY, QUALITY_OPTIONS, outputExtensionOf, planBatch, suggestedOutputPath, targetFormatLabel } from '../src/lib/converter.ts'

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

test('video bisa ambil suara jadi WAV 16/24-bit dan MP3, labelnya jelas', () => {
  for (const source of ['hujan1.mp4', 'klip.mov', 'klip.webm', 'klip.mkv', 'klip.avi']) {
    for (const target of ['wav16', 'wav24']) {
      const wav = planBatch([`G:\\Project_hujan\\${source}`], target, 'G:\\Project_hujan\\Audio_hujan')
      assert.equal(wav[0].skipReason, '', `${source} ${target}`)
      assert.equal(wav[0].targetFormat, target)
      assert.match(wav[0].outputPath, /\.wav$/, `${source} ${target}`)
    }
    const mp3 = planBatch([source], 'mp3', '')
    assert.equal(mp3[0].skipReason, '', source)
  }
  assert.match(BATCH_TARGET_OPTIONS.find((o) => o.value === 'wav16').label, /WAV 16-bit \(ambil suara video/)
  assert.match(BATCH_TARGET_OPTIONS.find((o) => o.value === 'wav24').label, /WAV 24-bit \(ambil suara video/)
  assert.match(BATCH_TARGET_OPTIONS.find((o) => o.value === 'mp3').label, /ambil suara video/)
  assert.equal(outputExtensionOf('wav16'), 'wav')
  assert.equal(outputExtensionOf('wav24'), 'wav')
  assert.equal(targetFormatLabel('wav16'), 'WAV 16-bit')
  assert.equal(targetFormatLabel('wav24'), 'WAV 24-bit')
  assert.equal(suggestedOutputPath('hujan1.mp4', 'wav16'), 'hujan1.wav')
  // Audio WAV lama bisa diubah bit depth-nya tanpa menimpa file asli.
  const rebit = planBatch(['G:\\Project_hujan\\hujan1.wav'], 'wav16', '')
  assert.equal(rebit[0].skipReason, '')
  assert.equal(rebit[0].outputPath, 'G:\\Project_hujan\\hujan1-hasil.wav')
})
