import { invoke } from '@tauri-apps/api/core'
import { getWhisperModel, getWhisperModelDir } from './whisperSettings'
import type {
  AffiliateTextSync,
  AffiliateWorkflow,
  StoryboardScene,
  TextSyncScene,
  TextSyncWord,
} from '../types/affiliate'

export interface TranscriptWord {
  word: string
  start: number
  end: number
  probability?: number
}

export interface VoiceOverTranscript {
  ok: boolean
  language: string
  model: string
  durationSeconds: number
  words: TranscriptWord[]
}

interface TimedToken {
  text: string
  normalized: string
  start: number
  end: number
  matched: boolean
}

const round3 = (value: number) => Math.round(value * 1000) / 1000
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

export function splitWords(text: string): string[] {
  return String(text || '').split(/\s+/).map((word) => word.trim()).filter(Boolean)
}

/** Loose comparison form: case/punctuation/accent-insensitive, with a few
 * Indonesian/brand spelling folds (ZEEGY heard as "ziggy" still aligns). */
export function normalizeSyncWord(word: string): string {
  return word
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .replace(/ph/g, 'f')
    .replace(/sy/g, 's')
    .replace(/kh/g, 'k')
    .replace(/y/g, 'i')
    .replace(/q/g, 'k')
    .replace(/(.)\1+/g, '$1')
}

function levenshtein(a: string, b: string): number {
  const rows = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)])
  for (let j = 1; j <= b.length; j += 1) rows[0][j] = j
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      rows[i][j] = Math.min(
        rows[i - 1][j] + 1,
        rows[i][j - 1] + 1,
        rows[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      )
    }
  }
  return rows[a.length][b.length]
}

export function wordSimilarity(a: string, b: string): number {
  const left = normalizeSyncWord(a)
  const right = normalizeSyncWord(b)
  if (!left || !right) return 0
  if (left === right) return 1
  if (left.startsWith(right) || right.startsWith(left)) return 0.82
  return 1 - levenshtein(left, right) / Math.max(left.length, right.length)
}

/**
 * Global sequence alignment (Needleman-Wunsch) of expected script words to
 * heard transcript words. Returns one timing per expected word; words that
 * could not be aligned get interpolated times and matched=false.
 */
export function alignExpectedWords(
  expected: string[],
  heard: TranscriptWord[],
  spanStart: number,
  spanEnd: number,
): TimedToken[] {
  const cleanHeard = heard
    .filter((word) => Number.isFinite(word.start) && Number.isFinite(word.end) && word.end >= word.start)
    .map((word) => ({ ...word, normalized: normalizeSyncWord(word.word) }))
    .filter((word) => word.normalized)
  const n = expected.length
  const m = cleanHeard.length
  const aligned: Array<{ start: number; end: number; matched: boolean } | null> = Array(n).fill(null)

  if (n && m) {
    const gap = -0.72
    const score: number[][] = Array.from({ length: n + 1 }, () => Array(m + 1).fill(0))
    const move: string[][] = Array.from({ length: n + 1 }, () => Array(m + 1).fill(''))
    for (let i = 1; i <= n; i += 1) { score[i][0] = i * gap; move[i][0] = 'up' }
    for (let j = 1; j <= m; j += 1) { score[0][j] = j * gap; move[0][j] = 'left' }
    for (let i = 1; i <= n; i += 1) {
      for (let j = 1; j <= m; j += 1) {
        const similarity = wordSimilarity(expected[i - 1], cleanHeard[j - 1].word)
        // Brand names and loanwords are often heard approximately; the
        // surrounding exact words anchor them in sequence.
        const pairScore = similarity >= 0.42 ? similarity * 2.2 : -1.25
        const options: Array<[number, string]> = [
          [score[i - 1][j - 1] + pairScore, 'diag'],
          [score[i - 1][j] + gap, 'up'],
          [score[i][j - 1] + gap, 'left'],
        ]
        options.sort((a, b) => b[0] - a[0])
        score[i][j] = options[0][0]
        move[i][j] = options[0][1]
      }
    }
    let i = n
    let j = m
    while (i > 0 || j > 0) {
      const step = i === 0 ? 'left' : j === 0 ? 'up' : move[i][j]
      if (step === 'diag') {
        const similarity = wordSimilarity(expected[i - 1], cleanHeard[j - 1].word)
        if (similarity >= 0.42) {
          aligned[i - 1] = {
            start: cleanHeard[j - 1].start,
            end: Math.max(cleanHeard[j - 1].end, cleanHeard[j - 1].start + 0.08),
            matched: similarity >= 0.72,
          }
        }
        i -= 1
        j -= 1
      } else if (step === 'up') {
        i -= 1
      } else {
        j -= 1
      }
    }
  }

  // Interpolate unmatched words between matched neighbours (or the span).
  const result: TimedToken[] = []
  for (let index = 0; index < n; index += 1) {
    const hit = aligned[index]
    if (hit) {
      result.push({
        text: expected[index],
        normalized: normalizeSyncWord(expected[index]),
        start: hit.start,
        end: hit.end,
        matched: hit.matched,
      })
      continue
    }
    let prevIndex = index - 1
    while (prevIndex >= 0 && !aligned[prevIndex]) prevIndex -= 1
    let nextIndex = index + 1
    while (nextIndex < n && !aligned[nextIndex]) nextIndex += 1
    const from = prevIndex >= 0 ? aligned[prevIndex]!.end : spanStart
    const to = nextIndex < n ? aligned[nextIndex]!.start : spanEnd
    const slots = (nextIndex - prevIndex - 1) || 1
    const slot = index - prevIndex - 1
    const width = Math.max(0.08, (to - from) / slots)
    const start = from + width * slot
    result.push({
      text: expected[index],
      normalized: normalizeSyncWord(expected[index]),
      start,
      end: Math.min(to, start + width),
      matched: false,
    })
  }
  return enforceMonotonic(result, spanStart, spanEnd)
}

