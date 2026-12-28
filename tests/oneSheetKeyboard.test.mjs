import assert from 'node:assert/strict'
import test from 'node:test'
import {
  ONE_SHEET_FRAME_SECONDS,
  ONE_SHEET_SHUTTLE_SECONDS,
  resolveOneSheetTimelineKey,
} from '../src/lib/oneSheetKeyboard.ts'

const key = (k, extra = {}) => resolveOneSheetTimelineKey({ key: k, ...extra }, false)

test('transport: Spasi/K putar-jeda, J/L mundur-maju, Home/End', () => {
  assert.equal(key(' '), 'toggle-play')
  assert.equal(key('k'), 'toggle-play')
  assert.equal(key('K', { shiftKey: true }), 'toggle-play')
  assert.equal(key('j'), 'seek-back-5')
  assert.equal(key('l'), 'seek-forward-5')
  assert.equal(key('Home'), 'seek-start')
  assert.equal(key('End'), 'seek-end')
  assert.equal(ONE_SHEET_SHUTTLE_SECONDS, 5)
})

test('panah satu frame, Shift+panah satu detik', () => {
  assert.equal(key('ArrowLeft'), 'frame-back')
  assert.equal(key('ArrowRight'), 'frame-forward')
  assert.equal(key('ArrowLeft', { shiftKey: true }), 'second-back')
  assert.equal(key('ArrowRight', { shiftKey: true }), 'second-forward')
  assert.ok(Math.abs(ONE_SHEET_FRAME_SECONDS - 1 / 30) < 1e-9)
})

test('edit: S/C potong, Delete hapus, Ctrl+D/Z/Y, zoom +/-, 0 pas layar', () => {
  assert.equal(key('s'), 'cut')
  assert.equal(key('C', { shiftKey: true }), 'cut')
  assert.equal(key('Delete'), 'delete')
  assert.equal(key('Backspace'), 'delete')
  assert.equal(key('d', { ctrlKey: true }), 'duplicate')
  assert.equal(key('z', { ctrlKey: true }), 'undo')
  assert.equal(key('y', { ctrlKey: true }), 'redo')
  assert.equal(key('Z', { ctrlKey: true, shiftKey: true }), 'redo')
  assert.equal(key('z', { metaKey: true }), 'undo')
  assert.equal(key('+', { shiftKey: true }), 'zoom-in')
  assert.equal(key('='), 'zoom-in')
  assert.equal(key('-'), 'zoom-out')
  assert.equal(key('_', { shiftKey: true }), 'zoom-out')
  assert.equal(key('0'), 'fit')
})

test('mengetik tidak diganggu: semua shortcut mati saat isTyping', () => {
  for (const k of [' ', 'k', 'j', 'l', 's', 'c', 'Delete', 'ArrowLeft', 'Home', '+', '0']) {
    assert.equal(resolveOneSheetTimelineKey({ key: k }, true), null, k)
  }
  assert.equal(
    resolveOneSheetTimelineKey({ key: 'z', ctrlKey: true }, true),
    null,
  )
})

test('kombinasi sistem dibiarkan: Ctrl+S/C, Alt, tombol lain', () => {
  assert.equal(key('s', { ctrlKey: true }), null)
  assert.equal(key('c', { ctrlKey: true }), null)
  assert.equal(key('k', { altKey: true }), null)
  assert.equal(key('a'), null)
  assert.equal(key('Enter'), null)
  assert.equal(key('ArrowUp'), null)
})

test('tombol ditahan: Spasi/S tidak beruntun, panah/J/L/zoom boleh', () => {
  assert.equal(key(' ', { repeat: true }), null)
  assert.equal(key('s', { repeat: true }), null)
  assert.equal(key('Delete', { repeat: true }), null)
  assert.equal(key('ArrowRight', { repeat: true }), 'frame-forward')
  assert.equal(key('l', { repeat: true }), 'seek-forward-5')
  assert.equal(key('+', { repeat: true }), 'zoom-in')
})
