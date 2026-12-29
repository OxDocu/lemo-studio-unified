import { invoke } from '@tauri-apps/api/core'
import type { TranscriptSegment } from './transcript'

export type CampaignRole = 'hook' | 'isi' | 'cta'
export type ReviewStatus = 'pending' | 'approved' | 'rejected'

export interface CampaignPiece {
  id: string
  sourcePath: string
  sourceName: string
  role: CampaignRole
  start: number
  end: number
  text: string
  reason: string
  score: number
  status: ReviewStatus
  /** Path potongan mentah di folder review sesudah Tahap 1 dipotong. */
  cutPath?: string
  captions: { start: number; end: number; text: string }[]
}

export interface CampaignCombination {
  id: string
  hook: CampaignPiece
  isi: CampaignPiece
  cta: CampaignPiece | null
}

export const roleLabel: Record<CampaignRole, string> = {
  hook: 'Hook',
  isi: 'Isi/Ending',
  cta: 'CTA',
}

/**
 * Jendela preview satu potongan di video sumbernya.
 * Belum dipotong mentah: main dari start sampai end potongan saja
 * (bukan video utuh). Sudah dipotong: file-nya memang cuma potongan itu.
 */
export function piecePreviewWindow(piece: CampaignPiece): { start: number; end: number; duration: number } {
  const duration = Math.max(0, piece.end - piece.start)
  return piece.cutPath
    ? { start: 0, end: duration, duration }
    : { start: piece.start, end: piece.end, duration }
}

/** Waktu video sumber -> waktu relatif potongan (0..durasi potongan). */
export function piecePreviewRelative(piece: CampaignPiece, sourceSeconds: number): number {
  const win = piecePreviewWindow(piece)
  return Math.min(win.duration, Math.max(0, sourceSeconds - win.start))
}

const hookWords = ['stop', 'jangan', 'ternyata', 'rahasia', 'wajib', 'coba', 'lihat', 'pernah', 'kenapa', 'gimana', 'cara', 'baru', 'viral', 'bagus banget', 'enak banget']
const ctaWords = ['cek keranjang', 'keranjang kuning', 'keranjang kiri bawah', 'link di bio', 'klik', 'beli sekarang', 'checkout', 'cek di bawah', 'buruan', 'promo', 'diskon', 'stok terbatas', 'follow', 'komen']

/** Penanda lokal cadangan bila AI tidak tersedia — hasil estimasi kata kunci. */
export function classifySegmentLocal(segment: TranscriptSegment, index: number, total: number): CampaignRole {
  const text = segment.text.toLowerCase()
  if (ctaWords.some((w) => text.includes(w))) return 'cta'
  if (index === 0 || hookWords.some((w) => text.includes(w))) return 'hook'
  if (index === total - 1 && segment.end - segment.start <= 8) return 'isi'
  return 'isi'
}


export interface CaptionRow { start: number; end: number; text: string }

/** Pecah teks panjang jadi caption pendek (maks ~6 kata) dengan waktu proporsional. */
export function splitCaptionRow(row: CaptionRow): CaptionRow[] {
  const words = row.text.trim().split(/\s+/).filter(Boolean)
  if (!words.length) return []
  const chunks: string[][] = []
  let cur: string[] = []
  for (const word of words) {
    if (cur.length && (cur.length >= 6 || `${cur.join(' ')} ${word}`.length > 38)) {
      chunks.push(cur); cur = []
    }
    cur.push(word)
    if (/[.!?]$/.test(word) && cur.length >= 3) { chunks.push(cur); cur = [] }
  }
  if (cur.length) chunks.push(cur)
  const span = Math.max(0.01, row.end - row.start)
  let used = 0
  return chunks.map((chunk) => {
    const start = row.start + span * (used / words.length)
    used += chunk.length
    const end = row.start + span * (used / words.length)
    return { start, end, text: chunk.join(' ') }
  })
}

/** Caption potongan yang sudah pendek-pendek; potongan lama dari simpanan ikut dipecah. */
export function captionRowsForPiece(piece: CampaignPiece): CaptionRow[] {
  const rows = piece.captions.length
    ? piece.captions
    : piece.text ? [{ start: 0, end: piece.end - piece.start, text: piece.text }] : []
  return rows.flatMap(splitCaptionRow)
}

/** Caption yang sedang diucapkan pada waktu relatif potongan (detik). */
export function activeCaption(piece: CampaignPiece | undefined, relativeSeconds: number): string {
  if (!piece) return ''
  const rows = captionRowsForPiece(piece)
  if (!rows.length) return ''
  const row = rows.find((r) => relativeSeconds >= r.start && relativeSeconds < r.end)
    ?? [...rows].reverse().find((r) => relativeSeconds >= r.start)
    ?? rows[0]
  return row.text
}

