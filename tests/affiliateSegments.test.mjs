import assert from 'node:assert/strict'
import test from 'node:test'
import {
  SHOPEE_VIDEO_PROFILE,
  futureSocialDimensions,
  renderProfilesFor,
  segmentCtaInstruction,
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
  const shorts = renderProfilesFor('sosmed', 'youtube-shorts')[0]
  assert.deepEqual([tiktok.safeBottomPercent, tiktok.textBottomPercent, tiktok.ctaText], [22, 78, 'Klik keranjang kuning!'])
  assert.deepEqual([reels.safeBottomPercent, reels.safeTopPercent, reels.textBottomPercent, reels.ctaText], [20, 12, 80, 'Klik link di bio!'])
  assert.deepEqual([shorts.safeBottomPercent, shorts.textBottomPercent, shorts.ctaText], [18, 82, 'Cek link di deskripsi!'])
  for (const profile of [tiktok, reels, shorts]) {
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
})

test('future dimensions are explicitly staged, not silently enabled', () => {
  assert.deepEqual(
    futureSocialDimensions.map((d) => d.label),
    ['Instagram Feed 4:5', 'Instagram Feed 1:1', 'YouTube 16:9'],
  )
})
