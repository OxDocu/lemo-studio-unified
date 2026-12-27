/**
 * Pemetaan waktu caption satu lembar (tahap pertama).
 *
 * Masalah: caption ditranskrip pada satu garis waktu, lalu pengguna
 * memotong video, membuang hening, atau mengedit voice over
 * (hapus/tempel/duplikat/trim). Tanpa pemetaan eksplisit caption
 * bergeser diam-diam. Modul ini murni (tanpa DOM/Tauri) supaya bisa
 * di-unit-test: setiap hasil edit dinyatakan sebagai daftar potongan
 * (TimePiece) yang memetakan rentang waktu sumber ke posisi di garis
 * waktu hasil, lalu kata/segmen transkrip dipetakan melewatinya.
 *
 * Aturan aman:
 * - Kata yang bagiannya terhapus dipotong ke sisa yang masih ada.
 * - Kata yang seluruhnya terhapus dibuang, bukan ditebak posisinya.
 * - Potongan duplikat menghasilkan kata duplikat di posisi barunya,
 *   sama seperti suara yang memang terdengar dua kali.
 * - Segmen yang kata-katanya terpencar ke rentang tak bersambungan
 *   dipecah menjadi beberapa segmen.
 */

import type { KeepSegment, ManualClip } from './audioEdit.ts'
import type { TranscriptSegment, TranscriptWord } from './transcript.ts'
import { segmentOffsets, type EditorSegment } from './videoEditorTimeline.ts'

const EPS = 1e-9

export interface TimePiece {
  /** Rentang pada garis waktu sumber (detik). */
  sourceStart: number
  sourceEnd: number
  /** Posisi mulai potongan ini di garis waktu hasil (detik). */
  timelineStart: number
  /** Kecepatan putar potongan; 2 = dua kali lebih cepat, durasi hasil separuh. */
  speed?: number
}

export interface MappedRange {
  start: number
  end: number
}

function pieceSpeed(piece: TimePiece): number {
  return piece.speed && piece.speed > 0 ? piece.speed : 1
}

export function pieceTimelineSeconds(piece: TimePiece): number {
  return Math.max(0, piece.sourceEnd - piece.sourceStart) / pieceSpeed(piece)
}

/** Durasi total garis waktu hasil dari daftar potongan. */
export function piecesDuration(pieces: TimePiece[]): number {
  return pieces.reduce((max, piece) => Math.max(max, piece.timelineStart + pieceTimelineSeconds(piece)), 0)
}

/**
 * Potongan dari rencana buang hening / keepSegments: rentang sumber
 * yang disimpan disusun rapat berurutan. `offsetSeconds` posisi mulai
 * di timeline (mis. voice over ditaruh mulai detik tertentu) dan
 * `speed` kecepatan putar keseluruhannya.
 */
export function piecesFromKeepSegments(
  keep: KeepSegment[],
  options: { offsetSeconds?: number; speed?: number } = {},
): TimePiece[] {
  const speed = options.speed && options.speed > 0 ? options.speed : 1
  let cursor = options.offsetSeconds ?? 0
  const pieces: TimePiece[] = []
  for (const segment of keep) {
    if (segment.end - segment.start <= EPS) continue
    pieces.push({ sourceStart: segment.start, sourceEnd: segment.end, timelineStart: cursor, speed })
    cursor += (segment.end - segment.start) / speed
  }
  return pieces
}

/**
 * Potongan dari klip manual Bersihkan Audio (hapus/tempel/duplikat/
 * trim/hening buatan). Klip hening buatan tidak memetakan suara apa
 * pun, tetapi tetap memakan durasi di hasil sehingga kata sesudahnya
 * bergeser. Urutan klip dipertahankan persis, termasuk duplikat.
 */
export function piecesFromManualClips(
  clips: ManualClip[],
  options: { offsetSeconds?: number; speed?: number } = {},
): TimePiece[] {
  const speed = options.speed && options.speed > 0 ? options.speed : 1
  let cursor = options.offsetSeconds ?? 0
  const pieces: TimePiece[] = []
  for (const clip of clips) {
    const duration = Math.max(0, clip.sourceEnd - clip.sourceStart)
    if (duration <= EPS) continue
    if (!clip.silence) {
      pieces.push({ sourceStart: clip.sourceStart, sourceEnd: clip.sourceEnd, timelineStart: cursor, speed })
    }
    cursor += duration / speed
  }
  return pieces
}

/**
 * Potongan dari segmen timeline Edit Video: trim (start/end), speed,
 * dan overlap transisi diperhitungkan memakai offset yang sama dengan
 * preview/render. Kata di daerah overlap transisi muncul pada kedua
 * segmen yang bertumpuk, sama seperti gambar/suara yang memang
 * bertumpuk saat transisi.
 */
export function piecesFromEditorSegments(segments: EditorSegment[]): TimePiece[] {
  const offsets = segmentOffsets(segments)
  return segments
    .map((segment, index) => ({
      sourceStart: segment.startSeconds,
      sourceEnd: segment.endSeconds,
      timelineStart: offsets[index],
      speed: segment.speed > 0 ? segment.speed : 1,
    }))
    .filter((piece) => piece.sourceEnd - piece.sourceStart > EPS)
}

