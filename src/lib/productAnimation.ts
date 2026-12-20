import { invoke } from '@tauri-apps/api/core'

/** Animasi foto 2D per scene; dipetakan ke filter FFmpeg di Rust. */
export type PhotoAnimation =
  | 'diam'
  | 'zoom-in'
  | 'zoom-out'
  | 'geser-kiri'
  | 'geser-kanan'
  | 'geser-atas'
  | 'geser-bawah'
  | 'putar'

export interface PhotoAnimationOption {
  value: PhotoAnimation
  label: string
  description: string
}

export const PHOTO_ANIMATION_OPTIONS: PhotoAnimationOption[] = [
  { value: 'zoom-in', label: 'Zoom masuk', description: 'Foto membesar perlahan (Ken Burns)' },
  { value: 'zoom-out', label: 'Zoom keluar', description: 'Foto mengecil perlahan dari dekat' },
  { value: 'geser-kiri', label: 'Geser kiri', description: 'Kamera bergeser ke kiri' },
  { value: 'geser-kanan', label: 'Geser kanan', description: 'Kamera bergeser ke kanan' },
  { value: 'geser-atas', label: 'Geser atas', description: 'Kamera bergeser ke atas' },
  { value: 'geser-bawah', label: 'Geser bawah', description: 'Kamera bergeser ke bawah' },
  { value: 'putar', label: 'Putar pelan', description: 'Foto berputar sangat pelan' },
  { value: 'diam', label: 'Diam', description: 'Foto diam tanpa gerakan' },
]

/** Transisi antar foto; dipetakan ke xfade FFmpeg di Rust. */
export type SceneTransition = 'none' | 'fade' | 'slide' | 'zoom' | 'blur'

export const SCENE_TRANSITION_OPTIONS: {
  value: SceneTransition
  label: string
}[] = [
  { value: 'fade', label: 'Fade (memudar)' },
  { value: 'slide', label: 'Geser (slide)' },
  { value: 'zoom', label: 'Zoom masuk' },
  { value: 'blur', label: 'Blur' },
  { value: 'none', label: 'Potong langsung' },
]

export type TextPosition = 'atas' | 'tengah' | 'bawah'

export const TEXT_POSITION_OPTIONS: { value: TextPosition; label: string }[] = [
  { value: 'atas', label: 'Atas' },
  { value: 'tengah', label: 'Tengah' },
  { value: 'bawah', label: 'Bawah (aman)' },
]

/**
 * 15 preset animasi teks caption-core. Daftar ini cerminan backend;
 * halaman Caption mengambil daftar resminya dari command, halaman ini
 * memakai daftar lokal supaya pilihan tetap tampil di luar Tauri.
 */
export const TEXT_ANIMATION_OPTIONS: { value: string; label: string }[] = [
  { value: 'pop', label: 'Pop' },
  { value: 'bounce', label: 'Memantul' },
  { value: 'typewriter', label: 'Mesin Tik' },
  { value: 'zoom-in', label: 'Zoom Masuk' },
  { value: 'slide-up', label: 'Geser Naik' },
  { value: 'highlight-kata', label: 'Sorot Kata' },
  { value: 'fade', label: 'Fade Halus' },
  { value: 'slide-left', label: 'Geser dari Kiri' },
  { value: 'slide-right', label: 'Geser dari Kanan' },
  { value: 'drop-down', label: 'Turun dari Atas' },
  { value: 'wiggle', label: 'Goyang' },
  { value: 'pulse', label: 'Berdenyut' },
  { value: 'word-by-word', label: 'Muncul per Kata' },
  { value: 'kinetik', label: 'Kinetik' },
  { value: 'underline-grow', label: 'Garis Bawah Tumbuh' },
]

export interface ProductScene {
  photoPath: string
  durationSeconds: number
  photoAnimation: PhotoAnimation
  /** Transisi ke scene berikutnya; diabaikan di scene terakhir. */
  transitionKind: SceneTransition
  transitionDurationSeconds: number
  text: string
  textAnimation: string
  textPosition: TextPosition
  /** Posisi bebas titik jangkar teks (%); null = ikut preset textPosition. */
  textX: number | null
  textY: number | null
  textAlign: 'kiri' | 'tengah' | 'kanan'
  /** Skala ukuran teks % dan rotasi derajat. */
  textScale: number
  textRotation: number
}

export interface ProductAnimationRequest {
  scenes: ProductScene[]
  audioPath: string | null
  outputPath: string
}

export interface ProductAnimationResult {
  ok: boolean
  outputPath: string
  sceneCount: number
  durationSeconds: number
  width: number
  height: number
  hasAudio: boolean
}

export function renderProductAnimation(
  request: ProductAnimationRequest,
): Promise<ProductAnimationResult> {
  return invoke<ProductAnimationResult>('render_product_animation', { request })
}
