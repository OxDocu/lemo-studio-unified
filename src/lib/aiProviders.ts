// Multi API key Gemini (cadangan bila key bermasalah; batas kuota Gemini
// berlaku per project, key dalam project yang sama berbagi kuota) + Groq
// cadangan teks. Semua key hanya tersimpan di localStorage perangkat ini,
// ditampilkan tersamar, dan tidak pernah ikut ter-push ke repo.

export type ApiKeyStatus = 'aktif' | 'siaga' | 'habis-kuota' | 'bermasalah' | 'belum-dites'

export interface GeminiKeyEntry {
  id: string
  key: string
  status: ApiKeyStatus
  /** epoch ms; key dilewati sampai waktu ini (cooldown kuota harian) */
  cooldownUntil?: number
  lastError?: string
}

export interface AiProviderSettings {
  geminiKeys: GeminiKeyEntry[]
  geminiModel: string
  rotation: boolean
  groqKey: string
  groqModel: string
  groqStatus: ApiKeyStatus
}

export const defaultGeminiModel = 'gemini-flash-latest'
export const defaultGroqModel = 'openai/gpt-oss-120b'
export const groqModelOptions = [
  'openai/gpt-oss-120b',
  'openai/gpt-oss-20b',
  'llama-3.1-8b-instant',
]

const storageKey = 'lemo-studio.ai-providers-v1'
const legacyKeyStorageKey = 'lemo-studio.gemini-api-key'
const legacyModelStorageKey = 'lemo-studio.gemini-model'

