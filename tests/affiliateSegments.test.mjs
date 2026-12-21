import assert from 'node:assert/strict'
import test from 'node:test'
import {
  SHOPEE_VIDEO_PROFILE,
  customShopeeRenderProfile,
  defaultCustomShopeeProfileSettings,
  futureSocialDimensions,
  normalizeCustomShopeeProfile,
  renderProfilesFor,
  segmentCtaInstruction,
  shopeeProfileWarning,
} from '../src/lib/affiliateSegments.ts'

test('Shopee profile is locked to the approved composition', () => {
  assert.equal(Object.isFrozen(SHOPEE_VIDEO_PROFILE), true)
  assert.deepEqual(
    [
      SHOPEE_VIDEO_PROFILE.width,
      SHOPEE_VIDEO_PROFILE.height,
      SHOPEE_VIDEO_PROFILE.safeBottomPercent,
      SHOPEE_VIDEO_PROFILE.safeRightPercent,
      SHOPEE_VIDEO_PROFILE.safeTopPercent,
      SHOPEE_VIDEO_PROFILE.textBottomPercent,
      SHOPEE_VIDEO_PROFILE.photoTopPercent,
      SHOPEE_VIDEO_PROFILE.photoWidthPercent,
      SHOPEE_VIDEO_PROFILE.ctaText,
      SHOPEE_VIDEO_PROFILE.locked,
    ],
    [1080, 1920, 35, 14, 8, 65, 8.5, 78, 'Cek keranjang kiri bawah!', true],
  )
})

test('old or invalid projects default to Shopee only', () => {
  assert.deepEqual(renderProfilesFor(undefined, undefined).map((p) => p.id), ['shopee-video'])
  assert.deepEqual(renderProfilesFor('aneh', 'aneh').map((p) => p.id), ['shopee-video'])
})

test('social stage 1 profiles are 9:16 with platform safe zone and CTA', () => {
  const tiktok = renderProfilesFor('sosmed', 'tiktok')[0]
  const reels = renderProfilesFor('sosmed', 'instagram-reels')[0]
  const facebook = renderProfilesFor('sosmed', 'facebook-reels')[0]
  const shorts = renderProfilesFor('sosmed', 'youtube-shorts')[0]
  assert.deepEqual([tiktok.safeBottomPercent, tiktok.textBottomPercent, tiktok.ctaText], [22, 78, 'Klik keranjang kuning!'])
  assert.deepEqual([reels.safeBottomPercent, reels.safeTopPercent, reels.textBottomPercent, reels.ctaText], [20, 12, 80, 'Klik link di bio!'])
  assert.deepEqual([facebook.safeBottomPercent, facebook.safeRightPercent, facebook.textBottomPercent, facebook.ctaYPercent, facebook.ctaText], [32, 14, 68, 62, 'Klik link-nya ya!'])
  assert.deepEqual([shorts.safeBottomPercent, shorts.textBottomPercent, shorts.ctaText], [18, 82, 'Cek link di deskripsi!'])
  for (const profile of [tiktok, reels, facebook, shorts]) {
    assert.equal(profile.width, 1080)
    assert.equal(profile.height, 1920)
    assert.equal(profile.aspectRatio, '9:16')
    assert.equal(profile.locked, false)
  }
})

test('keduanya renders Shopee first then the chosen social profile', () => {
  assert.deepEqual(
    renderProfilesFor('keduanya', 'instagram-reels').map((p) => p.id),
    ['shopee-video', 'instagram-reels'],
  )
  assert.match(segmentCtaInstruction('keduanya', 'instagram-reels'), /dua versi/)
  assert.match(segmentCtaInstruction('sosmed', 'instagram-reels'), /link di bio/)
  assert.doesNotMatch(segmentCtaInstruction('sosmed', 'instagram-reels'), /keranjang kiri bawah/)
  assert.deepEqual(
    renderProfilesFor('keduanya', 'facebook-reels').map((p) => p.id),
    ['shopee-video', 'facebook-reels'],
  )
  assert.match(segmentCtaInstruction('sosmed', 'facebook-reels'), /Facebook Reels.*link atau kirim pesan/)
  assert.doesNotMatch(segmentCtaInstruction('sosmed', 'facebook-reels'), /keranjang kuning/)
  assert.match(segmentCtaInstruction('keduanya', 'facebook-reels'), /Facebook Reels "Klik link-nya ya!"/)
})

test('future dimensions are explicitly staged, not silently enabled', () => {
  assert.deepEqual(
    futureSocialDimensions.map((d) => d.label),
    ['Instagram Feed 4:5', 'Instagram Feed 1:1', 'YouTube 16:9'],
  )
})


test('custom Shopee profile is separate and default remains locked', () => {
  const custom = {
    ...defaultCustomShopeeProfileSettings(),
    safeBottomPercent: 30,
    safeRightPercent: 10,
    safeTopPercent: 6,
    photoCenterXPercent: 48,
    photoTopPercent: 12,
    photoWidthPercent: 68,
    textBottomPercent: 70,
    textBlockYPercent: 62,
    ctaText: 'Klik keranjangnya ya!',
  }
  const [profile] = renderProfilesFor('shopee', 'tiktok', 'saya', custom)
  assert.deepEqual(
    [profile.label, profile.locked, profile.custom, profile.safeBottomPercent, profile.photoCenterXPercent, profile.photoTopPercent, profile.photoWidthPercent, profile.textBottomPercent, profile.textBlockYPercent, profile.ctaYPercent, profile.ctaText],
    ['Profil Shopee saya', false, true, 30, 48, 12, 68, 70, 62, 64, 'Klik keranjangnya ya!'],
  )
  assert.equal(SHOPEE_VIDEO_PROFILE.safeBottomPercent, 35)
  assert.equal(SHOPEE_VIDEO_PROFILE.locked, true)
  assert.equal(renderProfilesFor('shopee', 'tiktok', 'bawaan', custom)[0].locked, true)
  assert.equal(renderProfilesFor('keduanya', 'tiktok', 'saya', custom)[0].custom, true)
  assert.match(segmentCtaInstruction('shopee', 'tiktok', 'saya', custom), /Klik keranjangnya ya/)
})

test('custom Shopee ranges clamp and cart-zone warning is explicit', () => {
  const normalized = normalizeCustomShopeeProfile({
    safeBottomPercent: 99,
    safeRightPercent: -4,
    photoWidthPercent: 120,
    textBottomPercent: 79,
    textBlockYPercent: 74,
    ctaText: '  Halo\u0000 dunia  ',
  })
  assert.deepEqual(
    [normalized.safeBottomPercent, normalized.safeRightPercent, normalized.photoWidthPercent, normalized.ctaText],
    [45, 0, 95, 'Halo dunia'],
  )
  assert.match(shopeeProfileWarning(normalized), /zona keranjang/)
  assert.equal(customShopeeRenderProfile(normalized).ctaYPercent, 76)
})
