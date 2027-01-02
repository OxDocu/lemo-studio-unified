import { invoke } from '@tauri-apps/api/core'

/**
 * Konverter image/audio/video (mode sederhana).
 * Backend: src-tauri/src/converter.rs — gambar via crate image,
 * audio/video via FFmpeg. Route halaman: /konverter.
 */

export type MediaKind = 'gambar' | 'audio' | 'video'
export type QualityPreset = 'tinggi' | 'standar' | 'kecil'

export const IMAGE_FORMATS = ['png', 'jpg', 'webp'] as const
export const AUDIO_FORMATS = ['wav16', 'wav24', 'mp3', 'm4a', 'aac', 'ogg'] as const
/** Format audio yang diterima sebagai input (lebih luas dari output). */
export const AUDIO_INPUT_FORMATS = [
  'wav', 'mp3', 'm4a', 'aac', 'ogg', 'flac', 'opus', 'wma', 'aiff', 'aif',
] as const
export const VIDEO_FORMATS = ['mp4', 'mov', 'webm', 'mkv'] as const
/** Format video yang diterima sebagai input (termasuk AVI lama). */
export const VIDEO_INPUT_FORMATS = ['mp4', 'mov', 'webm', 'mkv', 'avi'] as const

/** Format tujuan per jenis file; video juga bisa diambil suaranya jadi WAV 16/24-bit atau MP3. */
export const TARGET_FORMATS: Record<MediaKind, string[]> = {
  gambar: [...IMAGE_FORMATS],
  audio: [...AUDIO_FORMATS],
  video: [...VIDEO_FORMATS, 'wav16', 'wav24', 'mp3'],
}

/** Bawaan konverter: kualitas tinggi agar MOV → MP4 tidak turun kelihatan. */
export const DEFAULT_QUALITY: QualityPreset = 'tinggi'

export const QUALITY_OPTIONS: { value: QualityPreset; label: string; hint: string }[] = [
  { value: 'tinggi', label: 'Tinggi (bawaan)', hint: 'Nyaris sama aslinya, video CRF 16, file lebih besar' },
  { value: 'standar', label: 'Standar', hint: 'File lebih kecil, video CRF 23' },
  { value: 'kecil', label: 'Kecil', hint: 'File sekecil mungkin, kualitas turun sedikit' },
]

/** Ekstensi file (huruf kecil, tanpa titik); jpeg dinormalisasi jadi jpg. */
export function extensionOf(path: string): string {
  const name = path.trim().split(/[\\/]/).pop() ?? ''
  const dot = name.lastIndexOf('.')
  if (dot <= 0) return ''
  const ext = name.slice(dot + 1).toLowerCase()
  return ext === 'jpeg' ? 'jpg' : ext
}

/** Jenis media dari ekstensi path; null bila tidak dikenal. */
export function kindOfPath(path: string): MediaKind | null {
  const ext = extensionOf(path)
  if ((IMAGE_FORMATS as readonly string[]).includes(ext)) return 'gambar'
  if ((AUDIO_INPUT_FORMATS as readonly string[]).includes(ext)) return 'audio'
  if ((VIDEO_INPUT_FORMATS as readonly string[]).includes(ext)) return 'video'
  return null
}

/** Nama file hasil yang disarankan: nama input + ekstensi baru. */
/** Ekstensi file hasil; WAV 16/24-bit sama-sama berakhiran .wav. */
export function outputExtensionOf(targetFormat: string): string {
  return targetFormat === 'wav16' || targetFormat === 'wav24' ? 'wav' : targetFormat
}

/** Label format tujuan yang enak dibaca di antrean. */
export function targetFormatLabel(targetFormat: string): string {
  if (targetFormat === 'wav16') return 'WAV 16-bit'
  if (targetFormat === 'wav24') return 'WAV 24-bit'
  return `.${targetFormat.toUpperCase()}`
}

export function suggestedOutputPath(inputPath: string, targetFormat: string): string {
  const trimmed = inputPath.trim()
  if (!trimmed || !targetFormat) return ''
  const dot = trimmed.lastIndexOf('.')
  const slash = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'))
  const base = dot > slash ? trimmed.slice(0, dot) : trimmed
  return `${base}.${outputExtensionOf(targetFormat)}`
}

export interface ConvertMediaRequest {
  inputPath: string
  outputPath: string
  targetFormat: string
  quality: QualityPreset
}

export interface ConvertMediaResult {
  ok: boolean
  inputPath: string
  outputPath: string
  kind: MediaKind
  sourceFormat: string
  targetFormat: string
  quality: QualityPreset
  outputBytes: number
  note: string | null
}