export function maskApiKey(key: string): string {
  const trimmed = key.trim()
  if (trimmed.length <= 8) return trimmed ? '••••' : ''
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`
}

function newId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `key-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

export function emptyAiSettings(): AiProviderSettings {
  return {
    geminiKeys: [],
    geminiModel: defaultGeminiModel,
    rotation: true,
    groqKey: '',
    groqModel: defaultGroqModel,
    groqStatus: 'belum-dites',
  }
}

/** Migrasi key lama (satu key) menjadi Key 1. Murni, untuk tes. */
export function migrateLegacySettings(
  legacyKey: string | null,
  legacyModel: string | null,
): AiProviderSettings {
  const settings = emptyAiSettings()
  if (legacyModel?.trim()) settings.geminiModel = legacyModel.trim()
  if (legacyKey?.trim()) {
    settings.geminiKeys = [
      { id: 'key-1', key: legacyKey.trim(), status: 'siaga' },
    ]
  }
  return settings
}

function normalizeSettings(raw: unknown): AiProviderSettings {
  const base = emptyAiSettings()
  if (!raw || typeof raw !== 'object') return base
  const value = raw as Partial<AiProviderSettings>
  const keys = Array.isArray(value.geminiKeys)
    ? value.geminiKeys
        .filter((entry) => entry && typeof entry.key === 'string' && entry.key.trim())
        .map((entry, index) => ({
          id: typeof entry.id === 'string' && entry.id ? entry.id : `key-${index + 1}`,
          key: entry.key.trim(),
          status: (['aktif', 'siaga', 'habis-kuota', 'bermasalah', 'belum-dites'].includes(entry.status)
            ? entry.status
            : 'siaga') as ApiKeyStatus,
          cooldownUntil: typeof entry.cooldownUntil === 'number' ? entry.cooldownUntil : undefined,
          lastError: typeof entry.lastError === 'string' ? entry.lastError : undefined,
        }))
    : []
  return {
    geminiKeys: keys,
    geminiModel: value.geminiModel?.trim() || defaultGeminiModel,
    rotation: value.rotation !== false,
    groqKey: typeof value.groqKey === 'string' ? value.groqKey.trim() : '',
    groqModel: value.groqModel?.trim() || defaultGroqModel,
    groqStatus: value.groqStatus ?? 'belum-dites',
  }
}

export function getAiSettings(): AiProviderSettings {
  if (typeof localStorage === 'undefined') return emptyAiSettings()
  const raw = localStorage.getItem(storageKey)
  if (raw) {
    try {
      return normalizeSettings(JSON.parse(raw))
    } catch {
      return emptyAiSettings()
    }
  }
  const migrated = migrateLegacySettings(
    localStorage.getItem(legacyKeyStorageKey),
    localStorage.getItem(legacyModelStorageKey),
  )
  if (migrated.geminiKeys.length) saveAiSettings(migrated)
  return migrated
}

export function saveAiSettings(settings: AiProviderSettings) {
  if (typeof localStorage === 'undefined') return
  localStorage.setItem(storageKey, JSON.stringify(normalizeSettings(settings)))
  // Jaga kompatibilitas pembaca lama: key pertama tetap di slot lama.
  const first = settings.geminiKeys[0]?.key ?? ''
  if (first) localStorage.setItem(legacyKeyStorageKey, first)
  else localStorage.removeItem(legacyKeyStorageKey)
  localStorage.setItem(legacyModelStorageKey, settings.geminiModel || defaultGeminiModel)
}

export function addGeminiKey(settings: AiProviderSettings, key: string): AiProviderSettings {
  const trimmed = key.trim()
  if (!trimmed || settings.geminiKeys.some((entry) => entry.key === trimmed)) return settings
  return {
    ...settings,
    geminiKeys: [...settings.geminiKeys, { id: newId(), key: trimmed, status: 'belum-dites' }],
  }
}

/** Tengah malam lokal berikutnya — reset kuota harian tier gratis. */
export function nextMidnight(now = Date.now()): number {
  const date = new Date(now)
  date.setHours(24, 0, 0, 0)
  return date.getTime()
}

/**
 * Urutan key yang boleh dicoba sekarang. Key habis kuota yang cooldown-nya
 * sudah lewat kembali siaga. Rotasi mati = hanya key pertama.
 */
export function usableGeminiKeys(
  settings: AiProviderSettings,
  now = Date.now(),
): GeminiKeyEntry[] {
  const usable = settings.geminiKeys.filter((entry) => {
    if (entry.status === 'bermasalah') return false
    if (entry.status === 'habis-kuota' && entry.cooldownUntil && entry.cooldownUntil > now) {
      return false
    }
    return true
  })
  return settings.rotation ? usable : usable.slice(0, 1)
}

export function markKeyStatus(
  settings: AiProviderSettings,
  id: string,
  status: ApiKeyStatus,
  lastError?: string,
  now = Date.now(),
): AiProviderSettings {
  return {
    ...settings,
    geminiKeys: settings.geminiKeys.map((entry) => {
      if (entry.id === id) {
        return {
          ...entry,
          status,
          lastError,
          cooldownUntil: status === 'habis-kuota' ? nextMidnight(now) : undefined,
        }
      }
      // Hanya satu key berstatus aktif dipakai.
      if (status === 'aktif' && entry.status === 'aktif') return { ...entry, status: 'siaga' }
      return entry
    }),
  }
}

export class AiHttpError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

/**
 * Jalankan attempt per key berurutan. 429 -> tandai habis kuota + cooldown,
 * lanjut key berikut. 400/401/403 -> tandai bermasalah, lanjut. Error lain
 * (jaringan/5xx) langsung dilempar agar fallback provider bisa jalan.
 */
export async function runWithKeyRotation<T>(
  settings: AiProviderSettings,
  attempt: (entry: GeminiKeyEntry) => Promise<T>,
  persist: (settings: AiProviderSettings) => void = saveAiSettings,
  now = Date.now(),
): Promise<{ result: T; settings: AiProviderSettings; usedKeyId: string }> {
  const candidates = usableGeminiKeys(settings, now)
  if (!candidates.length) {
    throw new AiHttpError(429, 'Semua API key Gemini habis kuota atau bermasalah.')
  }
  let current = settings
  let lastError: Error | undefined
  for (const entry of candidates) {
    try {
      const result = await attempt(entry)
      current = markKeyStatus(current, entry.id, 'aktif', undefined, now)
      persist(current)
      return { result, settings: current, usedKeyId: entry.id }
    } catch (cause) {
      const error = cause instanceof Error ? cause : new Error(String(cause))
      lastError = error
      if (error instanceof AiHttpError && error.status === 429) {
        current = markKeyStatus(current, entry.id, 'habis-kuota', '429 kuota habis', now)
        persist(current)
        continue
      }
      if (error instanceof AiHttpError && [400, 401, 403].includes(error.status)) {
        current = markKeyStatus(current, entry.id, 'bermasalah', `${error.status} key ditolak`, now)
        persist(current)
        continue
      }
      throw error
    }
  }
  throw lastError ?? new AiHttpError(429, 'Semua API key Gemini habis kuota.')
}

// --- Skema JSON (format Gemini: tipe kapital) -------------------------------

export interface AiSchema {
  type: string
  properties?: Record<string, AiSchema>
  items?: AiSchema
  required?: string[]
  enum?: string[]
}

/** Validasi lokal hasil Groq terhadap skema yang sama dengan Gemini. */
export function validateAgainstSchema(value: unknown, schema: AiSchema, path = '$'): string[] {
  const errors: string[] = []
  const type = schema.type.toUpperCase()
  if (type === 'OBJECT') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return [`${path} harus objek`]
    }
    const record = value as Record<string, unknown>
    for (const field of schema.required ?? []) {
      if (!(field in record) || record[field] === null || record[field] === undefined) {
        errors.push(`${path}.${field} wajib ada`)
      }
    }
    for (const [field, sub] of Object.entries(schema.properties ?? {})) {
      if (field in record && record[field] !== undefined) {
        errors.push(...validateAgainstSchema(record[field], sub, `${path}.${field}`))
      }
    }
  } else if (type === 'ARRAY') {
    if (!Array.isArray(value)) return [`${path} harus array`]
    if (schema.items) {
      value.forEach((item, index) =>
        errors.push(...validateAgainstSchema(item, schema.items as AiSchema, `${path}[${index}]`)),
      )
    }
  } else if (type === 'STRING') {
    if (typeof value !== 'string') errors.push(`${path} harus teks`)
    else if (schema.enum && !schema.enum.includes(value)) {
      errors.push(`${path} harus salah satu: ${schema.enum.join(', ')}`)
    }
  } else if (type === 'INTEGER' || type === 'NUMBER') {
    if (typeof value !== 'number' || !Number.isFinite(value)) errors.push(`${path} harus angka`)
  } else if (type === 'BOOLEAN') {
    if (typeof value !== 'boolean') errors.push(`${path} harus boolean`)
  }
  return errors
}

