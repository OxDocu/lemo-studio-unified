/**
 * Model Whisper lokal (faster-whisper, CPU int8).
 *
 * `base` terlalu banyak ngaco untuk audio live/campaign bahasa
 * Indonesia, jadi bawaan sekarang `small`: jauh lebih akurat, masih
 * masuk akal di CPU biasa. `medium` paling akurat tapi unduhan dan
 * prosesnya paling berat. Pilihan tersimpan di perangkat ini saja.
 */

export type WhisperModel = 'base' | 'small' | 'medium'

export const whisperModelOptions: {
  value: WhisperModel
  label: string
  note: string
}[] = [
  { value: 'base', label: 'Base — cepat, sering ngaco', note: 'Unduhan ±150 MB. Paling cepat, tapi kata produk/nama sering salah dengar.' },
  { value: 'small', label: 'Small — disarankan', note: 'Unduhan ±500 MB sekali. Jauh lebih akurat dari base, proses agak lebih lama di CPU.' },
  { value: 'medium', label: 'Medium — paling akurat, berat', note: 'Unduhan ±1,5 GB sekali. Paling akurat, proses paling lama dan makan RAM.' },
]

export const defaultWhisperModel: WhisperModel = 'small'

const storageKey = 'lemo-whisper-model-v1'

export function isWhisperModel(value: unknown): value is WhisperModel {
  return value === 'base' || value === 'small' || value === 'medium'
}

export function getWhisperModel(): WhisperModel {
  try {
    const saved = localStorage.getItem(storageKey)
    return isWhisperModel(saved) ? saved : defaultWhisperModel
  } catch {
    return defaultWhisperModel
  }
}

export function saveWhisperModel(model: WhisperModel): void {
  try {
    localStorage.setItem(storageKey, model)
  } catch {
    // localStorage penuh/tidak tersedia: pilihan berlaku sesi ini saja.
  }
}

const fileStem = (path: string) =>
  (path.split(/[\\/]/).pop() ?? path).replace(/\.[a-z0-9]+$/i, '')

/** Pecah hashtag/tag/nama file jadi kata istilah yang bisa didengar Whisper. */
function termsFrom(text: string): string[] {
  return text
    .replace(/[#@]/g, ' ')
    .split(/[^a-zA-Z0-9]+/)
    .map((word) => word.trim())
    .filter((word) => word.length >= 3 && !/^\d+$/.test(word))
}

/**
 * Prompt istilah untuk Whisper dari data campaign: nama campaign,
 * hashtag/tag wajib, dan nama file (biasanya nama model/produk/warna).
 * Tanpa ini nama produk seperti Patris/Rosalind/moccasin gampang
 * salah dengar jadi kata acak.
 */
export function buildCampaignInitialPrompt(input: {
  campaignName?: string
  hashtags?: string
  tag?: string
  sourcePath?: string
}): string {
  const seen = new Set<string>()
  const terms: string[] = []
  const sources = [
    input.campaignName ?? '',
    input.hashtags ?? '',
    input.tag ?? '',
    input.sourcePath ? fileStem(input.sourcePath) : '',
  ]
  for (const source of sources) {
    for (const term of termsFrom(source)) {
      const key = term.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      terms.push(term)
    }
  }
  const vocab = [
    'heels', 'sepatu wanita', 'sandal wanita', 'size', 'warna', 'moccasin',
    'cream', 'black', 'ivory', 'beige', 'mauve', 'empuk', 'nyaman', 'licin',
    'sole', 'slip on', 'keranjang kuning', 'checkout', 'diskon', 'harga',
    'ribu', 'guys', 'banget', 'nggak', 'udah', 'pakai', 'dipakai',
  ]
  const prompt = [
    'Transkrip video campaign produk bahasa Indonesia, orang berbicara santai.',
    terms.length ? `Istilah campaign dan produk: ${terms.slice(0, 40).join(', ')}.` : '',
    `Kata yang sering muncul: ${vocab.join(', ')}.`,
  ].filter(Boolean).join(' ')
  return prompt.slice(0, 800)
}
