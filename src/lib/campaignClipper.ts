import { invoke } from '@tauri-apps/api/core'
import type { TranscriptSegment } from './transcript'

export type CampaignRole = 'hook' | 'isi' | 'cta'
/** Saklar caption kita per kolom/peran: Hook, Isi/Ending, CTA sendiri-sendiri. */
export type CaptionByRole = Record<CampaignRole, boolean>
export const defaultCaptionByRole = (legacy?: boolean): CaptionByRole => ({
  hook: legacy ?? true, isi: legacy ?? true, cta: legacy ?? true,
})
export function normalizeCaptionByRole(saved?: Partial<CaptionByRole> | null, legacy?: boolean): CaptionByRole {
  const base = defaultCaptionByRole(legacy)
  return { hook: saved?.hook ?? base.hook, isi: saved?.isi ?? base.isi, cta: saved?.cta ?? base.cta }
}
export type ReviewStatus = 'pending' | 'approved' | 'rejected'

/** Musik latar klip final: pelan di bawah suara orangnya, fade in/out. */
export interface CampaignMusicSettings {
  path: string
  /** Volume musik 0-50%; bawaan 12% agar tidak menutup omongan. */
  volumePercent: number
  /** Fade in dan fade out (detik), 0-3; bawaan 1 detik. */
  fadeSeconds: number
}
export const defaultCampaignMusic = (): CampaignMusicSettings => ({
  path: '', volumePercent: 12, fadeSeconds: 1,
})
export function normalizeCampaignMusic(
  saved?: Partial<CampaignMusicSettings> | null,
): CampaignMusicSettings {
  const base = defaultCampaignMusic()
  const volume = Number(saved?.volumePercent)
  const fade = Number(saved?.fadeSeconds)
  return {
    path: typeof saved?.path === 'string' ? saved.path : base.path,
    volumePercent: Number.isFinite(volume)
      ? Math.min(50, Math.max(0, Math.round(volume))) : base.volumePercent,
    fadeSeconds: Number.isFinite(fade)
      ? Math.min(3, Math.max(0, fade)) : base.fadeSeconds,
  }
}
export function campaignMusicSummary(settings: CampaignMusicSettings): string {
  const music = normalizeCampaignMusic(settings)
  if (!music.path.trim()) return 'Tanpa musik latar'
  const name = music.path.split(/[\\/]/).pop() ?? music.path
  return `Musik latar: ${name} · volume ${music.volumePercent}% · fade ${music.fadeSeconds} detik`
}

/** State proyek campaign kosong buat Proyek Baru/Bersihkan: mulai dari nol. */
export interface FreshCampaignProject {
  campaignName: string
  sourceFiles: string[]
  reviewDir: string
  outputDir: string
  hashtags: string
  tag: string
  includeCta: boolean
  captionByRole: CaptionByRole
  maxFinals: number
  targetDuration: number
  variationsEnabled: boolean
  renderVariations: Record<string, RenderVariation>
  music: CampaignMusicSettings
  pieces: CampaignPiece[]
  activeSource: string
  transcripts: Record<string, TranscriptSegment[]>
  segments: TranscriptSegment[]
  proposals: Record<string, string>
  status: Record<string, string>
  reviewIndex: number
  renderQueue: { id: string; label: string; state: string; outputPath?: string; description?: string; variation?: string; coverPath?: string }[]
  transcriptAiFixed: Record<string, { corrections: number; fixedAt: string }>
}

/**
 * Proyek campaign bersih dari nol. Hanya state di app yang dikosongkan;
 * file footage, potongan mentah, dan hasil render di folder pengguna
 * tidak disentuh sama sekali.
 */
export function freshCampaignProject(): FreshCampaignProject {
  return {
    campaignName: '',
    sourceFiles: [],
    reviewDir: '',
    outputDir: '',
    hashtags: '',
    tag: '',
    includeCta: true,
    captionByRole: defaultCaptionByRole(),
    maxFinals: 5,
    targetDuration: 30,
    variationsEnabled: true,
    renderVariations: {},
    music: defaultCampaignMusic(),
    pieces: [],
    activeSource: '',
    transcripts: {},
    segments: [],
    proposals: {},
    status: {},
    reviewIndex: 0,
    renderQueue: [],
    transcriptAiFixed: {},
  }
}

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
  /** Kebersihan suara 0-100 dari keyakinan kata Whisper (bila ada datanya). */
  quality?: number
  /** Tinggi resolusi video sumber (px) dari probe, buat nilai gambar bersih. */
  sourceHeight?: number
  captions: { start: number; end: number; text: string }[]
}

