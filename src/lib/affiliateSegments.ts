export type AffiliateSegmentSelection = 'shopee' | 'sosmed' | 'keduanya'
export type SocialPlatform = 'tiktok' | 'instagram-reels' | 'facebook-reels' | 'youtube-shorts'
export type AffiliateRenderProfileId = 'shopee-video' | SocialPlatform
export type ShopeeProfileChoice = 'bawaan' | 'saya'

export interface AffiliateRenderProfile {
  id: AffiliateRenderProfileId
  segment: 'shopee' | 'sosmed'
  label: string
  width: 1080
  height: 1920
  aspectRatio: '9:16'
  safeBottomPercent: number
  safeRightPercent: number
  safeTopPercent: number
  /** Important text/CTA/progress must finish at or above this Y line. */
  textBottomPercent: number
  centerXPercent: number
  photoCenterXPercent: number
  photoTopPercent: number
  photoWidthPercent: number
  ctaText: string
  ctaYPercent: number
  /** Center Y of the kinetic text block. */
  textBlockYPercent: number
  showArrow: boolean
  locked: boolean
  /** True only for the user's saved Shopee profile; default stays locked. */
  custom: boolean
}

export interface CustomShopeeProfileSettings {
  safeBottomPercent: number
  safeRightPercent: number
  safeTopPercent: number
  photoCenterXPercent: number
  photoTopPercent: number
  photoWidthPercent: number
  textBottomPercent: number
  textBlockYPercent: number
  ctaText: string
}

export const CUSTOM_SHOPEE_PROFILE_STORAGE_KEY = 'lemo-custom-shopee-profile-v1'

export const customShopeeProfileRanges = {
  safeBottomPercent: [20, 45],
  safeRightPercent: [0, 25],
  safeTopPercent: [0, 18],
  photoCenterXPercent: [30, 60],
  photoTopPercent: [4, 25],
  photoWidthPercent: [50, 95],
  textBottomPercent: [45, 80],
  textBlockYPercent: [35, 75],
} as const

/**
 * Locked Shopee Video profile (user-approved variant C composition).
 * These values are deliberately constants, not project settings: changing a
 * project, custom mode, or photo slider must not move Shopee text into the
 * product-card / right-rail / top-tab zones.
 */
export const SHOPEE_VIDEO_PROFILE: Readonly<AffiliateRenderProfile> = Object.freeze({
  id: 'shopee-video',
  segment: 'shopee',
  label: 'Shopee Video',
  width: 1080,
  height: 1920,
  aspectRatio: '9:16',
  safeBottomPercent: 35,
  safeRightPercent: 14,
  safeTopPercent: 8,
  textBottomPercent: 65,
  centerXPercent: 45,
  photoCenterXPercent: 43,
  photoTopPercent: 8.5,
  photoWidthPercent: 78,
  ctaText: 'Cek keranjang kiri bawah!',
  ctaYPercent: 60,
  textBlockYPercent: 58,
  showArrow: true,
  locked: true,
  custom: false,
})

export const SOCIAL_PROFILES: Readonly<Record<SocialPlatform, Readonly<AffiliateRenderProfile>>> = Object.freeze({
  tiktok: Object.freeze({
    id: 'tiktok',
    segment: 'sosmed',
    label: 'TikTok',
    width: 1080,
    height: 1920,
    aspectRatio: '9:16',
    safeBottomPercent: 22,
    safeRightPercent: 14,
    safeTopPercent: 8,
    textBottomPercent: 78,
    centerXPercent: 45,
    photoCenterXPercent: 45,
    photoTopPercent: 8.5,
    photoWidthPercent: 78,
    ctaText: 'Klik keranjang kuning!',
    ctaYPercent: 72,
    textBlockYPercent: 58,
    showArrow: true,
    locked: false,
    custom: false,
  }),
  'instagram-reels': Object.freeze({
    id: 'instagram-reels',
    segment: 'sosmed',
    label: 'Instagram Reels',
    width: 1080,
    height: 1920,
    aspectRatio: '9:16',
    safeBottomPercent: 20,
    safeRightPercent: 14,
    safeTopPercent: 12,
    textBottomPercent: 80,
    centerXPercent: 45,
    photoCenterXPercent: 45,
    photoTopPercent: 12.5,
    photoWidthPercent: 78,
    ctaText: 'Klik link di bio!',
    ctaYPercent: 74,
    textBlockYPercent: 58,
    showArrow: false,
    locked: false,
    custom: false,
  }),
  'facebook-reels': Object.freeze({
    id: 'facebook-reels',
    segment: 'sosmed',
    label: 'Facebook Reels',
    width: 1080,
    height: 1920,
    aspectRatio: '9:16',
    // User revision (visual 60): bottom zone widened 24% -> 32% so text/CTA
    // finish above the 68% line, clear of caption + page name.
    safeBottomPercent: 32,
    safeRightPercent: 14,
    safeTopPercent: 8,
    textBottomPercent: 68,
    centerXPercent: 45,
    photoCenterXPercent: 45,
    photoTopPercent: 8.5,
    photoWidthPercent: 78,
    ctaText: 'Klik link-nya ya!',
    ctaYPercent: 62,
    textBlockYPercent: 58,
    showArrow: false,
    locked: false,
    custom: false,
  }),
  'youtube-shorts': Object.freeze({
    id: 'youtube-shorts',
    segment: 'sosmed',
    label: 'YouTube Shorts',
    width: 1080,
    height: 1920,
    aspectRatio: '9:16',
    safeBottomPercent: 18,
    safeRightPercent: 14,
    safeTopPercent: 8,
    textBottomPercent: 82,
    centerXPercent: 45,
    photoCenterXPercent: 45,
    photoTopPercent: 8.5,
    photoWidthPercent: 78,
    ctaText: 'Cek link di deskripsi!',
    ctaYPercent: 76,
    textBlockYPercent: 58,
    showArrow: false,
    locked: false,
    custom: false,
  }),
})

