import assert from 'node:assert/strict'
import test from 'node:test'
import {
  peakRangeMax,
  waveformBarsFromSegments,
  waveformBarsSlice,
} from '../src/lib/waveform.ts'

// Peaks 10 detik, 100 ember (0,1 dtk/ember): puncak tunggal di 5,0 dtk.
const peaks = Array.from({ length: 100 }, (_, i) => (i === 50 ? 1 : 0.1))

test('batang = puncak maks rentang, bukan sampel titik', () => {
  const bars = waveformBarsSlice(peaks, 10, 0, 10, 10)
  assert.equal(bars.length, 10)
  assert.equal(bars[5], 1) // rentang 5-6 dtk memuat puncak
  assert.equal(bars[4], 0.1)
  assert.equal(peakRangeMax(peaks, 10, 5.0, 5.1), 1)
  assert.equal(peakRangeMax(peaks, 10, 0, 5.0), 0.1)
})

test('trim: potongan 4-6 dtk puncak di tengah persis', () => {
  const bars = waveformBarsSlice(peaks, 10, 4, 6, 20)
  assert.equal(bars[10], 1)
  assert.equal(bars.filter((b) => b === 1).length, 1)
})

test('buang hening: segmen hasil edit selaras detik asli', () => {
  // Simpan 0-4 dan 6-10 (hening 4-6 dibuang): hasil 8 dtk, puncak
  // di 5 dtk ikut terbuang, waveform hasil tidak boleh memuatnya.
  const bars = waveformBarsFromSegments(
    peaks, 10, [{ start: 0, end: 4 }, { start: 6, end: 10 }], 80,
  )
  assert.equal(Math.max(...bars), 0.1)
  // Simpan 4-6 saja: puncak tepat di tengah hasil.
  const mid = waveformBarsFromSegments(peaks, 10, [{ start: 4, end: 6 }], 20)
  assert.equal(mid[10], 1)
})

test('klip manual: gain dan hening buatan dihormati', () => {
  const bars = waveformBarsFromSegments(
    peaks, 10,
    [{ start: 5, end: 6, gain: 0.5 }, { start: 0, end: 1, silence: true }],
    20,
  )
  assert.equal(bars[0], 0.5)
  assert.equal(bars[19], 0)
})

import { waveformFilledPath } from '../src/lib/waveform.ts'

test('gelombang isi penuh: amplop mengikuti puncak persis, cermin atas-bawah', () => {
  const d = waveformFilledPath([0, 1, 0.5], 1000, 100)
  // Puncak 1 di tengah mencapai tepi atas (y=2) dan bawah (y=98).
  assert.match(d, /L500\.0,2\.0/)
  assert.match(d, /L500\.0,98\.0/)
  // Hening tetap garis tipis di tengah, bukan hilang.
  assert.match(d, /^M0\.0,48\.1/)
  assert.ok(d.endsWith('Z'))
  assert.equal(waveformFilledPath([]), '')
})

import { waveformMirrorPath, waveformRmsPeaks } from '../src/lib/waveform.ts'

test('garis cermin dan RMS+peak dari puncak yang sama', () => {
  const mirror = waveformMirrorPath([0, 1, 0.5], 1000, 100)
  assert.equal((mirror.match(/M/g) ?? []).length, 2) // atas + bawah
  assert.match(mirror, /L500\.0,2\.0/)
  assert.match(mirror, /L500\.0,98\.0/)
  const rms = waveformRmsPeaks([1, 1, 1, 1, 1])
  assert.ok(rms.every((v) => v > 0.5 && v < 1)) // energi di bawah puncak
  assert.deepEqual(waveformRmsPeaks([]), [])
})

import { AUDACITY_DB_TICKS } from '../src/lib/waveform.ts'

test('skala dB Audacity di posisi amplitudo linear yang benar', () => {
  assert.deepEqual(AUDACITY_DB_TICKS.map((t) => t.db), [0, -6, -12])
  assert.equal(AUDACITY_DB_TICKS[0].amp, 1)
  assert.ok(Math.abs(AUDACITY_DB_TICKS[1].amp - 0.501) < 0.001)
  assert.ok(Math.abs(AUDACITY_DB_TICKS[2].amp - 0.251) < 0.001)
})
