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

// --- Ekspor / impor transkrip Campaign Clipper -----------------------------
// Alur manual: ekspor semua transkrip (JSON/TXT) -> koreksi teksnya di luar
// app (mis. dibenerin Muse) -> impor lagi. Impor HANYA mengambil teks
// koreksi; waktu segmen/kata yang sudah ada di app tidak pernah digeser,
// walau file impornya ikut mengubah angka waktunya.

export interface CampaignTranscriptFile {
  sourcePath: string
  sourceName: string
  segments: TranscriptSegment[]
}

export interface CampaignTranscriptExport {
  format: 'lemo-campaign-transcripts'
  version: 1
  exportedAt: string
  campaign: { name: string; hashtags: string; tag: string }
  instructions: string
  files: CampaignTranscriptFile[]
}

const transferInstructions =
  'Koreksi hanya teks transkripnya. Jangan ubah sourcePath, sourceName, id segmen, ' +
  'penanda === FILE === / Path: / [waktu] [id:...], dan jangan hapus segmen. ' +
  'Waktu boleh dibiarkan apa adanya: saat impor, Lemo memakai waktu asli di app.'

export function buildCampaignTranscriptExport(input: {
  campaignName: string
  hashtags: string
  tag: string
  sourceFiles: string[]
  transcripts: Record<string, TranscriptSegment[]>
  exportedAt?: string
}): CampaignTranscriptExport {
  const files = input.sourceFiles
    .filter((path) => input.transcripts[path]?.length)
    .map((path) => ({
      sourcePath: path,
      sourceName: path.split(/[\\/]/).pop() ?? path,
      segments: input.transcripts[path],
    }))
  return {
    format: 'lemo-campaign-transcripts',
    version: 1,
    exportedAt: input.exportedAt ?? new Date().toISOString(),
    campaign: { name: input.campaignName, hashtags: input.hashtags, tag: input.tag },
    instructions: transferInstructions,
    files,
  }
}

function formatTimestampMs(seconds: number): string {
  const totalMs = Math.max(0, Math.round(seconds * 1000))
  const mm = String(Math.floor(totalMs / 60000)).padStart(2, '0')
  const ss = String(Math.floor((totalMs % 60000) / 1000)).padStart(2, '0')
  const ms = String(totalMs % 1000).padStart(3, '0')
  return `${mm}:${ss}.${ms}`
}

function parseTimestampMs(value: string): number {
  const match = value.trim().match(/^(?:(\d+):)?(\d{1,2}):(\d{2})(?:[.,](\d{1,3}))?$/)
  if (!match) return Number.NaN
  const [, hh, mm, ss, ms] = match
  return Number(hh ?? 0) * 3600 + Number(mm) * 60 + Number(ss) + Number((ms ?? '0').padEnd(3, '0')) / 1000
}

export function campaignTranscriptsToText(data: CampaignTranscriptExport): string {
  const lines = [
    `Transkrip Campaign Clipper — ${data.campaign.name || 'campaign'}`,
    `Hashtag wajib: ${data.campaign.hashtags}`,
    `Tag wajib: ${data.campaign.tag}`,
    `Diekspor: ${data.exportedAt}`,
    '',
    `Petunjuk: ${data.instructions}`,
    '',
  ]
  for (const file of data.files) {
    lines.push(`=== FILE: ${file.sourceName} ===`)
    lines.push(`Path: ${file.sourcePath}`)
    for (const segment of file.segments) {
      const text = segment.text.replace(/\s+/g, ' ').trim()
      lines.push(`[${formatTimestampMs(segment.start)} --> ${formatTimestampMs(segment.end)}] [id:${segment.id}] ${text}`)
    }
    lines.push('')
  }
  return lines.join('\n')
}

function asSegment(raw: unknown, index: number): TranscriptSegment | null {
  if (!raw || typeof raw !== 'object') return null
  const row = raw as Record<string, unknown>
  const text = typeof row.text === 'string' ? row.text : typeof row.correctedText === 'string' ? row.correctedText : ''
  if (!text.trim()) return null
  const start = Number(row.start)
  const end = Number(row.end)
  const words = Array.isArray(row.words)
    ? row.words.flatMap((word) => {
        if (!word || typeof word !== 'object') return []
        const w = word as Record<string, unknown>
        const wordText = typeof w.word === 'string' ? w.word : ''
        const wordStart = Number(w.start)
        const wordEnd = Number(w.end)
        return wordText && Number.isFinite(wordStart) && Number.isFinite(wordEnd)
          ? [{ word: wordText, start: wordStart, end: wordEnd }]
          : []
      })
    : []
  return {
    id: typeof row.id === 'string' && row.id ? row.id : typeof row.segmentId === 'string' && row.segmentId ? row.segmentId : `impor-${index + 1}`,
    start: Number.isFinite(start) ? start : 0,
    end: Number.isFinite(end) ? end : (Number.isFinite(start) ? start : 0),
    text: text.trim(),
    words,
  }
}

function asFile(raw: unknown): CampaignTranscriptFile | null {
  if (!raw || typeof raw !== 'object') return null
  const row = raw as Record<string, unknown>
  const sourcePath = typeof row.sourcePath === 'string' ? row.sourcePath : typeof row.path === 'string' ? row.path : ''
  const sourceName = typeof row.sourceName === 'string' && row.sourceName
    ? row.sourceName
    : sourcePath.split(/[\\/]/).pop() ?? ''
  const rawSegments = Array.isArray(row.segments) ? row.segments : []
  const segments = rawSegments.flatMap((segment, i) => {
    const parsed = asSegment(segment, i)
    return parsed ? [parsed] : []
  })
  if (!sourcePath && !sourceName) return null
  return { sourcePath, sourceName, segments }
}