/** Caption dari waktu kata Whisper asli, dikelompokkan pendek-pendek. */
function captionsFromSegment(segment: TranscriptSegment, pieceStart: number): CaptionRow[] {
  if (!segment.words?.length) {
    return splitCaptionRow({ start: segment.start - pieceStart, end: segment.end - pieceStart, text: segment.text })
  }
  const rows: CaptionRow[] = []
  let cur: typeof segment.words = []
  const flush = () => {
    if (!cur.length) return
    rows.push({
      start: cur[0].start - pieceStart,
      end: cur[cur.length - 1].end - pieceStart,
      text: cur.map((w) => w.word).join(' '),
    })
    cur = []
  }
  for (const word of segment.words) {
    const text = [...cur.map((w) => w.word), word.word].join(' ')
    if (cur.length && (cur.length >= 6 || text.length > 38)) flush()
    cur.push(word)
    if (/[.!?]$/.test(word.word) && cur.length >= 3) flush()
  }
  flush()
  return rows
}

export interface RoleMark { segmentId: string; role: CampaignRole; reason: string; score: number }

/** Gabung segmen berurutan dengan peran sama jadi satu potongan. */
export function piecesFromMarks(
  sourcePath: string,
  segments: TranscriptSegment[],
  marks: RoleMark[],
): CampaignPiece[] {
  const markById = new Map(marks.map((m) => [m.segmentId, m]))
  const sourceName = sourcePath.split(/[\\/]/).pop() ?? sourcePath
  const pieces: CampaignPiece[] = []
  for (const segment of segments) {
    const mark = markById.get(segment.id)
    if (!mark) continue
    const last = pieces[pieces.length - 1]
    if (last && last.role === mark.role && segment.start - last.end <= 1.2) {
      last.end = segment.end
      last.text = `${last.text} ${segment.text}`.trim()
      last.score = Math.max(last.score, mark.score)
      last.captions.push(...captionsFromSegment(segment, last.start))
    } else {
      pieces.push({
        id: `${sourceName}-${segment.id}-${mark.role}`,
        sourcePath,
        sourceName,
        role: mark.role,
        start: segment.start,
        end: segment.end,
        text: segment.text,
        reason: mark.reason,
        score: mark.score,
        status: 'pending',
        captions: captionsFromSegment(segment, segment.start),
      })
    }
  }
  return pieces.filter((p) => p.end - p.start >= 0.4)
}

export function localMarks(segments: TranscriptSegment[]): RoleMark[] {
  return segments.map((segment, i) => ({
    segmentId: segment.id,
    role: classifySegmentLocal(segment, i, segments.length),
    reason: 'Estimasi kata kunci lokal (AI tidak dipakai)',
    score: 50,
  }))
}

export function buildCombinations(
  pieces: CampaignPiece[],
  includeCta: boolean,
  maxFinals: number,
): CampaignCombination[] {
  const approved = pieces.filter((p) => p.status === 'approved' && p.cutPath)
  const hooks = approved.filter((p) => p.role === 'hook')
  const isis = approved.filter((p) => p.role === 'isi')
  const ctas = approved.filter((p) => p.role === 'cta')
  const out: CampaignCombination[] = []
  for (const hook of hooks) {
    for (const isi of isis) {
      const ctaOptions: (CampaignPiece | null)[] = includeCta && ctas.length ? ctas : [null]
      for (const cta of ctaOptions) {
        out.push({ id: `${hook.id}__${isi.id}__${cta?.id ?? 'tanpa-cta'}`, hook, isi, cta })
        if (out.length >= Math.max(1, maxFinals)) return out
      }
    }
  }
  return out
}

export function combinationDuration(combo: CampaignCombination): number {
  return [combo.hook, combo.isi, combo.cta]
    .filter((p): p is CampaignPiece => !!p)
    .reduce((sum, p) => sum + (p.end - p.start), 0)
}

/** Caption final: caption tiap potongan digeser mengikuti urutan gabungan. */
export function combinationCaptions(combo: CampaignCombination) {
  const out: { start: number; end: number; text: string }[] = []
  let offset = 0
  for (const piece of [combo.hook, combo.isi, combo.cta]) {
    if (!piece) continue
    const rows = captionRowsForPiece(piece)
    for (const row of rows) {
      if (row.text.trim()) out.push({ start: offset + row.start, end: offset + row.end, text: row.text.trim() })
    }
    offset += piece.end - piece.start
  }
  return out
}

