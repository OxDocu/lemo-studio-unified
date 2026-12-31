import { invoke, isTauri } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'

export interface CaptionPresetSummary {
  id: string
  name: string
  category: string
  fontFamily: string
  wordsPerLine: number
}

export function listCaptionPresets(): Promise<CaptionPresetSummary[]> {
  return invoke<CaptionPresetSummary[]>('list_caption_presets')
}

export function renderCaptionAss(
  wordsJson: string,
  presetId: string,
  width: number,
  height: number,
): Promise<string> {
  return invoke<string>('render_caption_ass', { wordsJson, presetId, width, height })
}

/** Preset animasi teks mandiri (pop, memantul, mesin tik, dst.). */
export interface TextAnimationPreset {
  id: string
  name: string
  description: string
}

export interface TextAnimationRenderOptions {
  presetId: string
  text: string
  startMs: number
  durationMs: number
  width: number
  height: number
  /** Ukuran font piksel kanvas; null = otomatis dari lebar kanvas. */
  fontSize: number | null
  /** Posisi vertikal tengah teks, persen dari tinggi kanvas. */
  yPercent: number
}

export function listTextAnimationPresets(): Promise<TextAnimationPreset[]> {
  return invoke<TextAnimationPreset[]>('list_text_animation_presets')
}

export function renderTextAnimationAss(
  options: TextAnimationRenderOptions,
): Promise<string> {
  return invoke<string>('render_text_animation_ass', { ...options })
}

// --- Alur Caption 4 langkah: video jadi -> transkrip -> model -> MP4 ------

/** Perataan caption terhadap titik jangkar xPercent. */
export type CaptionAlign = 'kiri' | 'tengah' | 'kanan'

export interface CaptionVideoProbe {
  durationSeconds: number
  width: number
  height: number
  fps: number
  hasAudio: boolean
}

/** Penempatan manual caption di frame, semua persen dari ukuran frame. */
export interface CaptionPlacement {
  /** Titik jangkar horizontal: tepi kiri / tengah / tepi kanan teks. */
  xPercent: number
  /** Titik tengah vertikal teks. Di atas 65 masuk zona keranjang produk. */
  yPercent: number
  align: CaptionAlign
  /** Skala ukuran font preset, 50-250 (%). */
  scalePercent: number
}

export interface RenderCaptionVideoRequest extends CaptionPlacement {
  inputPath: string
  outputPath: string
  wordsJson: string
  presetId: string
  /** Saklar model caption; false = gaya polos. */
  useModel: boolean
  /** Saklar animasi teks; true = animasi ikut terbakar ke MP4. */
  useAnimation: boolean
  /** Id animasi teks terpilih dari galeri. */
  animationId: string
  /** Id animasi kotak hidup; 'kotak-diam' = kotak model apa adanya. */
  boxAnimationId: string
  /** Kata per caption 1-7; kosong = bawaan model. */
  wordsPerCaption?: number
}

export interface RenderCaptionVideoResult {
  ok: boolean
  outputPath: string
  durationSeconds: number
  width: number
  height: number
  hasAudio: boolean
}

export interface CaptionRenderProgress {
  percent: number
}

export function probeCaptionVideo(path: string): Promise<CaptionVideoProbe> {
  return invoke<CaptionVideoProbe>('probe_caption_video', { path })
}

/** Render .ass dengan penempatan manual (untuk ekspor file sampingan). */
export function renderCaptionAssPlaced(options: {
  wordsJson: string
  presetId: string
  width: number
  height: number
  useModel: boolean
  useAnimation: boolean
  animationId: string
  boxAnimationId: string
  wordsPerCaption?: number
} & CaptionPlacement): Promise<string> {
  return invoke<string>('render_caption_ass_placed', { ...options })
}

/** Bakar caption ke video jadi MP4; progress lewat event di bawah. */
export function renderCaptionVideo(
  request: RenderCaptionVideoRequest,
): Promise<RenderCaptionVideoResult> {
  return invoke<RenderCaptionVideoResult>('render_caption_video', { request })
}

export function openCaptionOutputFolder(outputPath: string): Promise<void> {
  return invoke<void>('open_caption_output_folder', { outputPath })
}

/** Dengarkan progress render MP4. Di luar Tauri tidak melakukan apa-apa. */
export async function onCaptionRenderProgress(
  handler: (progress: CaptionRenderProgress) => void,
): Promise<() => void> {
  if (!isTauri()) return () => {}
  return listen<CaptionRenderProgress>('caption-render-progress', (event) => {
    handler(event.payload)
  })
}
