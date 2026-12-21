import assert from 'node:assert/strict'
import test from 'node:test'
import {
  AiHttpError, addGeminiKey, callGroqJson, emptyAiSettings, maskApiKey,
  migrateLegacySettings, runWithKeyRotation, usableGeminiKeys, validateAgainstSchema,
} from '../src/lib/aiProviders.ts'

const settingsWith = (...keys) => keys.reduce((s, k) => addGeminiKey(s, k), emptyAiSettings())

test('migrasi key lama jadi Key 1 dan tersamar', () => {
  const s = migrateLegacySettings('fake-gemini-key-123456', 'gemini-flash-latest')
  assert.equal(s.geminiKeys.length, 1)
  assert.equal(maskApiKey(s.geminiKeys[0].key), 'fake••••3456')
})

test('rotasi: 429 lanjut key berikut dan tandai cooldown', async () => {
  const s = settingsWith('key-satu-1111', 'key-dua-2222')
  let saved
  const { result, settings } = await runWithKeyRotation(s, async (entry) => {
    if (entry.key.startsWith('key-satu')) throw new AiHttpError(429, 'habis')
    return 'ok'
  }, (next) => { saved = next })
  assert.equal(result, 'ok')
  assert.equal(settings.geminiKeys[0].status, 'habis-kuota')
  assert.ok(settings.geminiKeys[0].cooldownUntil > Date.now())
  assert.equal(settings.geminiKeys[1].status, 'aktif')
  assert.equal(saved.geminiKeys[1].status, 'aktif')
  assert.equal(usableGeminiKeys(settings).length, 1)
})

test('rotasi: key ditolak ditandai bermasalah, semua habis melempar', async () => {
  const s = settingsWith('key-satu-1111')
  await assert.rejects(
    runWithKeyRotation(s, async () => { throw new AiHttpError(403, 'ditolak') }, () => {}),
    /ditolak/,
  )
})

test('Groq JSON mode + validasi lokal', async () => {
  const s = { ...emptyAiSettings(), groqKey: 'gsk_fake', groqModel: 'openai/gpt-oss-120b' }
  const schema = { type: 'OBJECT', properties: { hook: { type: 'STRING' } }, required: ['hook'] }
  const okFetch = async (url, init) => {
    assert.match(url, /api\.groq\.com/)
    assert.equal(JSON.parse(init.body).response_format.type, 'json_object')
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: '{"hook":"halo"}' } }] }) }
  }
  assert.deepEqual(await callGroqJson('prompt', schema, s, okFetch), { hook: 'halo' })
  const badFetch = async () => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: '{"lain":1}' } }] }) })
  await assert.rejects(callGroqJson('prompt', schema, s, badFetch), /tidak sesuai skema/)
  assert.ok(validateAgainstSchema({ scenes: [{ title: 3 }] },
    { type: 'OBJECT', properties: { scenes: { type: 'ARRAY', items: { type: 'OBJECT', properties: { title: { type: 'STRING' } }, required: ['title'] } } } }).length)
})
