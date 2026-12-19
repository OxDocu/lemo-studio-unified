import { invoke } from '@tauri-apps/api/core'

export interface AudioPresetSummary {
  key: string
  name: string
  description: string
}

export interface AudioPresets {
  ok: boolean
  eqPresets: AudioPresetSummary[]
  compressorPresets: AudioPresetSummary[]
}

export interface AudioMetrics {
  sample_rate: number
  channels: number
  duration_seconds: number
  peak_dbfs: number | null
  rms_dbfs: number | null
  noise_floor_dbfs: number | null
  integrated_lufs: number | null
  true_peak_dbtp: number | null
  clipping_detected: boolean
}

export interface ProcessAudioRequest {
  inputPath: string
  outputPath: string
  humRemoval: boolean
  noiseReduction: boolean
  breathReduction: boolean
  eqPreset: string | null
  compressorPreset: string | null
  mastering: boolean
  targetLufs: number
  maxTruePeakDbtp: number
}

export interface ProcessAudioResult {
  ok: boolean
  outputPath: string
  steps: string[]
  before: AudioMetrics
  after: AudioMetrics
  mastering: Record<string, number | boolean> | null
}

export function listAudioPresets(): Promise<AudioPresets> {
  return invoke<AudioPresets>('list_audio_presets')
}

export function processAudio(
  request: ProcessAudioRequest,
): Promise<ProcessAudioResult> {
  return invoke<ProcessAudioResult>('process_audio', { request })
}
