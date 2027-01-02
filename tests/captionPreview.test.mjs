import assert from 'node:assert/strict'
import test from 'node:test'
import {
  boxPulseScale,
  boxSweepProgress,
  boxTrailOpacity,
  captionAnimTransform,
  captionIntroMs,
  presetPopScale,
} from '../src/lib/captionPreview.ts'

test('pop pratinjau sama dengan tag ASS: 40% -> 112% -> 100%', () => {
  const duration = 1200
  const intro = captionIntroMs(duration)
  assert.equal(intro, 540)
  assert.equal(captionAnimTransform('pop', 0, duration).scale, 0.4)
  const up = (intro * 9) / 16
  assert.ok(Math.abs(captionAnimTransform('pop', up, duration).scale - 1.12) < 0.01)
  assert.equal(captionAnimTransform('pop', intro, duration).scale, 1)
  assert.equal(captionAnimTransform('pop', duration, duration).scale, 1)
})

test('zoom-in dan fade mulai transparan, selesai penuh', () => {
  assert.equal(captionAnimTransform('zoom-in', 0, 1000).opacity, 0)
  assert.equal(captionAnimTransform('zoom-in', 450, 1000).opacity, 1)
  assert.equal(captionAnimTransform('fade', 0, 1000).opacity, 0)
  assert.equal(captionAnimTransform('fade', 450, 1000).opacity, 1)
})

test('geser pratinjau kembali ke posisi jangkar sesudah intro', () => {
  assert.ok(captionAnimTransform('slide-up', 0, 1000).translateYCqw > 14)
  assert.equal(captionAnimTransform('slide-up', 450, 1000).translateYCqw, 0)
  assert.equal(captionAnimTransform('slide-left', 0, 1000).translateXCqw, -25)
  assert.equal(captionAnimTransform('drop-down', 450, 1000).translateYCqw, 0)
})

test('tanpa animasi transform identitas', () => {
  assert.deepEqual(captionAnimTransform(null, 100, 1000), {
    scale: 1,
    opacity: 1,
    translateXCqw: 0,
    translateYCqw: 0,
    rotateDeg: 0,
    underline: 0,
  })
})

test('pop bawaan preset kata-per-kata 85% -> 108% -> 100%', () => {
  assert.equal(presetPopScale(0, 500), 0.85)
  assert.ok(Math.abs(presetPopScale(90, 500) - 1.08) < 0.01)
  assert.equal(presetPopScale(160, 500), 1)
})

test('sapuan kotak dan denyut sama dengan render ASS', () => {
  assert.equal(boxSweepProgress('sapuan-masuk', 0, 1200), 0)
  assert.equal(boxSweepProgress('sapuan-masuk', 540, 1200), 1)
  assert.equal(boxSweepProgress('kotak-memanjang', 780, 1200), 1)
  assert.deepEqual(boxPulseScale(0, 2000), { x: 1, y: 1 })
  const peak = boxPulseScale(230, 2000)
  assert.ok(Math.abs(peak.x - 1.07) < 0.001)
  assert.ok(Math.abs(peak.y - 1.12) < 0.001)
})

test('jejak sorotan memudar dari alpha ASS 0x70', () => {
  assert.ok(Math.abs(boxTrailOpacity(0, 800) - (1 - 0x70 / 255)) < 0.001)
  assert.equal(boxTrailOpacity(280, 800), 0)
})