export interface CampaignCombination {
  id: string
  /** utuh = satu video sudah lengkap Hook+Isi+CTA, tidak disambung video lain. */
  kind: 'utuh' | 'kombinasi'
  hook: CampaignPiece
  isi: CampaignPiece
  cta: CampaignPiece | null
  /** Durasi pakai tiap bagian sesudah menyesuaikan target (detik). */
  plan: { piece: CampaignPiece; duration: number }[]
  /** Perkiraan durasi klip final sebelum render (detik). */
  plannedDuration: number
  targetDuration: number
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
export function piecePreviewWindow(piece: CampaignPiece, usingProxy = false): { start: number; end: number; duration: number } {
  const duration = Math.max(0, piece.end - piece.start)
  return piece.cutPath || usingProxy
    ? { start: 0, end: duration, duration }
    : { start: piece.start, end: piece.end, duration }
}

/** Waktu video sumber -> waktu relatif potongan (0..durasi potongan). */
/** MOV/MKV/AVI/HEVC sering hitam di WebView: preview wajib lewat proxy MP4. */
export function needsPreviewProxy(path?: string): boolean {
  if (!path) return false
  const ext = path.split('.').pop()?.toLowerCase() ?? ''
  return !['mp4', 'webm'].includes(ext)
}

export function piecePreviewRelative(piece: CampaignPiece, sourceSeconds: number, usingProxy = false): number {
  const win = piecePreviewWindow(piece, usingProxy)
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
const segmentQuality = (segment: TranscriptSegment): number | undefined => {
  const probs = (segment.words ?? [])
    .map((w) => w.probability)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
  if (!probs.length) return undefined
  return Math.round((probs.reduce((a, b) => a + b, 0) / probs.length) * 100)
}

export function piecesFromMarks(
  sourcePath: string,
  segments: TranscriptSegment[],
  marks: RoleMark[],
  meta: { sourceHeight?: number } = {},
): CampaignPiece[] {
  const markById = new Map(marks.map((m) => [m.segmentId, m]))
  const sourceName = sourcePath.split(/[\\/]/).pop() ?? sourcePath
  const pieces: CampaignPiece[] = []
  for (const segment of segments) {
    const mark = markById.get(segment.id)
    if (!mark) continue
    const last = pieces[pieces.length - 1]
    if (last && last.role === mark.role && segment.start - last.end <= 1.2) {
      const prevDur = Math.max(0.01, last.end - last.start)
      last.end = segment.end
      last.text = `${last.text} ${segment.text}`.trim()
      last.score = Math.max(last.score, mark.score)
      const q = segmentQuality(segment)
      if (q !== undefined) {
        const segDur = Math.max(0.01, segment.end - segment.start)
        last.quality = last.quality === undefined
          ? q
          : Math.round((last.quality * prevDur + q * segDur) / (prevDur + segDur))
      }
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
        quality: segmentQuality(segment),
        sourceHeight: meta.sourceHeight,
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

const pieceDuration = (piece: CampaignPiece) => Math.max(0, piece.end - piece.start)

const colorWords = new Set([
  'black', 'hitam', 'white', 'putih', 'cream', 'creme', 'beige', 'ivory',
  'grey', 'gray', 'abu', 'brown', 'coklat', 'moccasin', 'mocca', 'moka',
  'mauve', 'pink', 'merah', 'red', 'blue', 'biru', 'green', 'hijau',
  'yellow', 'kuning', 'gold', 'silver', 'nude', 'tan', 'khaki', 'olive',
  'maroon', 'navy', 'lilac', 'purple', 'ungu', 'orange', 'oren',
])
const genericWords = new Set(['hook', 'isi', 'ending', 'cta', 'video', 'footage', 'clip', 'klip', 'copy', 'final', 'img', 'vid', 'dsc', 'screen', 'recording', 'screenrecording', 'whatsapp', 'telegram', 'camera', 'kamera'])

/** Identitas sumber/kreator/produk dari nama file (warna diabaikan). */
export function pieceIdentity(piece: CampaignPiece): { source: string; creator: string; product: string; productKnown: boolean } {
  const base = (piece.sourceName || piece.sourcePath.split(/[\\/]/).pop() || '')
    .replace(/\.[^.]+$/, '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^a-z0-9-]+/g, ' ')
    .trim()
  const parts = base.split(/\s+-\s+/).map((part) => part.trim()).filter(Boolean)
  const creator = parts.length > 1 ? parts[0].replace(/[\s-]+/g, '') : ''
  const productRaw = parts.length > 1 ? parts.slice(1).join(' ') : base
  const productTokens = productRaw.split(/[\s-]+/)
    .filter((token) => token.length >= 3 && !/^\d+$/.test(token) && !colorWords.has(token) && !genericWords.has(token))
  return {
    source: piece.sourcePath.toLowerCase(),
    creator: creator.length >= 3 && !genericWords.has(creator) ? creator : '',
    // Nama generik/pendek jangan dianggap produk sama; pakai sumbernya.
    product: productTokens.length ? productTokens.join(' ') : piece.sourcePath.toLowerCase(),
    productKnown: productTokens.length > 0,
  }
}

/**
 * Bonus/penalti kecocokan produk dalam satu klip: Hook sepatu A jangan
 * disambung Isi sepatu B. Produk tidak dikenal dari nama file = netral,
 * tidak dikarang. Warna beda produk sama tetap dihitung sama.
 */
export function productMatchScore(combo: Pick<CampaignCombination, 'hook' | 'isi' | 'cta'>): number {
  const hook = pieceIdentity(combo.hook)
  const isi = pieceIdentity(combo.isi)
  const cta = combo.cta ? pieceIdentity(combo.cta) : null
  let value = 0
  if (hook.productKnown && isi.productKnown) value += hook.product === isi.product ? 14 : -18
  if (cta?.productKnown && isi.productKnown) value += cta.product === isi.product ? 8 : -12
  if (cta?.productKnown && hook.productKnown && hook.product === isi.product) {
    value += cta.product === hook.product ? 4 : 0
  }
  return value
}

/**
 * Nilai 3 detik pertama Hook: kata pemancing/pertanyaan/angka di awal,
 * omongan langsung jalan (tidak ada jeda kosong), dan cukup padat.
 * Hook yang baru ngomong sesudah 1,5 detik kena penalti.
 */
export function hookOpeningScore(piece: CampaignPiece): number {
  const rows = captionRowsForPiece(piece)
  const opening = rows.filter((r) => r.start < 3)
  const text = (opening.length ? opening.map((r) => r.text).join(' ') : piece.text).toLowerCase()
  if (!text.trim()) return 0
  let value = 0
  if (hookWords.some((w) => text.includes(w))) value += 8
  if (/[?!]/.test(text)) value += 3
  if (/\d/.test(text)) value += 3
  const words = text.split(/\s+/).filter(Boolean).length
  if (words >= 5) value += 4
  else if (words <= 2) value -= 4
  const firstStart = rows[0]?.start ?? 0
  if (firstStart > 1.5) value -= 8
  else if (firstStart > 0.7) value -= 3
  return value
}

/**
 * Kebersihan suara/gambar bila datanya ada: keyakinan kata Whisper
 * (suara jelas = keyakinan tinggi) dan resolusi sumber. Tanpa data
 * = 0 (netral), tidak mengarang nilai.
 */
export function pieceCleanScore(piece: CampaignPiece): number {
  let value = 0
  if (typeof piece.quality === 'number') {
    value += Math.max(-8, Math.min(8, (piece.quality - 70) / 4))
  }
  if (typeof piece.sourceHeight === 'number' && piece.sourceHeight > 0) {
    if (piece.sourceHeight >= 1920) value += 4
    else if (piece.sourceHeight >= 1280) value += 2
    else if (piece.sourceHeight < 720) value -= 5
  }
  return value
}

/** Skor total satu klip final: skor peran + produk sama + Hook 3 detik + bersih. */
export function combinationScore(combo: Pick<CampaignCombination, 'hook' | 'isi' | 'cta'>): number {
  const pieces = combo.cta ? [combo.hook, combo.isi, combo.cta] : [combo.hook, combo.isi]
  return combo.hook.score + combo.isi.score + (combo.cta?.score ?? 0)
    + productMatchScore(combo)
    + hookOpeningScore(combo.hook)
    + pieces.reduce((sum, piece) => sum + pieceCleanScore(piece), 0)
}

/**
 * Aturan final Campaign Clipper:
 * 1. Video yang transkripnya sudah lengkap Hook+Isi/Ending+CTA (CTA
 *    bila dipakai) diprioritaskan jadi klip UTUH dari video itu saja,
 *    dipendekin ke target durasi, TIDAK disambung video lain.
 * 2. Video yang kurang bagian baru digabung lintas video (kombinasi),
 *    skor tinggi menyebar footage/sumber/produk.
 * Target durasi > 0: Hook dan CTA dipakai utuh, Isi/Ending dipangkas
 * supaya total mendekati target.
 */
export function buildCombinations(
  pieces: CampaignPiece[],
  includeCta: boolean,
  maxFinals: number,
  targetDuration = 0,
): CampaignCombination[] {
  const approved = pieces.filter((p) => p.status === 'approved' && p.cutPath)
  const allCtas = approved.filter((p) => p.role === 'cta')
  const needCta = includeCta && allCtas.length > 0
  const makeCombo = (
    kind: CampaignCombination['kind'],
    hook: CampaignPiece,
    isi: CampaignPiece,
    cta: CampaignPiece | null,
  ): CampaignCombination => {
    const hookDur = pieceDuration(hook)
    const isiDur = pieceDuration(isi)
    const ctaDur = cta ? pieceDuration(cta) : 0
    let isiPlanned = isiDur
    if (targetDuration > 0) {
      const remaining = targetDuration - hookDur - ctaDur
      isiPlanned = Math.min(isiDur, Math.max(Math.min(2, isiDur), remaining))
    }
    const plan = [
      { piece: hook, duration: hookDur },
      { piece: isi, duration: isiPlanned },
      ...(cta ? [{ piece: cta, duration: ctaDur }] : []),
    ]
    return {
      id: `${kind}__${hook.id}__${isi.id}__${cta?.id ?? 'tanpa-cta'}`,
      kind, hook, isi, cta, plan,
      plannedDuration: plan.reduce((sum, row) => sum + row.duration, 0),
      targetDuration,
    }
  }
  // Sumber lengkap: punya Hook + Isi (+ CTA bila dipakai) yang disetujui.
  const bySource = new Map<string, CampaignPiece[]>()
  for (const piece of approved) {
    bySource.set(piece.sourcePath, [...(bySource.get(piece.sourcePath) ?? []), piece])
  }
  const completeSources = new Set<string>()
  const whole: CampaignCombination[] = []
  for (const [sourcePath, own] of bySource) {
    const ownHooks = own.filter((p) => p.role === 'hook')
    const ownIsis = own.filter((p) => p.role === 'isi')
    const ownCtas = own.filter((p) => p.role === 'cta')
    if (!ownHooks.length || !ownIsis.length || (needCta && !ownCtas.length)) continue
    completeSources.add(sourcePath)
    // Susunan utuh terbaik dari video itu: urutan waktu Hook -> Isi -> CTA
    // bila ada; kalau tidak ada yang berurutan, ambil skor tertinggi tiap peran.
    const ctaOptions: (CampaignPiece | null)[] = needCta ? ownCtas : [null]
    let best: CampaignCombination | null = null
    let bestOrdered: CampaignCombination | null = null
    for (const hook of ownHooks) {
      for (const isi of ownIsis) {
        for (const cta of ctaOptions) {
          const combo = makeCombo('utuh', hook, isi, cta)
          const value = combinationScore(combo)
            - (targetDuration > 0 ? Math.abs(combo.plannedDuration - targetDuration) * 1.5 : 0)
          const ordered = isi.start >= hook.start && (!cta || cta.start >= isi.start)
          if (!best || value > combinationScore(best)) best = combo
          if (ordered && (!bestOrdered || value > combinationScore(bestOrdered))) {
            bestOrdered = combo
          }
        }
      }
    }
    const chosen = bestOrdered ?? best
    if (chosen) whole.push(chosen)
  }
  // Kombinasi lintas video hanya dari sumber yang kurang bagian.
  const incomplete = approved.filter((p) => !completeSources.has(p.sourcePath))
  const hooks = incomplete.filter((p) => p.role === 'hook')
  const isis = incomplete.filter((p) => p.role === 'isi')
  const ctas = incomplete.filter((p) => p.role === 'cta')
  const out: CampaignCombination[] = []
  for (const hook of hooks) {
    for (const isi of isis) {
      const ctaOptions: (CampaignPiece | null)[] = needCta ? (ctas.length ? ctas : [null]) : [null]
      for (const cta of ctaOptions) {
        out.push(makeCombo('kombinasi', hook, isi, cta))
      }
    }
  }
  // Pilih final satu-satu (greedy): skor tetap utama, tetapi sumber,
  // produk, kreator, dan potongan yang sudah dipakai kena penalti makin
  // besar. Jadi 33 footage benar-benar kepakai menyebar, bukan 5 final
  // dari 3 footage yang sama cuma ditukar-tukar. Kedekatan target durasi
  // ikut dinilai. Pasangan Hook+Isi yang sama praktis dilarang selama
  // masih ada pasangan lain.
  const comboScore = combinationScore
  const identityOf = pieceIdentity
  const limit = Math.max(1, maxFinals)
  const usedPairs = new Set<string>()
  const pieceUse = new Map<string, number>()
  const sourceUse = new Map<string, number>()
  const productUse = new Map<string, number>()
  const creatorUse = new Map<string, number>()
  const bump = (map: Map<string, number>, key: string) => {
    if (key) map.set(key, (map.get(key) ?? 0) + 1)
  }
  const count = (map: Map<string, number>, key: string) => key ? (map.get(key) ?? 0) : 0
  const registerUse = (combo: CampaignCombination) => {
    usedPairs.add(`${combo.hook.id}__${combo.isi.id}`)
    for (const piece of combo.cta ? [combo.hook, combo.isi, combo.cta] : [combo.hook, combo.isi]) {
      const identity = identityOf(piece)
      bump(pieceUse, piece.id)
      bump(sourceUse, identity.source)
      bump(productUse, identity.product)
      bump(creatorUse, identity.creator)
    }
  }
  // Prioritas pertama: klip utuh video lengkap, skor tertinggi duluan.
  const durationPenaltyOf = (combo: CampaignCombination) => targetDuration > 0
    ? Math.min(24, Math.abs(combo.plannedDuration - targetDuration) * 1.5)
    : 0
  const picked: CampaignCombination[] = [...whole]
    .sort((a, b) => (comboScore(b) - durationPenaltyOf(b)) - (comboScore(a) - durationPenaltyOf(a)))
    .slice(0, limit)
  for (const combo of picked) registerUse(combo)
  // Sisa slot baru diisi kombinasi dari video yang kurang bagian.
  while (picked.length < limit && picked.length < whole.length + out.length) {
    let best: CampaignCombination | null = null
    let bestValue = -Infinity
    for (const combo of out) {
      if (picked.includes(combo)) continue
      const pieces = combo.cta ? [combo.hook, combo.isi, combo.cta] : [combo.hook, combo.isi]
      let penalty = 0
      for (const piece of pieces) {
        const identity = identityOf(piece)
        penalty += count(pieceUse, piece.id) * 34
        penalty += count(sourceUse, identity.source) * 24
        penalty += count(productUse, identity.product) * 11
        penalty += count(creatorUse, identity.creator) * 5
      }
      if (usedPairs.has(`${combo.hook.id}__${combo.isi.id}`)) penalty += 1000
      const durationPenalty = targetDuration > 0
        ? Math.min(24, Math.abs(combo.plannedDuration - targetDuration) * 1.5)
        : 0
      const value = comboScore(combo) - penalty - durationPenalty
      if (value > bestValue
        || (value === bestValue && best && comboScore(combo) > comboScore(best))) {
        best = combo
        bestValue = value
      }
    }
    if (!best) break
    picked.push(best)
    registerUse(best)
  }
  return picked
}

export function combinationDuration(combo: CampaignCombination): number {
  return combo.plannedDuration
}

export interface CombinationPreviewRow {
  piece: CampaignPiece
  /** Mulai bagian ini di timeline gabungan (detik). */
  offset: number
  /** Durasi pakai bagian ini sesudah pangkasan target (detik). */
  duration: number
  /** Akhir bagian ini di timeline gabungan (detik). */
  end: number
}

/**
 * Timeline preview gabungan Tahap 2: Hook -> Isi/Ending -> CTA dalam
 * satu garis waktu total (bukan durasi potongan pertama saja). Durasi
 * tiap bagian mengikuti plan render, jadi Isi yang dipangkas target
 * berhenti di titik yang sama seperti hasil final.
 */
export function combinationPreviewTimeline(
  combo: CampaignCombination,
): CombinationPreviewRow[] {
  let offset = 0
  return combo.plan.map((row) => {
    const duration = Math.max(0, row.duration)
    const previewRow = { piece: row.piece, offset, duration, end: offset + duration }
    offset += duration
    return previewRow
  })
}

/** Waktu global preview gabungan -> bagian ke berapa + waktu lokalnya. */
export function locateCombinationPreview(
  combo: CampaignCombination,
  globalSeconds: number,
): { partIndex: number; localSeconds: number; row: CombinationPreviewRow } {
  const timeline = combinationPreviewTimeline(combo)
  const total = timeline[timeline.length - 1]?.end ?? 0
  const clamped = Math.min(Math.max(0, globalSeconds), total)
  const partIndex = timeline.findIndex((row) => clamped < row.end)
  const index = partIndex >= 0 ? partIndex : Math.max(0, timeline.length - 1)
  const row = timeline[index]
  return {
    partIndex: index,
    localSeconds: row ? Math.min(row.duration, Math.max(0, clamped - row.offset)) : 0,
    row,
  }
}

/** Caption final: digeser mengikuti rencana durasi, yang lewat pangkasan dibuang. */
export function combinationCaptions(
  combo: CampaignCombination,
  showCaptions: boolean | Partial<CaptionByRole> = true,
) {
  // Saklar caption per peran: peran yang mati tidak ikut caption final
  // (video sumber yang sudah ada teks bawaannya tidak jadi dobel),
  // peran lain tetap. Boolean lama tetap diterima (semua hidup/mati).
  const byRole = typeof showCaptions === 'boolean'
    ? defaultCaptionByRole(showCaptions)
    : normalizeCaptionByRole(showCaptions)
  const out: { start: number; end: number; text: string }[] = []
  let offset = 0
  for (const row of combo.plan) {
    if (!byRole[row.piece.role]) { offset += row.duration; continue }
    for (const caption of captionRowsForPiece(row.piece)) {
      if (!caption.text.trim() || caption.start >= row.duration) continue
      out.push({
        start: offset + caption.start,
        end: offset + Math.min(caption.end, row.duration),
        text: caption.text.trim(),
      })
    }
    offset += row.duration
  }
  return out
}

/**
 * Variasi render per klip final untuk mengurangi kesan konten berulang:
 * crop/zoom, warna, posisi caption, dan teks hook berbeda tiap klip,
 * tetapi tetap masuk akal (zoom maks 8%, warna geser dikit, caption
 * tetap di atas zona keranjang). Deterministik dari urutan klip dan
 * tersimpan per id kombinasi, jadi preview = render dan tidak berubah
 * sesudah tutup app / git pull.
 */
export interface RenderVariation {
  preset: number
  /** Zoom crop 1.00-1.08. */
  zoom: number
  /** Geser crop horizontal/vertikal, pecahan lebar/tinggi (-0.04..0.04). */
  cropX: number
  cropY: number
  brightness: number
  contrast: number
  saturation: number
  /** Geser hue derajat (-3..3). */
  hue: number
  /** Posisi caption dari bawah layar (%), di atas zona keranjang. */
  captionBottomPercent: number
  captionColor: string
  /** Judul cover 3 detik pertama, dirumuskan dari isi hook/produk. */
  hookText: string
  /** Versi perumus judul; simpanan lama di bawah 3 (generik) dirumuskan ulang. */
  hookTitleVersion?: number
  hookTopPercent: number
  hookColor: string
  /** Kotak warna ala Canva di belakang teks hook; lebarnya mengikuti kalimat. */
  hookBoxColor: string
  /** Warna teks di dalam kotak hook (kontras dengan kotaknya). */
  hookTextColor: string
  label: string
}

const variationPresets: Omit<RenderVariation, 'preset' | 'hookText'>[] = [
  { zoom: 1, cropX: 0, cropY: 0, brightness: 0, contrast: 1, saturation: 1, hue: 0, captionBottomPercent: 22, captionColor: '#ffffff', hookTopPercent: 6, hookColor: '#ffffff', hookBoxColor: '#ffd21f', hookTextColor: '#111111', label: 'asli' },
  { zoom: 1.06, cropX: -0.03, cropY: -0.02, brightness: 0.015, contrast: 1.03, saturation: 1.06, hue: -2, captionBottomPercent: 26, captionColor: '#fff7cc', hookTopPercent: 8, hookColor: '#fde68a', hookBoxColor: '#ffffff', hookTextColor: '#111111', label: 'zoom kiri hangat' },
  { zoom: 1.04, cropX: 0.03, cropY: -0.01, brightness: -0.01, contrast: 1.05, saturation: 0.96, hue: 2, captionBottomPercent: 24, captionColor: '#ffffff', hookTopPercent: 5, hookColor: '#ffffff', hookBoxColor: '#111111', hookTextColor: '#ffb020', label: 'zoom kanan sejuk' },
  { zoom: 1.08, cropX: 0, cropY: -0.03, brightness: 0.02, contrast: 1.02, saturation: 1.1, hue: 0, captionBottomPercent: 28, captionColor: '#dbeafe', hookTopPercent: 9, hookColor: '#bfdbfe', hookBoxColor: '#ff7a1a', hookTextColor: '#ffffff', label: 'zoom dekat cerah' },
  { zoom: 1.03, cropX: -0.02, cropY: 0.02, brightness: 0, contrast: 1.06, saturation: 1.03, hue: 3, captionBottomPercent: 23, captionColor: '#ffffff', hookTopPercent: 7, hookColor: '#ffffff', hookBoxColor: '#ffd6e7', hookTextColor: '#111111', label: 'kontras naik' },
  { zoom: 1.05, cropX: 0.02, cropY: 0.01, brightness: 0.01, contrast: 0.99, saturation: 1.12, hue: -3, captionBottomPercent: 27, captionColor: '#ffe4e6', hookTopPercent: 6, hookColor: '#fecdd3', hookBoxColor: '#b8f1cc', hookTextColor: '#0b3d24', label: 'warna hidup' },
  { zoom: 1.02, cropX: 0, cropY: 0.03, brightness: -0.015, contrast: 1.04, saturation: 0.93, hue: 1, captionBottomPercent: 25, captionColor: '#ecfccb', hookTopPercent: 10, hookColor: '#d9f99d', hookBoxColor: '#bcd8ff', hookTextColor: '#0b2a5b', label: 'lembut' },
  { zoom: 1.07, cropX: -0.04, cropY: 0, brightness: 0.005, contrast: 1.03, saturation: 1.05, hue: -1, captionBottomPercent: 29, captionColor: '#ffffff', hookTopPercent: 5, hookColor: '#fde68a', hookBoxColor: '#ff4d4d', hookTextColor: '#ffffff', label: 'zoom kiri caption tinggi' },
]

const titleCase = (text: string) => text.trim().replace(/\s+/g, ' ')
  .split(' ').filter(Boolean)
  .map((word) => word.toLowerCase() === 'cm' ? 'cm' : word.length <= 2 ? word.toUpperCase() : word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
  .join(' ')

const cleanTitle = (text: string) => {
  const trimmed = text.trim().replace(/\.+$/g, '')
  const mark = /[!?]$/.test(trimmed) ? trimmed.slice(-1) : ''
  return `${titleCase(trimmed.replace(/[!?]+$/g, ''))}${mark}`.slice(0, 64).trim()
}

/** Nama produk paling masuk akal dari isi/hook, lalu nama campaign. */
function coverProductName(
  combo: Pick<CampaignCombination, 'hook' | 'isi' | 'cta'>,
  campaignName = '',
): string {
  for (const piece of [combo.isi, combo.hook, combo.cta]) {
    if (!piece?.sourceName && !piece?.sourcePath) continue
    const identity = pieceIdentity(piece)
    if (identity.productKnown) {
      const product = identity.product.split(' ')
        .filter((word) => !colorWords.has(word) && !['heels', 'heel', 'sepatu', 'sandal', 'wanita', 'patris', 'kondangan', 'owning'].includes(word))
        .slice(0, 3).join(' ')
      if (product) return titleCase(product)
    }
  }
  const campaign = campaignName.trim().replace(/\s+/g, ' ')
  return campaign ? titleCase(campaign) : 'Produk Ini'
}

const coverColorLabels: Record<string, string> = {
  black: 'Hitam', hitam: 'Hitam', white: 'Putih', putih: 'Putih',
  cream: 'Krem', creme: 'Krem', beige: 'Beige', ivory: 'Ivory',
  grey: 'Abu', gray: 'Abu', abu: 'Abu', brown: 'Cokelat', coklat: 'Cokelat',
  moccasin: 'Mocca', mocca: 'Mocca', moka: 'Mocca', mauve: 'Mauve',
  pink: 'Pink', merah: 'Merah', red: 'Merah', blue: 'Biru', biru: 'Biru',
  green: 'Hijau', hijau: 'Hijau', yellow: 'Kuning', kuning: 'Kuning',
  gold: 'Gold', silver: 'Silver', nude: 'Nude', tan: 'Tan', khaki: 'Khaki',
  olive: 'Olive', maroon: 'Maroon', navy: 'Navy', lilac: 'Lilac',
  purple: 'Ungu', ungu: 'Ungu', orange: 'Oranye', oren: 'Oranye',
  gading: 'Putih Gading',
}

function coverColor(combo: Pick<CampaignCombination, 'hook' | 'isi' | 'cta'>): string {
  // Warna dari nama file lebih bisa dipercaya daripada omongan.
  for (const piece of [combo.isi, combo.hook, combo.cta]) {
    const name = `${piece?.sourceName ?? ''} ${piece?.sourcePath ?? ''}`.toLowerCase()
    for (const token of name.split(/[^a-z]+/)) {
      if (coverColorLabels[token]) return coverColorLabels[token]
    }
  }
  const text = [combo.hook?.text, combo.isi?.text, combo.cta?.text].join(' ').toLowerCase()
  if (/putih gading/.test(text)) return 'Putih Gading'
  for (const token of text.split(/[^a-z]+/)) {
    // 'keranjang kuning' itu CTA, bukan warna produk.
    if (token === 'kuning' && text.includes('keranjang kuning')) continue
    if (coverColorLabels[token]) return coverColorLabels[token]
  }
  return ''
}

/**
 * Kandidat judul cover spesifik per video, bukan label generik.
 * Diangkat dari transkrip Hook+Isi+CTA: produk + warna + occasion +
 * manfaat/detail yang benar-benar disebut (anti licin, empuk, tali,
 * tinggi hak, outfit, dst). Urutan kandidat digeser hash isi video,
 * jadi video berbeda tidak jatuh ke judul yang sama.
 */
export function coverTitleCandidates(
  combo: Pick<CampaignCombination, 'hook' | 'isi' | 'cta'>,
  campaignName = '',
): string[] {
  const all = [combo.hook?.text ?? '', combo.isi?.text ?? '', combo.cta?.text ?? '']
    .join(' ').toLowerCase().replace(/\s+/g, ' ')
  const hook = (combo.hook?.text ?? '').toLowerCase()
  const product = coverProductName(combo, campaignName)
  const color = coverColor(combo)
  const named = color && !product.toLowerCase().includes(color.toLowerCase())
    ? `${product} ${color}` : product
  const isHeels = /heels?|sepatu|sandal/.test(`${campaignName} ${all}`.toLowerCase())
  const noun = isHeels ? 'Heels' : product
  const has = (...words: string[]) => words.some((word) => all.includes(word))

  const occasions: string[] = []
  if (has('kondangan', 'undangan', 'nikahan', 'pesta')) occasions.push('Kondangan')
  if (has('kerja', 'kantor')) occasions.push('Kerja')
  if (has('head out', 'hangout', 'jalan-jalan', 'jalan jalan', 'nongkrong', 'bukber', 'temen', 'teman')) occasions.push('Hangout')
  if (has('lebaran', 'hari raya')) occasions.push('Lebaran')
  if (has('acara', 'event')) occasions.push('Acara')
  if (has('sehari-hari', 'daily', 'harian')) occasions.push('Harian')
  const occasion = occasions[0] ?? ''

  const features: string[] = []
  const addFeature = (label: string, ...words: string[]) => {
    if (has(...words) && !features.includes(label)) features.push(label)
  }
  addFeature('Anti Licin', 'tidak licin', 'nggak licin', 'enggak licin', 'anti slip', 'sol karet', 'solnya nggak licin')
  addFeature('Anti Lecet', 'tidak lecet', 'nggak lecet', 'enggak lecet', 'tidak bikin lecet')
  addFeature('Empuk', 'empuk', 'bantalan')
  addFeature('Nggak Bikin Pegal', 'nggak pegel', 'tidak pegel', 'enggak pegel', 'nggak sakit', 'tidak sakit', 'tanpa effort')
  addFeature('Nyaman Seharian', 'seharian', 'dipakai lama', 'lama-lama')
  addFeature('Ringan', 'ringan')
  addFeature('Stabil', 'stabil', 'nggak goyang', 'tidak goyang')
  addFeature('Tali Adjustable', 'tali bisa diatur', 'talinya bisa diatur', 'adjustable')
  addFeature('Slingback', 'slingback')
  addFeature('Mules', 'mules')
  addFeature('Slip-On', 'slip-on', 'slip on')
  addFeature('Clean dan Elegan', 'clean', 'simple')
  addFeature('Elegan', 'elegan', 'classy', 'stylish')
  addFeature('Manis', 'manis', 'cantik')
  addFeature('Nyaman', 'nyaman')
  const heelHeight = all.match(/(\d+(?:[.,]\d+)?)\s*(?:cm|centi)/)?.[1]?.replace('.', ',')
  if (heelHeight) features.splice(Math.min(1, features.length), 0, `Hak ${heelHeight} cm`)
  const feature = features[0] ?? ''
  const feature2 = features.find((item) => item !== feature) ?? ''

  const outfit = has('kebaya') ? 'Kebaya'
    : has('dress', 'gaun') ? 'Dress'
      : has('rok') ? 'Rok'
        : has('celana') ? 'Celana'
          : has('hijab') ? 'Hijab'
            : has('outfit', 'ootd', 'look') ? 'Outfit' : ''

  const candidates: string[] = []
  const push = (title: string) => {
    const clean = cleanTitle(title.replace(/\s+/g, ' '))
    // Judul generik dua kata dilarang: harus menyebut produk/warna/detail.
    if (clean && clean.split(' ').length >= 3 && !candidates.includes(clean)) candidates.push(clean)
  }

  if (/jangan beli|stop.*beli|tunggu.*beli/.test(hook)) {
    push(`Jangan Beli ${noun} Sebelum Lihat ${named}!`)
    push(`${named} yang Wajib Dilihat Dulu`)
  }
  if (has('sakit', 'pegel', 'licin', 'lecet') && feature) {
    push(`Solusi ${feature}: ${named}`)
    push(`${named}, ${feature} Buat Dipakai Lama`)
  }
  if (occasion && feature) {
    push(`${named} ${feature} Buat ${occasion}`)
    push(`${occasion} Pakai ${named}, ${feature}`)
    push(`${feature} Buat ${occasion}: ${named}`)
  }
  if (occasion && outfit) {
    push(`Outfit ${occasion} Pakai ${named}`)
    push(`${named} Buat ${outfit} ${occasion}`)
  }
  if (feature && feature2) {
    push(`${named}: ${feature} dan ${feature2}`)
    push(`${feature}, ${feature2} — ${named}`)
  }
  if (feature) {
    push(`${named} ${feature}`)
    push(`Review ${named}: ${feature}`)
    push(`Kenapa ${named} ${feature}?`)
  }
  if (occasion) {
    push(`${named} Buat ${occasion}`)
    push(`Siap ${occasion} Pakai ${named}`)
    push(`Look ${occasion} Pakai ${named}`)
  }
  if (outfit) push(`${named} Buat ${outfit} Makin Manis`)
  if (has('wajib punya', 'wajib kalian punya', 'rekomendasi', 'wajib coba')) {
    push(`${named} yang Wajib Kamu Coba`)
    push(`Rekomendasi ${named} Buat Kamu`)
  }
  if (has('promo', 'diskon', 'murah')) push(`${named} Lagi Promo, Cek Dulu`)
  // Cadangan tetap spesifik: selalu ada nama produk (+warna bila ada).
  push(`Review Jujur ${named}`)
  push(`Try On ${named}`)
  push(`${named} Buat Tampil Elegan`)
  push(`Look Manis Pakai ${named}`)
  push(`${named} Pilihan Buat Kamu`)

  // Geser urutan dari hash isi video: video lain, judul awal lain.
  const seedText = `${combo.hook?.sourcePath ?? ''}|${combo.isi?.sourcePath ?? ''}|${all}`
  let hash = 0
  for (let i = 0; i < seedText.length; i++) hash = ((hash * 31) + seedText.charCodeAt(i)) >>> 0
  const shift = candidates.length ? hash % Math.min(4, candidates.length) : 0
  return [...candidates.slice(shift), ...candidates.slice(0, shift)]
}

/**
 * Judul cover satu klip. Preset memilih kandidat berikutnya, jadi
 * variasi render tetap beda judul; keunikan antar-klip dijamin
 * uniqueCoverTitles di bawah.
 */
export function coverTitleText(
  combo: Pick<CampaignCombination, 'hook' | 'isi' | 'cta'>,
  preset: number,
  campaignName = '',
): string {
  const candidates = coverTitleCandidates(combo, campaignName)
  return candidates[Math.abs(preset) % candidates.length] ?? 'Review Produk Ini'
}

/**
 * Judul untuk daftar klip final sekaligus: tidak boleh ada dua klip
 * berjudul sama. Klip berikutnya mengambil kandidat spesifik lain
 * dari videonya sendiri; bila kandidat habis, ditambah pembeda dari
 * kreator/occasion videonya, bukan nomor urut kosong.
 */
export function uniqueCoverTitles(
  combos: Pick<CampaignCombination, 'id' | 'hook' | 'isi' | 'cta'>[],
  campaignName = '',
): Map<string, string> {
  const used = new Set<string>()
  const titles = new Map<string, string>()
  combos.forEach((combo, index) => {
    const candidates = coverTitleCandidates(combo, campaignName)
    let title = candidates.find((candidate) => !used.has(candidate.toLowerCase()))
    if (!title) {
      const creator = pieceIdentity(combo.isi).creator || pieceIdentity(combo.hook).creator
      const base = candidates[index % candidates.length] ?? 'Review Produk Ini'
      title = creator ? cleanTitle(`${base} ala ${titleCase(creator)}`) : cleanTitle(`${base} Lagi`)
      let suffix = 2
      while (used.has(title.toLowerCase())) title = cleanTitle(`${base} (${suffix++})`)
    }
    used.add(title.toLowerCase())
    titles.set(combo.id, title)
  })
  return titles
}

/** Kompatibilitas lama: sekarang mengembalikan judul cover, bukan transkrip mentah. */
export function hookOverlayText(
  hook: CampaignPiece,
  preset: number,
  combo?: Pick<CampaignCombination, 'hook' | 'isi' | 'cta'>,
  campaignName = '',
): string {
  return coverTitleText(combo ?? { hook, isi: hook, cta: null }, preset, campaignName)
}

/** Variasi klip final ke-index (0-based); klip berurutan selalu beda preset. */
export function renderVariationFor(
  combo: CampaignCombination,
  index: number,
  campaignName = '',
): RenderVariation {
  const preset = Math.abs(index) % variationPresets.length
  return {
    ...variationPresets[preset],
    preset,
    hookText: coverTitleText(combo, preset, campaignName),
    hookTitleVersion: 3,
  }
}

/** Variasi netral bila saklar variasi dimatikan; judul cover tetap layak. */
export function neutralVariation(combo: CampaignCombination, campaignName = ''): RenderVariation {
  return {
    ...variationPresets[0], preset: 0,
    hookText: coverTitleText(combo, 0, campaignName), hookTitleVersion: 3,
  }
}

/** Teks hook/judul cover tampil 2-3 detik pertama klip final. */
export function hookTextSeconds(combo: CampaignCombination): number {
  return Math.min(3, Math.max(2, combo.plan[0]?.duration ?? 3))
}

/** Pecah teks hook jadi baris pendek; tiap baris dapat kotaknya sendiri selebar kalimatnya. */
export function hookBoxLines(text: string, maxChars = 22): string[] {
  const words = text.trim().replace(/\s+/g, ' ').split(' ').filter(Boolean)
  const lines: string[] = []
  for (const word of words) {
    const last = lines[lines.length - 1]
    if (last && last.length + 1 + word.length <= maxChars) lines[lines.length - 1] = `${last} ${word}`
    else lines.push(word)
  }
  return lines.slice(0, 3)
}

/** Variasi tersimpan lama belum punya warna kotak; isi dari presetnya. */
export function normalizeVariation(
  variation: RenderVariation,
  combo?: Pick<CampaignCombination, 'hook' | 'isi' | 'cta'>,
  campaignName = '',
): RenderVariation {
  const presetIndex = Math.abs(variation.preset ?? 0) % variationPresets.length
  const preset = variationPresets[presetIndex]
  const staleTitle = (variation.hookTitleVersion ?? 0) < 3
  return {
    ...variation,
    hookBoxColor: variation.hookBoxColor || preset.hookBoxColor,
    hookTextColor: variation.hookTextColor || preset.hookTextColor,
    // Judul simpanan lama masih potongan transkrip mentah: rumuskan ulang.
    hookText: staleTitle && combo
      ? coverTitleText(combo, presetIndex, campaignName)
      : variation.hookText,
    hookTitleVersion: staleTitle && combo ? 3 : variation.hookTitleVersion,
  }
}

export function variationSummary(variation: RenderVariation): string {
  return `Variasi ${variation.preset + 1} (${variation.label}): zoom ${Math.round(variation.zoom * 100)}%, caption ${variation.captionBottomPercent}% dari bawah, kotak hook ${variation.hookBoxColor ?? ''}, hook “${variation.hookText}”`
}

export function buildDescription(input: {
  campaignName: string
  combo: CampaignCombination
  hashtags: string
  tag: string
  title?: string
}): string {
  const lines = [
    input.title?.trim() || coverTitleText(input.combo, 0, input.campaignName),
    input.tag.trim(),
    input.hashtags.trim(),
  ].filter(Boolean)
  return lines.join('\n')
}

// --- Backend (Tauri) --------------------------------------------------------

export function campaignListVideos(folder: string): Promise<{ ok: boolean; files: string[] }> {
  return invoke('campaign_list_videos', { folder })
}

export function campaignProbeMedia(path: string): Promise<{ ok: boolean; durationSeconds: number; width?: number; height?: number }> {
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

export function campaignPreviewProxy(piece: CampaignPiece): Promise<{ ok: boolean; proxyPath: string; cached: boolean }> {
  return invoke('campaign_preview_proxy', {
    request: { sourcePath: piece.sourcePath, start: piece.start, end: piece.end },
  })
}

export function campaignRenderOne(request: {
  outputDir: string
  fileName: string
  piecePaths: string[]
  pieceDurations?: number[]
  captions: { start: number; end: number; text: string }[]
  description: string
  variation?: RenderVariation
  showHookText?: boolean
  hookTextSeconds?: number
  musicPath?: string
  musicVolumePercent?: number
  musicFadeSeconds?: number
}): Promise<{ ok: boolean; outputPath: string; descriptionPath: string; coverPath?: string }> {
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

/**
 * Setujui massal potongan yang masih menunggu review.
 * minScore 0 = setujui semua yang menunggu; 80 = hanya skor >= 80.
 * Keputusan lama tidak ditimpa: yang sudah Dibuang tetap dibuang dan
 * yang sudah Disetujui tetap disetujui. Tanda duplikat tidak dihapus —
 * duplicatePieceIds dihitung dari teks/skor, bukan status, jadi potongan
 * mirip yang ikut disetujui tetap tampil berlabel MIRIP/DUPLIKAT dan
 * masih bisa dibuang manual sesudahnya. Hasilnya masuk state pieces
 * yang tersimpan otomatis (localStorage) oleh panel.
 */
export function approvePieces(pieces: CampaignPiece[], minScore = 0): CampaignPiece[] {
  return pieces.map((piece) => (
    piece.status === 'pending' && piece.score >= minScore
      ? { ...piece, status: 'approved' as const }
      : piece
  ))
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
/** Keadaan bar progress sesudah proses panjang dibatalkan pengguna. */
export interface CampaignProgressState {
  label: string
  total: number
  done: number
  ok: number
  failed: number
  current: string
  state: 'running' | 'done' | 'failed' | 'cancelled'
}

export function cancelledProgress(
  label: string, total: number, done: number, ok: number, failed: number,
): CampaignProgressState {
  return { label, total, done, ok, failed, current: '', state: 'cancelled' }
}

/** Ringkasan batal: yang beres tersimpan, sisanya bisa dilanjut tanpa ulang. */
export function cancelSummary(label: string, total: number, done: number, ok: number, failed: number): string {
  const remaining = Math.max(0, total - done)
  return `${label} dibatalkan: ${ok} berhasil dan tersimpan`
    + (failed ? `, ${failed} gagal` : '')
    + `, ${remaining} belum diproses. Klik lagi buat lanjut — yang sudah beres tidak diulang.`
}

export function sanitizeSavedStatus(status: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(status).map(([path, text]) => [
    path,
    /mentranskrip|memproses|merender|membenerin transkrip|mengoreksi transkrip|menandai ulang/i.test(text)
      ? 'Terputus saat app ditutup — klik Proses semua untuk lanjut dari sini'
      : text,
  ]))
}


const overlapSeconds = (a: { start: number; end: number }, b: { start: number; end: number }) =>
  Math.max(0, Math.min(a.end, b.end) - Math.max(a.start, b.start))

/**
 * Sesudah transkrip dibenerin dan ditandai ulang, keputusan review lama
 * jangan hilang: potongan baru yang tumpang tindih potongan lama mewarisi
 * Setuju/Buang. cutPath hanya ikut bila rentangnya persis sama, karena
 * file potongan mentah lama tidak cocok untuk rentang baru.
 */
export function preservePieceDecisions(
  oldPieces: CampaignPiece[],
  freshPieces: CampaignPiece[],
): CampaignPiece[] {
  const usedCutPaths = new Set<string>()
  return freshPieces.map((fresh) => {
    const candidates = oldPieces
      .filter((old) => old.sourcePath === fresh.sourcePath)
      .map((old) => ({ old, overlap: overlapSeconds(old, fresh) }))
      .filter(({ old, overlap }) => overlap >= Math.min(old.end - old.start, fresh.end - fresh.start) * 0.5)
      .sort((a, b) =>
        Number(b.old.role === fresh.role) - Number(a.old.role === fresh.role)
        || b.overlap - a.overlap)
    const match = candidates[0]?.old
    if (!match) return fresh
    const sameRange = Math.abs(match.start - fresh.start) < 0.05 && Math.abs(match.end - fresh.end) < 0.05
    const cutPath = sameRange && match.cutPath && !usedCutPaths.has(match.cutPath)
      ? match.cutPath
      : undefined
    if (cutPath) usedCutPaths.add(cutPath)
    return {
      ...fresh,
      status: match.status,
      quality: fresh.quality ?? match.quality,
      sourceHeight: fresh.sourceHeight ?? match.sourceHeight,
      ...(cutPath ? { cutPath } : {}),
    }
  })
}

/**
 * Cadangan bila tandai ulang AI gagal: peran/rentang/keputusan potongan
 * tetap, teks dan caption diperbarui dari transkrip yang sudah dibenerin.
 */
export function refreshPieceTextFromSegments(
  pieces: CampaignPiece[],
  sourcePath: string,
  segments: TranscriptSegment[],
): CampaignPiece[] {
  return pieces.map((piece) => {
    if (piece.sourcePath !== sourcePath) return piece
    const overlapping = segments.filter((segment) => segment.start < piece.end && segment.end > piece.start)
    if (!overlapping.length) return piece
    return {
      ...piece,
      text: overlapping.map((segment) => segment.text).join(' ').trim(),
      captions: overlapping.flatMap((segment) => captionsFromSegment(segment, piece.start)),
    }
  })
}