export function defaultCustomShopeeProfileSettings(): CustomShopeeProfileSettings {
  return {
    safeBottomPercent: SHOPEE_VIDEO_PROFILE.safeBottomPercent,
    safeRightPercent: SHOPEE_VIDEO_PROFILE.safeRightPercent,
    safeTopPercent: SHOPEE_VIDEO_PROFILE.safeTopPercent,
    photoCenterXPercent: SHOPEE_VIDEO_PROFILE.photoCenterXPercent,
    photoTopPercent: SHOPEE_VIDEO_PROFILE.photoTopPercent,
    photoWidthPercent: SHOPEE_VIDEO_PROFILE.photoWidthPercent,
    textBottomPercent: SHOPEE_VIDEO_PROFILE.textBottomPercent,
    textBlockYPercent: SHOPEE_VIDEO_PROFILE.textBlockYPercent,
    ctaText: SHOPEE_VIDEO_PROFILE.ctaText,
  }
}

function clampedSetting(value: unknown, fallback: number, range: readonly [number, number]): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(range[1], Math.max(range[0], value))
    : fallback
}

export function normalizeCustomShopeeProfile(value: unknown): CustomShopeeProfileSettings {
  const fallback = defaultCustomShopeeProfileSettings()
  if (!value || typeof value !== 'object') return fallback
  const raw = value as Partial<Record<keyof CustomShopeeProfileSettings, unknown>>
  const ctaText = typeof raw.ctaText === 'string'
    ? [...raw.ctaText].filter((character) => character.charCodeAt(0) > 31 && character.charCodeAt(0) !== 127).join('').trim().slice(0, 80)
    : ''
  return {
    safeBottomPercent: clampedSetting(raw.safeBottomPercent, fallback.safeBottomPercent, customShopeeProfileRanges.safeBottomPercent),
    safeRightPercent: clampedSetting(raw.safeRightPercent, fallback.safeRightPercent, customShopeeProfileRanges.safeRightPercent),
    safeTopPercent: clampedSetting(raw.safeTopPercent, fallback.safeTopPercent, customShopeeProfileRanges.safeTopPercent),
    photoCenterXPercent: clampedSetting(raw.photoCenterXPercent, fallback.photoCenterXPercent, customShopeeProfileRanges.photoCenterXPercent),
    photoTopPercent: clampedSetting(raw.photoTopPercent, fallback.photoTopPercent, customShopeeProfileRanges.photoTopPercent),
    photoWidthPercent: clampedSetting(raw.photoWidthPercent, fallback.photoWidthPercent, customShopeeProfileRanges.photoWidthPercent),
    textBottomPercent: clampedSetting(raw.textBottomPercent, fallback.textBottomPercent, customShopeeProfileRanges.textBottomPercent),
    textBlockYPercent: clampedSetting(raw.textBlockYPercent, fallback.textBlockYPercent, customShopeeProfileRanges.textBlockYPercent),
    ctaText: ctaText || fallback.ctaText,
  }
}

export function normalizeShopeeProfileChoice(value: unknown): ShopeeProfileChoice {
  return value === 'saya' ? 'saya' : 'bawaan'
}

export function customShopeeRenderProfile(value: unknown): AffiliateRenderProfile {
  const settings = normalizeCustomShopeeProfile(value)
  return {
    ...SHOPEE_VIDEO_PROFILE,
    label: 'Profil Shopee saya',
    safeBottomPercent: settings.safeBottomPercent,
    safeRightPercent: settings.safeRightPercent,
    safeTopPercent: settings.safeTopPercent,
    textBottomPercent: settings.textBottomPercent,
    centerXPercent: Math.min(55, Math.max(35, settings.photoCenterXPercent)),
    photoCenterXPercent: settings.photoCenterXPercent,
    photoTopPercent: settings.photoTopPercent,
    photoWidthPercent: settings.photoWidthPercent,
    ctaText: settings.ctaText,
    ctaYPercent: Math.min(settings.textBottomPercent - 3, Math.max(45, settings.textBlockYPercent + 2)),
    textBlockYPercent: settings.textBlockYPercent,
    locked: false,
    custom: true,
  }
}