export function schemaPromptText(schema: AiSchema): string {
  return JSON.stringify(schema)
}

// --- Groq (OpenAI-compatible) ----------------------------------------------

export async function callGroqJson<T>(
  prompt: string,
  schema: AiSchema,
  settings: AiProviderSettings,
  fetchFn: typeof fetch = fetch,
): Promise<T> {
  if (!settings.groqKey) throw new Error('API key Groq belum diisi.')
  let response: Response
  try {
    response = await fetchFn('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${settings.groqKey}`,
      },
      body: JSON.stringify({
        model: settings.groqModel || defaultGroqModel,
        temperature: 0.85,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content:
              'Balas HANYA dengan satu objek JSON valid sesuai skema berikut (tipe kapital ala Gemini). Tanpa markdown, tanpa penjelasan.\nSkema: ' +
              schemaPromptText(schema),
          },
          { role: 'user', content: prompt },
        ],
      }),
    })
  } catch {
    throw new Error('Tidak bisa menghubungi Groq. Periksa koneksi internet kamu.')
  }
  if (response.status === 429) throw new AiHttpError(429, 'Kuota Groq sedang habis.')
  if ([400, 401, 403].includes(response.status)) {
    throw new AiHttpError(response.status, 'API key Groq ditolak. Periksa key di Settings.')
  }
  if (!response.ok) throw new AiHttpError(response.status, `Groq membalas error ${response.status}.`)
  const payload = (await response.json()) as {
    choices?: { message?: { content?: string } }[]
  }
  const text = payload.choices?.[0]?.message?.content?.trim()
  if (!text) throw new Error('Groq tidak mengembalikan teks.')
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new Error('Jawaban Groq bukan JSON valid.')
  }
  const errors = validateAgainstSchema(parsed, schema)
  if (errors.length) {
    throw new Error(`Jawaban Groq tidak sesuai skema: ${errors.slice(0, 3).join('; ')}`)
  }
  return parsed as T
}

export async function testGroqConnection(
  settings: AiProviderSettings,
  fetchFn: typeof fetch = fetch,
): Promise<void> {
  await callGroqJson<{ ok: string }>(
    'Balas JSON {"ok":"siap"}.',
    { type: 'OBJECT', properties: { ok: { type: 'STRING' } }, required: ['ok'] },
    settings,
    fetchFn,
  )
}
