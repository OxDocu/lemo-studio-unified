import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildCampaignInitialPrompt,
  defaultWhisperModel,
  isWhisperModel,
  whisperModelOptions,
} from '../src/lib/whisperSettings.ts'

test('bawaan Whisper small, pilihan sampai large-v3', () => {
  assert.equal(defaultWhisperModel, 'small')
  assert.deepEqual(whisperModelOptions.map((o) => o.value), ['base', 'small', 'medium', 'large-v3'])
  assert.equal(isWhisperModel('medium'), true)
  assert.equal(isWhisperModel('large-v3'), true)
  assert.equal(isWhisperModel('large-v9'), false)
})

test('prompt istilah dari campaign, hashtag, tag, nama file', () => {
  const prompt = buildCampaignInitialPrompt({
    campaignName: 'Patris heels wanita',
    hashtags: '#patris #heelswanita #PatrisClp',
    tag: '@patrisofficialstore',
    sourcePath: 'F:\\bahan video clipper\\farhdiba - rosalind hitam.MOV',
  })
  assert.match(prompt, /Patris/)
  assert.match(prompt, /heelswanita/)
  assert.match(prompt, /patrisofficialstore/)
  assert.match(prompt, /rosalind/)
  assert.match(prompt, /moccasin/)
  assert.ok(prompt.length <= 800)
})

test('prompt tanpa data campaign tetap ada kosakata umum', () => {
  const prompt = buildCampaignInitialPrompt({})
  assert.match(prompt, /bahasa Indonesia/)
  assert.match(prompt, /keranjang kuning/)
})
