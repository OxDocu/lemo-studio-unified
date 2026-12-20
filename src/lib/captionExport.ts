// Ekspor caption murni (tanpa Tauri): segmen transkrip -> words JSON untuk
// renderer ASS backend, dan -> file .srt standar untuk dipakai di tempat lain.

import { remapSegmentWords, type TranscriptSegment } from './transcript.ts'

export interface CaptionWordJson {
  text: string
  start_ms: number
  end_ms: number
}

function cleanSegments(segments: TranscriptSegment[]): TranscriptSegment[] {
  return [...segments]
    .filter((segment) => segment.text.trim().length > 0)
    .sort((a, b) => a.start - b.start || a.end - b.end)
}

/**
 * Words JSON sesuai format renderer caption: array
 * `{ text, start_ms, end_ms }`. Timing kata asli dipertahankan; segmen
 * tanpa timing kata (ditambah manual) katanya disebar proporsional di
 * rentang segmennya. Waktu negatif dijepit ke 0 dan tiap kata dijamin
 * berakhir setelah mulai.
 */
export function segmentsToWordsJson(segments: TranscriptSegment[]): string {
  const words: CaptionWordJson[] = []
  for (const segment of cleanSegments(segments)) {
    const timed =
      segment.words.length > 0
        ? [...segment.words].sort((a, b) => a.start - b.start)
        : remapSegmentWords(segment, segment.text.trim())
    for (const word of timed) {
      const text = word.word.trim()
      if (!text) continue
      const startMs = Math.max(0, Math.round(word.start * 1000))
      const endMs = Math.max(startMs + 10, Math.round(word.end * 1000))
      words.push({ text, start_ms: startMs, end_ms: endMs })
    }
  }
  words.sort((a, b) => a.start_ms - b.start_ms || a.end_ms - b.end_ms)
  return JSON.stringify(words)
}

function formatSrtTimestamp(seconds: number): string {
  const totalMs = Math.max(0, Math.round(seconds * 1000))
  const ms = totalMs % 1000
  const totalSeconds = Math.floor(totalMs / 1000)
  const s = totalSeconds % 60
  const m = Math.floor(totalSeconds / 60) % 60
  const h = Math.floor(totalSeconds / 3600)
  const pad = (value: number, length = 2) => String(value).padStart(length, '0')
  return `${pad(h)}:${pad(m)}:${pad(s)},${pad(ms, 3)}`
}

/**
 * File .srt standar: nomor urut, `HH:MM:SS,mmm --> HH:MM:SS,mmm`, teks
 * segmen, baris kosong. Segmen kosong dilewati; akhir yang tidak setelah
 * awal digeser 100ms agar tetap valid.
 */
export function segmentsToSrt(segments: TranscriptSegment[]): string {
  const blocks = cleanSegments(segments).map((segment, index) => {
    const start = Math.max(0, segment.start)
    const end = segment.end > start ? segment.end : start + 0.1
    const text = segment.text.trim().replace(/\s+/g, ' ')
    return `${index + 1}\n${formatSrtTimestamp(start)} --> ${formatSrtTimestamp(end)}\n${text}`
  })
  return blocks.length > 0 ? `${blocks.join('\n\n')}\n` : ''
}