export function buildDescription(input: {
  campaignName: string
  combo: CampaignCombination
  hashtags: string
  tag: string
}): string {
  const hookText = input.combo.hook.text.trim()
  const lines = [
    hookText || input.campaignName.trim() || 'Video campaign',
    input.tag.trim(),
    input.hashtags.trim(),
  ].filter(Boolean)
  return lines.join('\n')
}

// --- Backend (Tauri) --------------------------------------------------------

export function campaignListVideos(folder: string): Promise<{ ok: boolean; files: string[] }> {
  return invoke('campaign_list_videos', { folder })
}

export function campaignProbeMedia(path: string): Promise<{ ok: boolean; durationSeconds: number }> {
  return invoke('campaign_probe_media', { path })
}

export interface CutPieceResult { id: string; cutPath: string; ok: boolean; error?: string }

export function campaignCutPieces(reviewDir: string, pieces: CampaignPiece[]): Promise<{ ok: boolean; results: CutPieceResult[] }> {
  return invoke('campaign_cut_pieces', {
    request: {
      reviewDir,
      pieces: pieces.map((p) => ({
        id: p.id, sourcePath: p.sourcePath, role: p.role, start: p.start, end: p.end,
      })),
    },
  })
}

export function campaignRenderOne(request: {
  outputDir: string
  fileName: string
  piecePaths: string[]
  captions: { start: number; end: number; text: string }[]
  description: string
}): Promise<{ ok: boolean; outputPath: string; descriptionPath: string }> {
  return invoke('campaign_render_one', { request })
}

/** Kemiripan teks dua potongan 0-1 (Jaccard kata). */
export function pieceSimilarity(a: CampaignPiece, b: CampaignPiece): number {
  const words = (p: CampaignPiece) => new Set(p.text.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2))
  const wa = words(a)
  const wb = words(b)
  if (!wa.size || !wb.size) {
    // Tanpa teks: mirip bila sumber sama dan rentang waktu bertumpuk.
    if (a.sourcePath !== b.sourcePath) return 0
    const overlap = Math.max(0, Math.min(a.end, b.end) - Math.max(a.start, b.start))
    const span = Math.max(a.end - a.start, b.end - b.start, 0.01)
    return overlap / span
  }
  let same = 0
  for (const w of wa) if (wb.has(w)) same++
  return same / (wa.size + wb.size - same)
}

/** Id potongan yang mirip/duplikat dengan potongan skor lebih tinggi. */
export function duplicatePieceIds(pieces: CampaignPiece[], threshold = 0.65): Set<string> {
  const sorted = [...pieces].sort((a, b) => b.score - a.score)
  const dup = new Set<string>()
  for (let i = 0; i < sorted.length; i++) {
    if (dup.has(sorted[i].id)) continue
    for (let j = i + 1; j < sorted.length; j++) {
      if (sorted[i].role === sorted[j].role && pieceSimilarity(sorted[i], sorted[j]) >= threshold) {
        dup.add(sorted[j].id)
      }
    }
  }
  return dup
}

/** Review: skor AI tertinggi tampil duluan, duplikat turun ke bawah. */
export function sortForReview(pieces: CampaignPiece[]): CampaignPiece[] {
  const dup = duplicatePieceIds(pieces)
  return [...pieces].sort((a, b) => {
    const da = dup.has(a.id) ? 1 : 0
    const db = dup.has(b.id) ? 1 : 0
    if (da !== db) return da - db
    return b.score - a.score
  })
}

/** Rencana resume: file yang sudah punya potongan dilewati, transkrip tersimpan dipakai lagi. */
export function resumePlan(
  sourceFiles: string[],
  pieces: CampaignPiece[],
  transcripts: Record<string, TranscriptSegment[]>,
): { done: string[]; reuseTranscript: string[]; todo: string[] } {
  const done: string[] = []
  const reuseTranscript: string[] = []
  const todo: string[] = []
  for (const path of sourceFiles) {
    if (pieces.some((piece) => piece.sourcePath === path)) done.push(path)
    else if (transcripts[path]?.length) reuseTranscript.push(path)
    else todo.push(path)
  }
  return { done, reuseTranscript, todo }
}

/** Status "sedang jalan" dari sesi yang ditutup paksa tidak boleh tampil seolah masih jalan. */
export function sanitizeSavedStatus(status: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(status).map(([path, text]) => [
    path,
    /mentranskrip|memproses|merender/i.test(text)
      ? 'Terputus saat app ditutup — klik Proses semua untuk lanjut dari sini'
      : text,
  ]))
}
