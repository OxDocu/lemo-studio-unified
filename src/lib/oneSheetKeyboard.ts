/**
 * Pemetaan keyboard timeline Kerja Satu Lembar (murni, tanpa DOM).
 *
 * Standar editor yang dikenal pengguna:
 * - Spasi / K: putar-jeda
 * - J / L: mundur / maju 5 detik
 * - Panah kiri/kanan: satu frame (1/30 dtk); Shift+panah: 1 detik
 * - Home / End: ke awal / ke akhir
 * - S / C: potong di playhead; Delete: hapus klip terpilih
 * - Ctrl+D duplikat, Ctrl+Z urungkan, Ctrl+Y / Ctrl+Shift+Z ulangi
 * - + / - zoom timeline, 0 pas layar
 *
 * Saat pengguna mengetik (input/textarea/select/contentEditable),
 * tidak ada shortcut yang jalan. Tombol dengan Ctrl/Meta/Alt selain
 * kombinasi di atas juga dibiarkan untuk aplikasi/sistem.
 */

export type OneSheetTimelineKeyAction =
  | 'toggle-play'
  | 'seek-back-5'
  | 'seek-forward-5'
  | 'frame-back'
  | 'frame-forward'
  | 'second-back'
  | 'second-forward'
  | 'seek-start'
  | 'seek-end'
  | 'cut'
  | 'delete'
  | 'duplicate'
  | 'undo'
  | 'redo'
  | 'zoom-in'
  | 'zoom-out'
  | 'fit'

export interface OneSheetTimelineKeyEvent {
  key: string
  ctrlKey?: boolean
  metaKey?: boolean
  altKey?: boolean
  shiftKey?: boolean
  repeat?: boolean
}

/** Satu frame pada 30fps (fps render final Lemo). */
export const ONE_SHEET_FRAME_SECONDS = 1 / 30

/** Langkah J/L dalam detik. */
export const ONE_SHEET_SHUTTLE_SECONDS = 5

// Aksi yang tidak boleh beruntun saat tombol ditahan (keydown repeat):
// menahan Spasi tidak boleh putar-jeda berkedip, menahan S tidak boleh
// memotong berkali-kali di titik yang sama.
const NO_REPEAT: ReadonlySet<OneSheetTimelineKeyAction> = new Set([
  'toggle-play',
  'seek-start',
  'seek-end',
  'cut',
  'delete',
  'duplicate',
  'undo',
  'redo',
  'fit',
])

export function resolveOneSheetTimelineKey(
  event: OneSheetTimelineKeyEvent,
  isTyping: boolean,
): OneSheetTimelineKeyAction | null {
  if (isTyping) return null
  const key = event.key
  const lower = key.toLowerCase()
  const mod = Boolean(event.ctrlKey || event.metaKey)

  let action: OneSheetTimelineKeyAction | null = null
  if (mod) {
    if (event.altKey) return null
    if (lower === 'z') action = event.shiftKey ? 'redo' : 'undo'
    else if (lower === 'y') action = 'redo'
    else if (lower === 'd') action = 'duplicate'
    else return null
  } else if (event.altKey) {
    return null
  } else if (key === ' ' || key === 'Spacebar' || lower === 'k') {
    action = 'toggle-play'
  } else if (lower === 'j') {
    action = 'seek-back-5'
  } else if (lower === 'l') {
    action = 'seek-forward-5'
  } else if (key === 'ArrowLeft') {
    action = event.shiftKey ? 'second-back' : 'frame-back'
  } else if (key === 'ArrowRight') {
    action = event.shiftKey ? 'second-forward' : 'frame-forward'
  } else if (key === 'Home') {
    action = 'seek-start'
  } else if (key === 'End') {
    action = 'seek-end'
  } else if (lower === 's' || lower === 'c') {
    action = 'cut'
  } else if (key === 'Delete' || key === 'Backspace') {
    action = 'delete'
  } else if (key === '+' || key === '=') {
    action = 'zoom-in'
  } else if (key === '-' || key === '_') {
    action = 'zoom-out'
  } else if (key === '0') {
    action = 'fit'
  }

  if (action && event.repeat && NO_REPEAT.has(action)) return null
  return action
}