/** Baca file impor JSON (format ekspor Lemo / variasi umum) atau TXT ekspor Lemo. */
export function parseCampaignTranscriptImport(content: string): CampaignTranscriptFile[] {
  const trimmed = content.trim()
  if (!trimmed) throw new Error('File impor kosong.')
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    let parsed: unknown
    try {
      parsed = JSON.parse(trimmed)
    } catch {
      throw new Error('File JSON tidak valid. Ekspor ulang dari Lemo, koreksi teksnya saja, lalu impor lagi.')
    }
    const rows: unknown[] = Array.isArray(parsed)
      ? parsed
      : Array.isArray((parsed as Record<string, unknown>).files)
        ? (parsed as Record<string, unknown>).files as unknown[]
        : (parsed as Record<string, unknown>).transcripts && typeof (parsed as Record<string, unknown>).transcripts === 'object'
          ? Object.entries((parsed as Record<string, unknown>).transcripts as Record<string, unknown>)
              .map(([sourcePath, segments]) => ({ sourcePath, segments }))
          : []
    const files = rows.flatMap((row) => {
      const file = asFile(row)
      return file && file.segments.length ? [file] : []
    })
    if (!files.length) throw new Error('JSON tidak berisi transkrip file apa pun. Pakai file hasil Ekspor transkrip JSON dari Lemo.')
    return files
  }
  const files: CampaignTranscriptFile[] = []
  let current: CampaignTranscriptFile | null = null
  for (const line of content.split(/\r?\n/)) {
    const fileMatch = line.match(/^===\s*FILE:\s*(.+?)\s*===\s*$/)
    if (fileMatch) {
      current = { sourcePath: '', sourceName: fileMatch[1].trim(), segments: [] }
      files.push(current)
      continue
    }
    if (!current) continue
    const pathMatch = line.match(/^Path:\s*(.+)$/)
    if (pathMatch) {
      current.sourcePath = pathMatch[1].trim()
      continue
    }
    const segmentMatch = line.match(/^\[([^\]]+?)\s*-->\s*([^\]]+?)\]\s*(?:\[id:([^\]]+)\]\s*)?(.*)$/)
    if (segmentMatch && segmentMatch[4].trim()) {
      current.segments.push({
        id: segmentMatch[3]?.trim() || `impor-${current.segments.length + 1}`,
        start: parseTimestampMs(segmentMatch[1]) || 0,
        end: parseTimestampMs(segmentMatch[2]) || 0,
        text: segmentMatch[4].trim(),
        words: [],
      })
    }
  }
  const usable = files.filter((file) => file.segments.length)
  if (!usable.length) {
    throw new Error('TXT tidak terbaca. Pakai file hasil Ekspor transkrip TXT dari Lemo dan jangan ubah penanda === FILE ===, Path:, dan [waktu] [id:...].')
  }
  return usable
}

export interface ImportedTranscriptResult {
  transcripts: Record<string, TranscriptSegment[]>
  matched: { path: string; changedSegments: number; segments: TranscriptSegment[] }[]
  unmatched: string[]
}

/**
 * Terapkan transkrip impor ke transkrip yang ada. File dicocokkan dari
 * sourcePath persis, atau sourceName bila unik. Segmen dicocokkan dari id,
 * lalu urutan (bila jumlah sama), lalu waktu mulai terdekat. Teks koreksi
 * ditempel ke waktu segmen/kata asli — waktu dari file impor diabaikan
 * bila transkripnya sudah ada di app.
 */
export function applyImportedTranscripts(
  existing: Record<string, TranscriptSegment[]>,
  imported: CampaignTranscriptFile[],
  sourceFiles: string[] = [],
): ImportedTranscriptResult {
  const transcripts = { ...existing }
  const knownPaths = [...new Set([...sourceFiles, ...Object.keys(existing)])]
  const byName = new Map<string, string[]>()
  for (const path of knownPaths) {
    const name = (path.split(/[\\/]/).pop() ?? path).toLowerCase()
    byName.set(name, [...(byName.get(name) ?? []), path])
  }
  const matched: ImportedTranscriptResult['matched'] = []
  const unmatched: string[] = []
  for (const file of imported) {
    const path = knownPaths.includes(file.sourcePath)
      ? file.sourcePath
      : (byName.get(file.sourceName.toLowerCase())?.length === 1
          ? byName.get(file.sourceName.toLowerCase())![0]
          : '')
    if (!path) {
      unmatched.push(file.sourceName || file.sourcePath)
      continue
    }
    const current = transcripts[path] ?? []
    let next: TranscriptSegment[]
    if (!current.length) {
      // Belum ada transkrip di app: pakai segmen impor apa adanya.
      next = file.segments
    } else {
      const used = new Set<string>()
      const corrections: TranscriptTextCorrection[] = []
      file.segments.forEach((segment, index) => {
        let target = current.find((row) => row.id === segment.id && !used.has(row.id))
        if (!target && file.segments.length === current.length && !used.has(current[index].id)) {
          target = current[index]
        }
        if (!target) {
          target = current
            .filter((row) => !used.has(row.id))
            .sort((a, b) => Math.abs(a.start - segment.start) - Math.abs(b.start - segment.start))[0]
          if (target && Math.abs(target.start - segment.start) > 0.75) target = undefined
        }
        if (!target) return
        used.add(target.id)
        corrections.push({ segmentId: target.id, correctedText: segment.text })
      })
      next = applyTranscriptCorrectionsPreservingTimes(current, corrections)
    }
    const changedSegments = next.filter((segment, i) => segment.text !== current[i]?.text).length
    transcripts[path] = next
    matched.push({ path, changedSegments, segments: next })
  }
  return { transcripts, matched, unmatched }
}