export function convertMedia(
  request: ConvertMediaRequest,
): Promise<ConvertMediaResult> {
  return invoke<ConvertMediaResult>('convert_media', { request })
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

/** Pilihan format tujuan batch; 'otomatis' mengikuti jenis file. */
export const BATCH_TARGET_OPTIONS: { value: string; label: string }[] = [
  { value: 'otomatis', label: 'Otomatis (video → MP4, audio → MP3, gambar → JPG)' },
  { value: 'mp4', label: 'MP4 (video)' },
  { value: 'mov', label: 'MOV (video)' },
  { value: 'webm', label: 'WEBM (video)' },
  { value: 'mkv', label: 'MKV (video)' },
  { value: 'wav16', label: 'WAV 16-bit (ambil suara video — umum, kompatibel)' },
  { value: 'wav24', label: 'WAV 24-bit (ambil suara video — paling bersih buat diedit)' },
  { value: 'mp3', label: 'MP3 (ambil suara video — file lebih kecil)' },
  { value: 'm4a', label: 'M4A (audio)' },
  { value: 'aac', label: 'AAC (audio)' },
  { value: 'ogg', label: 'OGG (audio)' },
  { value: 'png', label: 'PNG (gambar)' },
  { value: 'jpg', label: 'JPG (gambar)' },
  { value: 'webp', label: 'WEBP (gambar)' },
]

export interface BatchPlanItem {
  inputPath: string
  kind: MediaKind | null
  sourceFormat: string
  targetFormat: string
  outputPath: string
  /** Terisi bila file dilewati (sudah format tujuan / tidak cocok). */
  skipReason: string
}

function separatorOf(path: string): string {
  return path.includes('\\') ? '\\' : '/'
}

function dirOf(path: string): string {
  const slash = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
  return slash >= 0 ? path.slice(0, slash) : ''
}

function baseNameOf(path: string): string {
  const name = path.trim().split(/[\\/]/).pop() ?? ''
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(0, dot) : name
}

/**
 * Rencana batch murni: dedupe input, tentukan format tujuan per file,
 * nama hasil di folder tujuan (atau folder asal), tidak menimpa input
 * maupun hasil file lain dalam antrean yang sama.
 */
export function planBatch(
  inputPaths: string[],
  targetChoice: string,
  outputDir: string,
): BatchPlanItem[] {
  const seen = new Set<string>()
  const taken = new Set<string>()
  const items: BatchPlanItem[] = []
  for (const raw of inputPaths) {
    const inputPath = raw.trim()
    if (!inputPath || seen.has(inputPath.toLowerCase())) continue
    seen.add(inputPath.toLowerCase())
    const kind = kindOfPath(inputPath)
    const sourceFormat = extensionOf(inputPath)
    if (!kind) {
      items.push({
        inputPath, kind, sourceFormat, targetFormat: '', outputPath: '',
        skipReason: 'Format belum didukung konverter.',
      })
      continue
    }
    const targetFormat = targetChoice === 'otomatis'
      ? (kind === 'video' ? 'mp4' : kind === 'audio' ? 'mp3' : 'jpg')
      : targetChoice
    if (!TARGET_FORMATS[kind].includes(targetFormat)) {
      items.push({
        inputPath, kind, sourceFormat, targetFormat, outputPath: '',
        skipReason: `File ${kind} .${sourceFormat} tidak bisa jadi ${targetFormatLabel(targetFormat)}.`,
      })
      continue
    }
    if (sourceFormat === targetFormat) {
      items.push({
        inputPath, kind, sourceFormat, targetFormat, outputPath: '',
        skipReason: `Sudah .${targetFormat}, tidak perlu dikonversi.`,
      })
      continue
    }
    const dir = outputDir.trim() || dirOf(inputPath)
    const sep = separatorOf(dir || inputPath)
    const base = baseNameOf(inputPath)
    const outputExtension = outputExtensionOf(targetFormat)
    let candidate = dir ? `${dir}${sep}${base}.${outputExtension}` : `${base}.${outputExtension}`
    let suffix = 1
    while (
      candidate.toLowerCase() === inputPath.toLowerCase()
      || taken.has(candidate.toLowerCase())
    ) {
      suffix += 1
      const tag = suffix === 2 ? '-hasil' : `-hasil-${suffix - 1}`
      candidate = dir ? `${dir}${sep}${base}${tag}.${outputExtension}` : `${base}${tag}.${outputExtension}`
    }
    taken.add(candidate.toLowerCase())
    items.push({
      inputPath, kind, sourceFormat, targetFormat,
      outputPath: candidate, skipReason: '',
    })
  }
  return items
}
