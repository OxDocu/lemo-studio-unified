import { invoke } from '@tauri-apps/api/core'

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
