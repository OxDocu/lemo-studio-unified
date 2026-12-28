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