export function loadCustomShopeeProfile(): CustomShopeeProfileSettings | null {
  try {
    const raw = localStorage.getItem(CUSTOM_SHOPEE_PROFILE_STORAGE_KEY)
    return raw ? normalizeCustomShopeeProfile(JSON.parse(raw)) : null
  } catch {
    return null
  }
}

export function saveCustomShopeeProfile(value: CustomShopeeProfileSettings): CustomShopeeProfileSettings {
  const normalized = normalizeCustomShopeeProfile(value)
  try { localStorage.setItem(CUSTOM_SHOPEE_PROFILE_STORAGE_KEY, JSON.stringify(normalized)) } catch { /* workflow snapshot still saves */ }
  return normalized
}

export function shopeeProfileWarning(settings: CustomShopeeProfileSettings): string | null {
  const cartTop = 100 - settings.safeBottomPercent
  if (settings.textBottomPercent > cartTop) {
    return `Garis teks ${settings.textBottomPercent}% melewati zona keranjang yang mulai di ${cartTop}%. Teks bisa ketutup kartu produk Shopee.`
  }
  if (settings.textBlockYPercent + 7 > settings.textBottomPercent) {
    return 'Blok teks terlalu dekat/melewati garis akhir teks. Naikkan blok teks atau turunkan garisnya dengan hati-hati.'
  }
  return null
}

export const socialPlatformOptions: { id: SocialPlatform; label: string; note: string }[] = [
  { id: 'tiktok', label: 'TikTok', note: '9:16 · zona bawah 22% · keranjang kuning' },
  { id: 'instagram-reels', label: 'Instagram Reels', note: '9:16 · zona bawah 20% · link di bio' },
  { id: 'facebook-reels', label: 'Facebook Reels', note: '9:16 · zona bawah 32% · link / kirim pesan' },
  { id: 'youtube-shorts', label: 'YouTube Shorts', note: '9:16 · zona bawah 18% · link deskripsi' },
]

export const futureSocialDimensions = [
  { id: 'instagram-feed-4-5', label: 'Instagram Feed 4:5', size: '1080 × 1350' },
  { id: 'instagram-feed-1-1', label: 'Instagram Feed 1:1', size: '1080 × 1080' },
  { id: 'youtube-16-9', label: 'YouTube 16:9', size: '1920 × 1080' },
] as const

export function normalizeSegmentSelection(value: unknown): AffiliateSegmentSelection {
  return value === 'sosmed' || value === 'keduanya' ? value : 'shopee'
}

export function normalizeSocialPlatform(value: unknown): SocialPlatform {
  return value === 'instagram-reels' || value === 'facebook-reels' || value === 'youtube-shorts' ? value : 'tiktok'
}

export function renderProfilesFor(
  selection: unknown,
  socialPlatform: unknown,
  shopeeProfileChoice?: unknown,
  customShopeeProfile?: unknown,
): AffiliateRenderProfile[] {
  const segment = normalizeSegmentSelection(selection)
  const social = SOCIAL_PROFILES[normalizeSocialPlatform(socialPlatform)]
  const shopee = normalizeShopeeProfileChoice(shopeeProfileChoice) === 'saya' && customShopeeProfile
    ? customShopeeRenderProfile(customShopeeProfile)
    : { ...SHOPEE_VIDEO_PROFILE }
  if (segment === 'sosmed') return [{ ...social }]
  if (segment === 'keduanya') return [shopee, { ...social }]
  return [shopee]
}

export function segmentCtaInstruction(
  selection: unknown,
  socialPlatform: unknown,
  shopeeProfileChoice?: unknown,
  customShopeeProfile?: unknown,
): string {
  const profiles = renderProfilesFor(selection, socialPlatform, shopeeProfileChoice, customShopeeProfile)
  if (profiles.length > 1) {
    return `Proyek dirender dua versi (${profiles.map((p) => p.label).join(' + ')}). Narasi penutup dibuat netral tanpa menyebut posisi keranjang/platform; teks CTA endcard diganti otomatis per versi: ${profiles.map((p) => `${p.label} "${p.ctaText}"`).join(', ')}.`
  }
  const [profile] = profiles
  if (profile.id === 'shopee-video') {
    return `Ini video afiliasi Shopee Video: CTA endcard memakai teks profil "${profile.ctaText}". Jangan menulis "keranjang kuning".`
  }
  if (profile.id === 'tiktok') {
    return 'Ini video afiliasi TikTok: CTA menyebut keranjang kuning, contoh "Klik keranjang kuning!".'
  }
  if (profile.id === 'instagram-reels') {
    return 'Ini video afiliasi Instagram Reels: CTA mengarah ke link di bio, contoh "Klik link di bio!". Jangan menyebut keranjang Shopee/TikTok.'
  }
  if (profile.id === 'facebook-reels') {
    return 'Ini video afiliasi Facebook Reels: CTA mengarah ke link atau kirim pesan, contoh "Klik link-nya ya!". Jangan menyebut keranjang Shopee/TikTok atau link di bio Instagram.'
  }
  return 'Ini video afiliasi YouTube Shorts: CTA mengarah ke link di deskripsi/komentar, contoh "Cek link di deskripsi!". Jangan menyebut keranjang Shopee/TikTok.'
}
