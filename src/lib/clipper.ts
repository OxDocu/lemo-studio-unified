import { invoke } from '@tauri-apps/api/core'
import type { TranscriptSegment } from './transcript'
import { getWhisperModel, getWhisperModelDir, type WhisperModel } from './whisperSettings'

export type ReframeEngine = 'single' | 'dual' | 'multi' | 'auto'

export interface ClipperProbe {
  ok: boolean
  ready: boolean
  python: string
  dependencies: Record<string, boolean>
  tools: Record<string, string | null>
  whisperModel: string
  modelCached: boolean
  missing: string[]
}

export interface RunClipperRequest {
  inputPath: string
  outputDir: string
  engine: ReframeEngine
  hookText: string | null
  clipDuration: number | null
  maxClips: number | null
  segments?: TranscriptSegment[] | null
  moments?: ClipMoment[] | null
  model?: WhisperModel
  modelDir?: string
}

export interface TranscriptResult {
  ok: boolean
  language: string
  model: string
  durationSeconds: number
  segments: TranscriptSegment[]
}

export interface ClipMoment {
  id: string
  start: number
  end: number
  score: number
  reason: string
  keyword: string | null
  title: string
}

export interface ClipperClip {
  path: string
  title: string | null
}

export interface RunClipperResult {
  ok: boolean
  outputDir: string
  clips: ClipperClip[]
  successClips: number
  totalClips: number
}

export function clipperProbe(model: WhisperModel = getWhisperModel()): Promise<ClipperProbe> {
  return invoke<ClipperProbe>('clipper_probe', { model, modelDir: getWhisperModelDir(model) })
}

export interface WhisperModelDirValidation {
  ok: boolean
  model: WhisperModel
  modelDir: string
  totalBytes: number
  files: string[]
}

export function validateWhisperModelDir(
  model: WhisperModel,
  modelDir: string,
): Promise<WhisperModelDirValidation> {
  return invoke<WhisperModelDirValidation>('whisper_validate_model_dir', { model, modelDir })
}

export function downloadWhisperModel(
  model: WhisperModel,
): Promise<WhisperModelDirValidation & { downloaded: boolean }> {
  return invoke('whisper_download_model', { model })
}

export function runClipper(
  request: RunClipperRequest,
): Promise<RunClipperResult> {
  const model = getWhisperModel()
  return invoke<RunClipperResult>('run_clipper', {
    request: { ...request, model, modelDir: getWhisperModelDir(model) },
  })
}

export function clipperTranscribe(
  inputPath: string,
  language = 'id',
  options: { model?: WhisperModel; modelDir?: string; initialPrompt?: string } = {},
): Promise<TranscriptResult> {
  const model = options.model ?? getWhisperModel()
  return invoke<TranscriptResult>('clipper_transcribe', {
    request: {
      inputPath,
      language,
      model,
      modelDir: options.modelDir ?? getWhisperModelDir(model),
      initialPrompt: options.initialPrompt ?? '',
    },
  })
}

export function clipperAnalyze(request: {
  segments: TranscriptSegment[]
  totalDuration: number
  clipDuration: number
  maxClips: number
}): Promise<{ ok: boolean; moments: ClipMoment[] }> {
  return invoke('clipper_analyze', { request })
}

export function clipperExtractAudio(inputPath: string): Promise<{ ok: boolean; audioPath: string }> {
  return invoke('clipper_extract_audio', { inputPath })
}
