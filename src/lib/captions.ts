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
