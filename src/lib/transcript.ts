// Pure helpers for the transcript-first Clipper flow: word diff for AI
// correction review and remapping corrected segment text onto the
// original word timings (timestamps never move).

export interface TranscriptWord {
  word: string
  start: number
  end: number
  probability?: number
}

export interface TranscriptSegment {
  id: string
  start: number
  end: number
  text: string
  words: TranscriptWord[]
}

export type DiffPart = { text: string; kind: 'same' | 'removed' | 'added' }

function tokens(text: string): string[] {
  return text.split(/\s+/).filter(Boolean)
}

/** Word-level LCS diff: removed words from `before`, added from `after`. */
export function diffWords(before: string, after: string): DiffPart[] {
  const a = tokens(before)
  const b = tokens(after)
  const m = a.length
  const n = b.length
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0))
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      dp[i][j] =
        a[i].toLowerCase() === b[j].toLowerCase()
          ? dp[i + 1][j + 1] + 1
          : Math.max(dp[i + 1][j], dp[i][j + 1])
    }
  }
  const parts: DiffPart[] = []
  let i = 0
  let j = 0
  const push = (text: string, kind: DiffPart['kind']) => {
    const last = parts[parts.length - 1]
    if (last && last.kind === kind) last.text += ` ${text}`
    else parts.push({ text, kind })
  }
  while (i < m && j < n) {
    if (a[i].toLowerCase() === b[j].toLowerCase()) {
      push(b[j], 'same')
      i++
      j++
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      push(a[i], 'removed')
      i++
    } else {
      push(b[j], 'added')
      j++
    }
  }
  while (i < m) push(a[i++], 'removed')
  while (j < n) push(b[j++], 'added')
  return parts
}

/**
 * Put corrected segment text back onto word timings. Same word count:
 * keep each original timing. Different count (words merged/split):
 * spread the corrected words proportionally across the segment span.
 */
export function remapSegmentWords(segment: TranscriptSegment, correctedText: string): TranscriptWord[] {
  const words = tokens(correctedText)
  if (words.length === 0) return []
  if (words.length === segment.words.length) {
    return words.map((word, i) => ({ ...segment.words[i], word }))
  }
  const start = segment.words[0]?.start ?? segment.start
  const end = segment.words[segment.words.length - 1]?.end ?? segment.end
  const span = Math.max(0.01, end - start)
  const totalChars = words.reduce((sum, w) => sum + w.length, 0) || 1
  let cursor = start
  return words.map((word) => {
    const dur = (span * word.length) / totalChars
    const row = { word, start: cursor, end: Math.min(end, cursor + dur) }
    cursor += dur
    return row
  })
}

export function withCorrectedText(segment: TranscriptSegment, text: string): TranscriptSegment {
  return { ...segment, text, words: remapSegmentWords(segment, text) }
}

export function formatTimestamp(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  const mm = String(Math.floor(s / 60)).padStart(2, '0')
  const ss = String(s % 60).padStart(2, '0')
  return `${mm}:${ss}`
}


export interface TranscriptTextCorrection {
  segmentId: string
  correctedText: string
}

/**
 * Terapkan koreksi AI tanpa menggeser waktu: id/start/end segmen tetap,
 * dan batas waktu kata hanya memakai batas kata Whisper asli. Kata hasil
 * koreksi yang jumlahnya beda digabung ke slot waktu asli terdekat,
 * bukan diberi timestamp baru.
 */
export function applyTranscriptCorrectionsPreservingTimes(
  segments: TranscriptSegment[],
  corrections: TranscriptTextCorrection[],
): TranscriptSegment[] {
  const byId = new Map(corrections.map((c) => [c.segmentId, c.correctedText.trim()]))
  return segments.map((segment) => {
    const correctedText = byId.get(segment.id)
    if (!correctedText || correctedText === segment.text.trim()) return segment
    const words = tokens(correctedText)
    if (!words.length || !segment.words.length) {
      return { ...segment, text: correctedText, words: segment.words }
    }
    let remapped: TranscriptWord[]
    if (words.length >= segment.words.length) {
      remapped = segment.words.map((slot, i) => ({
        ...slot,
        word: i < segment.words.length - 1 ? words[i] : words.slice(i).join(' '),
      }))
    } else {
      remapped = words.map((word, i) => {
        const firstSlot = Math.floor((i * segment.words.length) / words.length)
        const lastSlot = Math.floor(((i + 1) * segment.words.length) / words.length) - 1
        return {
          ...segment.words[firstSlot],
          word,
          start: segment.words[firstSlot].start,
          end: segment.words[Math.max(firstSlot, lastSlot)].end,
        }
      })
    }
    return { ...segment, text: correctedText, words: remapped }
  })
}
