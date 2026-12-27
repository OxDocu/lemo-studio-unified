import { invoke, isTauri } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import type { CaptionAlign, CaptionVideoProbe } from './captions'
import type { AffiliateRenderResult } from './cinematicRenderer'
import type { EditorSegment, ExtraClip, NativeAudioSettings } from './videoEditorTimeline'

export type { EditorSegment, EditorTransitionKind, ExtraClip, ExtraTrack, ExtraTrackKind, NativeAudioSettings } from './videoEditorTimeline'

/** Bagian seperti dikirim ke backend (tanpa durasi sumber). */
function backendSegments(segments: EditorSegment[]) {
  return segments.map((segment) => ({
    id: segment.id,
    sourcePath: segment.sourcePath,
    sourceName: segment.sourceName,
    startSeconds: segment.startSeconds,
    endSeconds: segment.endSeconds,
    speed: segment.speed,
    volume: segment.volume,
    transitionAfter: segment.transitionAfter,
    transitionSeconds: segment.transitionSeconds,
    adjust: segment.adjust,
  }))
}

/** Probe video bahan; backend sekalian membuka izin pratinjau file itu. */
export function potongProbeVideo(path: string): Promise<CaptionVideoProbe> {
  return invoke<CaptionVideoProbe>('potong_probe_video', { path })
}

export interface PotongTranscriptAudio {
  audioPath: string
  durationSeconds: number
}

/**
 * Render audio gabungan garis waktu hasil potongan (WAV sementara).
 * Transkrip Whisper mendengar file ini, jadi timing kata mengikuti
 * potongan + kecepatan + transisi, bukan file asli.
 */
export function potongPrepareTranscriptAudio(
  segments: EditorSegment[],
  extraClips: ExtraClip[] = [],
  nativeAudio?: NativeAudioSettings,
): Promise<PotongTranscriptAudio> {
  return invoke<PotongTranscriptAudio>('potong_prepare_transcript_audio', {
    request: {
      segments: backendSegments(segments),
      extraClips: extraClips.map(({ trackId: _trackId, sourceDuration: _dur, ...clip }) => clip),
      nativeAudio,
    },
  })
}

export interface PotongSavedRecording {
  path: string
}

/** Simpan hasil rekam mic (base64) jadi file audio di komputer. */
export function potongSaveVoiceRecording(
  base64Data: string,
  mimeType: string,
): Promise<PotongSavedRecording> {
  return invoke<PotongSavedRecording>('potong_save_voice_recording', {
    request: { base64Data, mimeType },
  })
}

export interface PotongRenderRequest {
  title: string
  segments: EditorSegment[]
  extraClips: ExtraClip[]
  nativeAudio: NativeAudioSettings
  useCaption: boolean
  wordsJson: string
  presetId: string
  useModel: boolean
  useAnimation: boolean
  animationId: string
  boxAnimationId: string
  xPercent: number
  yPercent: number
  align: CaptionAlign
  scalePercent: number
  description: string
}

/** Render sekali jadi MP4, langsung masuk Hasil Produksi. */
export function potongRenderVideo(
  request: PotongRenderRequest,
): Promise<AffiliateRenderResult> {
  return invoke<AffiliateRenderResult>('potong_render_video', {
    request: {
      ...request,
      segments: backendSegments(request.segments),
      extraClips: request.extraClips.map(({ trackId: _trackId, sourceDuration: _dur, ...clip }) => clip),
    },
  })
}

export interface PotongProgress {
  phase: 'audio' | 'render' | 'caption' | 'selesai' | string
  percent: number
}

export async function onPotongProgress(
  handler: (progress: PotongProgress) => void,
): Promise<() => void> {
  if (!isTauri()) return () => {}
  return listen<PotongProgress>('potong-render-progress', (event) => {
    handler(event.payload)
  })
}

export interface PotongClipAssets {
  durationSeconds: number
  hasAudio: boolean
  framePaths: string[]
  peaks: number[]
}

/** Filmstrip thumbnail + waveform amplitudo asli (cache backend). */
export function potongClipAssets(path: string): Promise<PotongClipAssets> {
  return invoke<PotongClipAssets>('potong_clip_assets', { path })
}