function enforceMonotonic(words: TimedToken[], spanStart: number, spanEnd: number): TimedToken[] {
  let cursor = spanStart
  return words.map((word) => {
    const start = clamp(Math.max(word.start, cursor), spanStart, Math.max(spanStart, spanEnd - 0.05))
    const end = clamp(Math.max(word.end, start + 0.05), start + 0.05, Math.max(start + 0.05, spanEnd))
    cursor = start + 0.01
    return { ...word, start: round3(start), end: round3(end) }
  })
}

function sceneNarrationWords(scene: StoryboardScene): string[] {
  const narration = splitWords(scene.narration)
  if (narration.length) return narration
  return splitWords(scene.onScreenText || scene.title)
}

function mapOnScreenWords(scene: StoryboardScene, narration: TimedToken[]): TextSyncWord[] {
  const onScreen = splitWords(scene.onScreenText || scene.title)
  if (!onScreen.length) return []
  if (!narration.length) return []
  const spanStart = narration[0].start
  const spanEnd = narration[narration.length - 1].end
  const heard: TranscriptWord[] = narration.map((word) => ({
    word: word.text,
    start: word.start,
    end: word.end,
  }))
  return alignExpectedWords(onScreen, heard, spanStart, spanEnd).map((word) => ({
    text: word.text,
    start: word.start,
    end: word.end,
    matched: word.matched,
  }))
}

function buildSync(
  workflow: AffiliateWorkflow,
  narrationByScene: TimedToken[][],
  source: AffiliateTextSync['source'],
  extra: Partial<AffiliateTextSync> = {},
): AffiliateTextSync {
  const scenes: TextSyncScene[] = workflow.scenes.map((scene, index) => {
    const narration = narrationByScene[index] ?? []
    const fallbackStart = workflow.scenes.slice(0, index).reduce((sum, item) => sum + item.duration, 0)
    const start = narration.length ? narration[0].start : fallbackStart
    const end = narration.length ? narration[narration.length - 1].end : fallbackStart + scene.duration
    return {
      sceneId: scene.id,
      start: round3(start),
      end: round3(Math.max(end, start + 0.2)),
      words: mapOnScreenWords(scene, narration),
    }
  })
  const allWords = scenes.flatMap((scene) => scene.words)
  return {
    enabled: true,
    source,
    voiceOverAssetId: workflow.audio.voiceOver?.id ?? '',
    matchedWords: allWords.filter((word) => word.matched).length,
    totalWords: allWords.length,
    scenes,
    createdAt: Date.now(),
    ...extra,
  }
}

