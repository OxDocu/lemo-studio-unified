import type { CustomMotionModeDef } from '../lib/customVideoModes'
import type { AffiliateSegmentSelection, CustomShopeeProfileSettings, ShopeeProfileChoice, SocialPlatform } from '../lib/affiliateSegments'
import type { Project } from './project'

export type AffiliateStage = 'product' | 'script' | 'storyboard' | 'preview'
export type AffiliateWorkflowStep = AffiliateStage | 'render'
export type CameraMovement = 'zoom' | 'pan' | 'static'
export type SceneTransition = 'cut' | 'fade' | 'dissolve' | 'slide' | 'wipe' | 'zoom' | 'whip' | 'glitch' | 'spin' | 'flash' | 'iris' | 'blur' | 'drop'
export type VideoDuration = 15 | 20 | 30 | 60

export interface ProductBrief {
  productName: string
  category: string
  description: string
  price: string
  features: string
  targetAudience: string
  callToAction: string
  duration: VideoDuration
  aspectRatio: '9:16'
}

export interface ProductPhoto {
  id: string
  fileName: string
  contentType: string
}

export type AffiliateAudioKind = 'voiceOver' | 'music'
export type AffiliateAudioContentType = 'audio/wav' | 'audio/mpeg' | 'audio/mp4' | 'audio/aac'

export interface AffiliateAudioAsset {
  id: string
  fileName: string
  contentType: AffiliateAudioContentType
  sizeBytes: number
  durationSeconds?: number
}

export interface AffiliateAudioSettings {
  voiceOver: AffiliateAudioAsset | null
  music: AffiliateAudioAsset | null
  voiceOverVolume: number
  musicVolume: number
  voiceOverStartOffsetMs: number
  musicStartOffsetMs: number
  musicFadeInSeconds: number
  musicFadeOutSeconds: number
}

export interface AdScript {
  hook: string
  productIntroduction: string
  mainBenefits: string
  supportingInformation: string
  closingCta: string
  narration: string
}

export type SceneStyle = 'standard' | 'hook' | 'feature' | 'endcard'
export type SceneImageFit = 'contain' | 'cover'

export interface StoryboardScene {
  id: string
  title: string
  duration: number
  imageId: string | null
  visualDescription: string
  cameraMovement: CameraMovement
  onScreenText: string
  narration: string
  transition: SceneTransition
  style?: SceneStyle
  /** How the product photo fills the 9:16 frame. Default 'contain'
   * (whole photo, blurred backdrop) so listing photos never spill/crop. */
  imageFit?: SceneImageFit
}

export type TextSyncSource = 'whisper' | 'estimate'

export interface TextSyncWord {
  /** On-screen word exactly as written in the storyboard. */
  text: string
  /** Seconds from the start of the voice-over file. */
  start: number
  end: number
  /** True when this word was aligned to a heard/script word; false when
   * its time was interpolated between neighbouring words. */
  matched: boolean
}

export interface TextSyncScene {
  sceneId: string
  /** Speech span for this scene, seconds from the voice-over start. */
  start: number
  end: number
  words: TextSyncWord[]
}

export interface AffiliateTextSync {
  enabled: boolean
  source: TextSyncSource
  voiceOverAssetId: string
  model?: string
  language?: string
  matchedWords: number
  totalWords: number
  scenes: TextSyncScene[]
  createdAt: number
}

export interface AffiliateWorkflow {
  /** Posting segment chosen at project start. Missing on old projects = Shopee. */
  segmentSelection?: AffiliateSegmentSelection
  /** Social platform used by the Sosmed segment (stage 1: 9:16 only). */
  socialPlatform?: SocialPlatform
  /** Shopee profile used by this project. Missing/old = locked default. */
  shopeeProfileChoice?: ShopeeProfileChoice
  /** Snapshot of the user's saved Shopee profile, so render does not
   * depend only on this device's localStorage. */
  customShopeeProfile?: CustomShopeeProfileSettings | null
  product: ProductBrief
  photos: ProductPhoto[]
  script: AdScript | null
  scenes: StoryboardScene[]
  audio: AffiliateAudioSettings
  /** Word timings that make the kinetic text follow the voice-over.
   * Cleared whenever the voice-over or scene narration/text changes. */
  textSync?: AffiliateTextSync | null
  motionMode?: string
  /** Product photo size in percent of the original box (55-110).
   * Default 100 (user-approved size); a project that already set its
   * own value keeps it. Honored by preview + renderer (classic & motion). */
  photoScale?: number
  /** Snapshot of the picked custom mode definition (motionMode custom:<id>),
   * so rendering works even if the local library entry changes/disappears. */
  customMotionMode?: CustomMotionModeDef | null
  status: AffiliateStage
}

export interface NewProductPhoto {
  id: string
  fileName: string
  contentType: string
  base64Data: string
}

export interface NewAffiliateAudioUpload {
  id: string
  kind: AffiliateAudioKind
  fileName: string
  contentType: AffiliateAudioContentType
  base64Data: string
}

export interface AffiliateProject extends Project {
  workflow: AffiliateWorkflow | null
}

export const affiliateStages: { id: AffiliateWorkflowStep; label: string }[] = [
  { id: 'product', label: 'Product' },
  { id: 'script', label: 'Script' },
  { id: 'storyboard', label: 'Storyboard' },
  { id: 'preview', label: 'Preview' },
  { id: 'render', label: 'Render' },
]

export function emptyAffiliateWorkflow(productName = '', description = ''): AffiliateWorkflow {
  return {
    segmentSelection: 'shopee',
    socialPlatform: 'tiktok',
    shopeeProfileChoice: 'bawaan',
    customShopeeProfile: null,
    product: {
      productName,
      category: '',
      description,
      price: '',
      features: '',
      targetAudience: '',
      callToAction: '',
      duration: 20,
      aspectRatio: '9:16',
    },
    photos: [],
    script: null,
    scenes: [],
    motionMode: 'pastel-pop',
    photoScale: 100,
    audio: {
      voiceOver: null,
      music: null,
      voiceOverVolume: 100,
      musicVolume: 18,
      voiceOverStartOffsetMs: 0,
      musicStartOffsetMs: 0,
      musicFadeInSeconds: 0,
      musicFadeOutSeconds: 0,
    },
    status: 'product',
  }
}
