import { invoke } from '@tauri-apps/api/core'
import { segmentsToWordsJson } from './captionExport.ts'
import {
  oneSheetSignature,
  voiceOverPlan,
  voiceOverSignature,
  type OneSheetProject,
} from './oneSheetProject.ts'
import type { AffiliateRenderResult } from './cinematicRenderer'
import type { PotongTranscriptAudio } from './videoEditor'

/** Voice over seperti dikirim ke backend: state edit, bukan file hasil. */
function backendVoiceOver(project: OneSheetProject) {
  const vo = project.voiceOver
  if (!vo) return null
  const plan = voiceOverPlan(vo)
  return {
    sourcePath: vo.sourcePath,
    sourceName: vo.sourceName,
    keepSegments: plan.processSegments,
    editedSeconds: plan.editedSeconds,
    startAtSeconds: vo.placement.startAtSeconds,
    volume: vo.placement.volume,
    speed: vo.placement.speed,
    signature: voiceOverSignature(project),
    humRemoval: vo.clean.humRemoval,
    noiseReduction: vo.clean.noiseReduction,
    breathReduction: vo.clean.breathReduction,
    eqPreset: vo.clean.eqPreset || null,
    compressorPreset: vo.clean.compressorPreset || null,
    mastering: vo.clean.mastering,
    targetLufs: vo.clean.targetLufs,
    maxTruePeakDbtp: vo.clean.maxTruePeakDbtp,
  }
}

function backendSegments(project: OneSheetProject) {
  return project.videoSegments.map((segment) => ({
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

/**
 * Audio transkrip dari garis waktu gabungan: voice over hasil edit
 * pada posisinya, atau suara bawaan hasil potongan. WAV VO memakai
 * cache signature yang sama dengan render final.
 */
export function oneSheetPrepareTranscriptAudio(
  project: OneSheetProject,
): Promise<PotongTranscriptAudio> {
  return invoke<PotongTranscriptAudio>('one_sheet_prepare_transcript_audio', {
    request: {
      segments: backendSegments(project),
      nativeAudio: project.nativeAudio,
      voiceOver: backendVoiceOver(project),
    },
  })
}

/**
 * Render final satu lembar: WAV VO mastering (cache signature) +
 * ASS sementara + satu FFmpeg timeline/mix/caption, video di-encode
 * sekali, hasil masuk Hasil Produksi.
 */
export function oneSheetRenderRequest(
  project: OneSheetProject,
  outputRoot = '',
) {
  const style = project.captionStyle
  const useCaption = style.useCaption && project.transcript.length > 0
  return {
      title: project.title,
    segments: backendSegments(project),
    // Musik + duplikat suara bawaan lepas sama-sama klip audio
    // tambahan di backend (mix pada startAtSeconds-nya).
    extraClips: [...project.musicClips, ...(project.nativeClips ?? [])].map(
      ({ trackId: _trackId, sourceDuration: _dur, ...clip }) => clip,
    ),
    nativeAudio: project.nativeAudio,
    voiceOver: backendVoiceOver(project),
    useCaption,
    wordsJson: useCaption ? segmentsToWordsJson(project.transcript) : '',
    presetId: style.presetId,
    useModel: style.useModel,
    useAnimation: style.useAnimation,
    animationId: style.animationId,
    boxAnimationId: style.boxAnimationId,
    xPercent: style.xPercent,
    yPercent: style.yPercent,
    align: style.align,
    scalePercent: style.scalePercent,
    wordsPerCaption: style.wordsPerCaption,
    cover: project.cover,
    description: project.transcript.map((line) => line.text).join(' '),
    outputRoot: outputRoot.trim(),
  }
}

export function oneSheetRender(
  project: OneSheetProject,
  outputRoot = '',
): Promise<AffiliateRenderResult> {
  return invoke<AffiliateRenderResult>('one_sheet_render', {
    request: oneSheetRenderRequest(project, outputRoot),
  })
}

export { oneSheetSignature }