/** Build sync data from a real Whisper transcript. */
export function buildWhisperTextSync(
  workflow: AffiliateWorkflow,
  transcript: VoiceOverTranscript,
): AffiliateTextSync {
  const expectedByScene = workflow.scenes.map(sceneNarrationWords)
  const expected = expectedByScene.flat()
  const duration = Math.max(
    transcript.durationSeconds || 0,
    ...transcript.words.map((word) => word.end),
    0.1,
  )
  const aligned = alignExpectedWords(expected, transcript.words, 0, duration)
  const narrationByScene: TimedToken[][] = []
  let cursor = 0
  for (const words of expectedByScene) {
    narrationByScene.push(aligned.slice(cursor, cursor + words.length))
    cursor += words.length
  }
  return buildSync(workflow, narrationByScene, 'whisper', {
    model: transcript.model,
    language: transcript.language,
  })
}

/**
 * Honest fallback: no listening involved. Words are spread over each
 * scene's storyboard duration proportionally to word length.
 */
export function buildEstimateTextSync(workflow: AffiliateWorkflow): AffiliateTextSync {
  let sceneStart = 0
  const narrationByScene = workflow.scenes.map((scene) => {
    const words = sceneNarrationWords(scene)
    const weights = words.map((word) => Math.max(2, normalizeSyncWord(word).length))
    const totalWeight = weights.reduce((sum, weight) => sum + weight, 0) || 1
    let cursor = sceneStart + Math.min(0.25, scene.duration * 0.06)
    const usable = Math.max(0.4, scene.duration - (cursor - sceneStart) - 0.25)
    const timed = words.map((word, index) => {
      const width = (usable * weights[index]) / totalWeight
      const token: TimedToken = {
        text: word,
        normalized: normalizeSyncWord(word),
        start: cursor,
        end: cursor + width,
        matched: false,
      }
      cursor += width
      return token
    })
    sceneStart += scene.duration
    return timed
  })
  const sync = buildSync(workflow, narrationByScene, 'estimate')
  return { ...sync, matchedWords: 0 }
}

/** Sync data is only usable while it still belongs to the current VO/scenes. */
export function activeTextSync(workflow: AffiliateWorkflow): AffiliateTextSync | null {
  const sync = workflow.textSync
  if (!sync?.enabled || !workflow.audio.voiceOver) return null
  if (sync.voiceOverAssetId !== workflow.audio.voiceOver.id) return null
  if (sync.scenes.length !== workflow.scenes.length) return null
  if (sync.scenes.some((scene, index) => scene.sceneId !== workflow.scenes[index].id)) return null
  return sync
}

export interface SyncSceneTiming {
  sceneId: string
  /** Absolute render seconds (voice-over offset included). */
  start: number
  end: number
  duration: number
  words: TextSyncWord[]
}

/**
 * Convert stored speech spans into render scene boundaries. The boundary
 * sits in the pause between scenes so the photo changes while nobody is
 * mid-word; the last scene holds briefly after the final word.
 */
export function syncSceneTimings(workflow: AffiliateWorkflow): SyncSceneTiming[] | null {
  const sync = activeTextSync(workflow)
  if (!sync) return null
  const offset = workflow.audio.voiceOverStartOffsetMs / 1000
  const boundaries: number[] = [0]
  for (let index = 1; index < sync.scenes.length; index += 1) {
    const previous = sync.scenes[index - 1]
    const current = sync.scenes[index]
    const gap = Math.max(0, current.start - previous.end)
    const boundary = previous.end + Math.min(0.35, gap * 0.5) + offset
    boundaries.push(Math.max(boundaries[index - 1] + 0.4, boundary))
  }
  const total = Math.max(
    boundaries[boundaries.length - 1] + 0.4,
    (sync.scenes[sync.scenes.length - 1]?.end ?? 0) + offset + 0.45,
  )
  return sync.scenes.map((scene, index) => {
    const start = boundaries[index]
    const end = index + 1 < boundaries.length ? boundaries[index + 1] : total
    return {
      sceneId: scene.sceneId,
      start: round3(start),
      end: round3(end),
      duration: round3(Math.max(0.4, end - start)),
      words: scene.words.map((word) => ({
        ...word,
        start: round3(word.start + offset),
        end: round3(word.end + offset),
      })),
    }
  })
}

export function syncTotalDuration(workflow: AffiliateWorkflow): number | null {
  const timings = syncSceneTimings(workflow)
  return timings?.length ? timings[timings.length - 1].end : null
}

export function transcribeAffiliateVoiceOver(projectId: number): Promise<VoiceOverTranscript> {
  const model = getWhisperModel()
  return invoke<VoiceOverTranscript>('transcribe_affiliate_voice_over', {
    projectId,
    model,
    modelDir: getWhisperModelDir(model),
  })
}
