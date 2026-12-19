import { invoke } from '@tauri-apps/api/core'

/**
 * Konverter image/audio/video (mode sederhana).
 * Backend: src-tauri/src/converter.rs — gambar via crate image,
 * audio/video via FFmpeg. Route halaman: /konverter.
 */

export type MediaKind = 'gambar' | 'audio' | 'video'
export type QualityPreset = 'tinggi' | 'standar' | 'kecil'

export const IMAGE_FORMATS = ['png', 'jpg', 'webp'] as const
export const AUDIO_FORMATS = ['wav', 'mp3', 'm4a', 'aac', 'ogg'] as const
/** Format audio yang diterima sebagai input (lebih luas dari output). */
export const AUDIO_INPUT_FORMATS = [
  'wav', 'mp3', 'm4a', 'aac', 'ogg', 'flac', 'opus', 'wma', 'aiff', 'aif',
] as const
export const VIDEO_FORMATS = ['mp4', 'mov', 'webm', 'mkv'] as const
/** Format video yang diterima sebagai input (termasuk AVI lama). */
export const VIDEO_INPUT_FORMATS = ['mp4', 'mov', 'webm', 'mkv', 'avi'] as const

/** Format tujuan per jenis file; video juga bisa diekstrak jadi MP3. */
export const TARGET_FORMATS: Record<MediaKind, string[]> = {
  gambar: [...IMAGE_FORMATS],
  audio: [...AUDIO_FORMATS],
  video: [...VIDEO_FORMATS, 'mp3'],
}

export const QUALITY_OPTIONS: { value: QualityPreset; label: string; hint: string }[] = [
  { value: 'tinggi', label: 'Tinggi', hint: 'Kualitas terbaik, file lebih besar' },
  { value: 'standar', label: 'Standar', hint: 'Seimbang, cocok untuk kebanyakan kebutuhan' },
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
export function suggestedOutputPath(inputPath: string, targetFormat: string): string {
  const trimmed = inputPath.trim()
  if (!trimmed || !targetFormat) return ''
  const dot = trimmed.lastIndexOf('.')
  const slash = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'))
  const base = dot > slash ? trimmed.slice(0, dot) : trimmed
  return `${base}.${targetFormat}`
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
