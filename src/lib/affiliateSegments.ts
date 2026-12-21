export type AffiliateSegmentSelection = 'shopee' | 'sosmed' | 'keduanya'
export type SocialPlatform = 'tiktok' | 'instagram-reels' | 'youtube-shorts'
export type AffiliateRenderProfileId = 'shopee-video' | SocialPlatform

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
  showArrow: boolean
  locked: boolean
}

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
  showArrow: true,
  locked: true,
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
    showArrow: true,
    locked: false,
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
    showArrow: false,
    locked: false,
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
    showArrow: false,
    locked: false,
  }),
})

export const socialPlatformOptions: { id: SocialPlatform; label: string; note: string }[] = [
  { id: 'tiktok', label: 'TikTok', note: '9:16 · zona bawah 22% · keranjang kuning' },
  { id: 'instagram-reels', label: 'Instagram Reels', note: '9:16 · zona bawah 20% · link di bio' },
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
  return value === 'instagram-reels' || value === 'youtube-shorts' ? value : 'tiktok'
}

export function renderProfilesFor(
  selection: unknown,
  socialPlatform: unknown,
): AffiliateRenderProfile[] {
  const segment = normalizeSegmentSelection(selection)
  const social = SOCIAL_PROFILES[normalizeSocialPlatform(socialPlatform)]
  if (segment === 'sosmed') return [{ ...social }]
  if (segment === 'keduanya') return [{ ...SHOPEE_VIDEO_PROFILE }, { ...social }]
  return [{ ...SHOPEE_VIDEO_PROFILE }]
}

export function segmentCtaInstruction(
  selection: unknown,
  socialPlatform: unknown,
): string {
  const profiles = renderProfilesFor(selection, socialPlatform)
  if (profiles.length > 1) {
    return `Proyek dirender dua versi (${profiles.map((p) => p.label).join(' + ')}). Narasi penutup dibuat netral tanpa menyebut posisi keranjang/platform; teks CTA endcard diganti otomatis per versi: ${profiles.map((p) => `${p.label} "${p.ctaText}"`).join(', ')}.`
  }
  const [profile] = profiles
  if (profile.id === 'shopee-video') {
    return 'Ini video afiliasi Shopee Video: CTA menyebut keranjang produk di KIRI BAWAH layar, contoh "Cek keranjang kiri bawah!". Jangan menulis "keranjang kuning".'
  }
  if (profile.id === 'tiktok') {
    return 'Ini video afiliasi TikTok: CTA menyebut keranjang kuning, contoh "Klik keranjang kuning!".'
  }
  if (profile.id === 'instagram-reels') {
    return 'Ini video afiliasi Instagram Reels: CTA mengarah ke link di bio, contoh "Klik link di bio!". Jangan menyebut keranjang Shopee/TikTok.'
  }
  return 'Ini video afiliasi YouTube Shorts: CTA mengarah ke link di deskripsi/komentar, contoh "Cek link di deskripsi!". Jangan menyebut keranjang Shopee/TikTok.'
}