/**
 * Petakan satu rentang waktu sumber ke garis waktu hasil. Hasil bisa
 * kosong (rentang terhapus), satu rentang (kasus biasa), atau banyak
 * rentang (rentang melewati sambungan potongan atau sumbernya
 * diduplikat). Rentang yang bersambungan digabung.
 */
export function mapSourceRangeToTimeline(pieces: TimePiece[], start: number, end: number): MappedRange[] {
  if (end - start <= EPS) return []
  const ranges: MappedRange[] = []
  for (const piece of pieces) {
    const overlapStart = Math.max(start, piece.sourceStart)
    const overlapEnd = Math.min(end, piece.sourceEnd)
    if (overlapEnd - overlapStart <= EPS) continue
    const speed = pieceSpeed(piece)
    ranges.push({
      start: piece.timelineStart + (overlapStart - piece.sourceStart) / speed,
      end: piece.timelineStart + (overlapEnd - piece.sourceStart) / speed,
    })
  }
  ranges.sort((a, b) => a.start - b.start)
  const merged: MappedRange[] = []
  for (const range of ranges) {
    const last = merged[merged.length - 1]
    if (last && range.start <= last.end + 1e-6) {
      last.end = Math.max(last.end, range.end)
    } else {
      merged.push({ ...range })
    }
  }
  return merged
}

/** Petakan satu titik waktu sumber; null bila titik itu terhapus. */
export function mapSourceTimeToTimeline(pieces: TimePiece[], time: number): number | null {
  for (const piece of pieces) {
    if (time >= piece.sourceStart - EPS && time <= piece.sourceEnd + EPS) {
      return piece.timelineStart + (time - piece.sourceStart) / pieceSpeed(piece)
    }
  }
  return null
}

interface MappedWord extends TranscriptWord {
  /** Urutan kata asal, untuk memecah segmen yang terpencar. */
  sourceIndex: number
}

/**
 * Petakan seluruh transkrip melewati potongan hasil edit.
 *
 * Kata dipetakan satu-satu (sinkron kata-per-kata dipertahankan).
 * Segmen tanpa kata dipetakan dari rentang segmennya. Segmen yang
 * hasil petanya terpencar (mis. bagian tengah dihapus lalu sisanya
 * jauh, atau duplikat) dipecah; id pecahan diberi akhiran `#2`, dst.
 */
export function remapTranscriptThroughPieces(
  segments: TranscriptSegment[],
  pieces: TimePiece[],
): TranscriptSegment[] {
  const out: TranscriptSegment[] = []
  for (const segment of segments) {
    if (segment.words.length === 0) {
      const ranges = mapSourceRangeToTimeline(pieces, segment.start, segment.end)
      ranges.forEach((range, index) => {
        out.push({
          ...segment,
          id: index === 0 ? segment.id : `${segment.id}#${index + 1}`,
          start: range.start,
          end: range.end,
          words: [],
        })
      })
      continue
    }

    const mapped: MappedWord[] = []
    segment.words.forEach((word, sourceIndex) => {
      for (const range of mapSourceRangeToTimeline(pieces, word.start, word.end)) {
        mapped.push({ ...word, start: range.start, end: range.end, sourceIndex })
      }
    })
    mapped.sort((a, b) => a.start - b.start || a.sourceIndex - b.sourceIndex)
    if (mapped.length === 0) continue

    // Kelompokkan kata yang berurutan sumbernya dan bersambungan
    // waktunya; lompatan sumber/waktu berarti segmen baru.
    const groups: MappedWord[][] = [[mapped[0]]]
    for (let i = 1; i < mapped.length; i++) {
      const prev = mapped[i - 1]
      const word = mapped[i]
      // Segmen pecah bila urutan kata sumber melompat (duplikat/tempel)
      // atau jeda hasil jauh lebih panjang dari jeda sumbernya
      // (sisipan/hening buatan di tengah), supaya caption tidak tampil
      // selama sisipan. Jeda yang menyusut (hapus/buang hening) aman.
      const sourceGap =
        segment.words[word.sourceIndex].start - segment.words[prev.sourceIndex].end
      const contiguous =
        word.sourceIndex === prev.sourceIndex + 1 &&
        word.start - prev.end <= Math.max(0.5, sourceGap + 0.5)
      if (contiguous) groups[groups.length - 1].push(word)
      else groups.push([word])
    }

    groups.forEach((group, index) => {
      const words = group.map(({ sourceIndex: _ignored, ...word }) => word)
      out.push({
        ...segment,
        id: index === 0 ? segment.id : `${segment.id}#${index + 1}`,
        start: words[0].start,
        end: words[words.length - 1].end,
        text: words.map((word) => word.word).join(' '),
        words,
      })
    })
  }
  return out.sort((a, b) => a.start - b.start)
}

/**
 * Apakah transkrip masih aman dipetakan, atau harus transkrip ulang?
 * Aman bila setiap kata yang masih terdengar terpetakan; kata yang
 * terhapus memang hilang dari hasil, itu bukan alasan transkrip ulang.
 * Tidak aman bila tidak ada potongan sama sekali padahal transkrip ada.
 */
export function transcriptMappingIsSafe(segments: TranscriptSegment[], pieces: TimePiece[]): boolean {
  if (segments.length === 0) return true
  return pieces.length > 0
}
