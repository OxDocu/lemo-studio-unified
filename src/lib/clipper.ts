import { invoke } from '@tauri-apps/api/core'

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

export function clipperProbe(): Promise<ClipperProbe> {
  return invoke<ClipperProbe>('clipper_probe')
}

export function runClipper(
  request: RunClipperRequest,
): Promise<RunClipperResult> {
  return invoke<RunClipperResult>('run_clipper', { request })
}
