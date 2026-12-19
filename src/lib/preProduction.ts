// Pra-Produksi: rencana persiapan sebelum produksi video.
//
// Penyimpanan: localStorage perangkat ini saja, satu kunci
// `lemo-preproduction-v1` berisi daftar rencana + id rencana aktif.
// Tidak ada sinkronisasi ke server/akun; menghapus data aplikasi
// (atau pindah perangkat) berarti rencana ikut hilang.

export const PRE_PRODUCTION_STORAGE_KEY = 'lemo-preproduction-v1'

export interface ChecklistItem {
  id: string
  label: string
  done: boolean
}

export interface PreProductionPlan {
  id: string
  /** Judul / ide video. */
  title: string
  /** Produk atau topik yang dibahas. */
  productTopic: string
  /** Target penonton. */
  audience: string
  /** Hook pembuka (3 detik pertama). */
  hook: string
  /** Script / naskah. */
  script: string
  /** Shotlist: urutan adegan/klip. */
  shotlist: string
  /** Aset yang dibutuhkan (foto produk, musik, logo, dll). */
  assets: string
  /** Platform posting (TikTok, Reels, Shorts, Shopee Video, ...). */
  platform: string
  /** Jadwal posting, format nilai input datetime-local (boleh kosong). */
  postingAt: string
  checklist: ChecklistItem[]
  createdAt: string
  updatedAt: string
}

export interface PreProductionState {
  version: 1
  activePlanId: string
  plans: PreProductionPlan[]
}

export type PreProductionTextField =
  | 'title'
  | 'productTopic'
  | 'audience'
  | 'hook'
  | 'script'
  | 'shotlist'
  | 'assets'
  | 'platform'
  | 'postingAt'

/** Item checklist bawaan untuk rencana baru. */
export const DEFAULT_CHECKLIST_LABELS: string[] = [
  'Ide dan judul video sudah jelas',
  'Produk/topik siap, foto atau link produk sudah ada',
  'Hook 3 detik pertama sudah ditulis',
  'Naskah selesai dan sudah dibaca keras-keras (cek durasi)',
  'Shotlist urut dari awal sampai akhir',
  'Aset siap: foto/video produk, musik, logo, font',
  'Caption dan hashtag posting sudah disiapkan',
  'Jadwal posting sudah ditentukan',
]

function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID()
  }
  return `plan-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

export function createChecklistItem(label: string): ChecklistItem {
  return { id: newId(), label, done: false }
}

export function createPlan(title = ''): PreProductionPlan {
  const now = new Date().toISOString()
  return {
    id: newId(),
    title,
    productTopic: '',
    audience: '',
    hook: '',
    script: '',
    shotlist: '',
    assets: '',
    platform: '',
    postingAt: '',
    checklist: DEFAULT_CHECKLIST_LABELS.map(createChecklistItem),
    createdAt: now,
    updatedAt: now,
  }
}

/** Kosongkan isi rencana (checklist kembali ke bawaan), id tetap. */
export function resetPlan(plan: PreProductionPlan): PreProductionPlan {
  const fresh = createPlan()
  return { ...fresh, id: plan.id, createdAt: plan.createdAt }
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function sanitizeChecklist(value: unknown): ChecklistItem[] {
  if (!Array.isArray(value)) return DEFAULT_CHECKLIST_LABELS.map(createChecklistItem)
  const items: ChecklistItem[] = []
  for (const entry of value) {
    if (entry && typeof entry === 'object') {
      const record = entry as Record<string, unknown>
      const label = asString(record.label).trim()
      if (label) {
        items.push({
          id: asString(record.id) || newId(),
          label,
          done: record.done === true,
        })
      }
    }
  }
  return items
}

function sanitizePlan(value: unknown): PreProductionPlan | null {
  if (!value || typeof value !== 'object') return null
  const record = value as Record<string, unknown>
  const now = new Date().toISOString()
  return {
    id: asString(record.id) || newId(),
    title: asString(record.title),
    productTopic: asString(record.productTopic),
    audience: asString(record.audience),
    hook: asString(record.hook),
    script: asString(record.script),
    shotlist: asString(record.shotlist),
    assets: asString(record.assets),
    platform: asString(record.platform),
    postingAt: asString(record.postingAt),
    checklist: sanitizeChecklist(record.checklist),
    createdAt: asString(record.createdAt) || now,
    updatedAt: asString(record.updatedAt) || now,
  }
}

export function emptyState(): PreProductionState {
  const plan = createPlan()
  return { version: 1, activePlanId: plan.id, plans: [plan] }
}

/** Baca state dari localStorage; data rusak/kosong -> satu rencana baru. */
export function loadPreProductionState(): PreProductionState {
  try {
    const raw = window.localStorage.getItem(PRE_PRODUCTION_STORAGE_KEY)
    if (!raw) return emptyState()
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return emptyState()
    const record = parsed as Record<string, unknown>
    const plans = Array.isArray(record.plans)
      ? record.plans
          .map(sanitizePlan)
          .filter((plan): plan is PreProductionPlan => plan !== null)
      : []
    if (plans.length === 0) return emptyState()
    const activePlanId = plans.some((plan) => plan.id === record.activePlanId)
      ? (record.activePlanId as string)
      : plans[0].id
    return { version: 1, activePlanId, plans }
  } catch {
    return emptyState()
  }
}

/** Simpan state; false bila localStorage tidak tersedia/penuh. */
export function savePreProductionState(state: PreProductionState): boolean {
  try {
    window.localStorage.setItem(
      PRE_PRODUCTION_STORAGE_KEY,
      JSON.stringify(state),
    )
    return true
  } catch {
    return false
  }
}

export interface SkillReference {
  id: string
  title: string
  description: string
}

// Referensi skill pra-produksi yang sudah ada di aplikasi.
// Judul + deskripsi disalin PERSIS dari resources/skills/skills.json
// (bukan karangan); isi lengkapnya dibuka lewat menu Skills di mode
// lanjutan. Bila skills.json berubah, perbarui salinan ini.
export const PRE_PRODUCTION_SKILL_REFERENCES: SkillReference[] =
  [
    {
      "id": "hook-naskah-video",
      "title": "Hook & Naskah Video Pendek",
      "description": "Resep menulis hook dan naskah video pendek vertikal (TikTok/Reels/Shorts/Shopee Video) yang menahan penonton: uji senyap 3 detik, kerangka 4 beat STOP–STAKES–RUN–LAND, gaya hook, loop terbuka tunggal, dan format serah-terima naskah ke pipeline generate. Pakai skill ini setiap kali menyusun naskah video untuk kanal Kak Rara / Bang Dika sebelum produksi (skill video-afiliasi-lokal / motion-graphic-2d). Diadaptasi dengan kata sendiri dari viral-short-script (raphaelbgr/ai-video-prompting), tiktok-script-writer (Affitor, MIT), dan viral-copywriter (prrcarvalho)."
    },
    {
      "id": "tiktok-script",
      "title": "🎬 TikTok Script — Short-Form Video Script Builder",
      "description": "\"Use when the user says 'TikTok script', 'TikTok video', 'Reels script', 'Shorts script', 'short-form video', or wants to create a script for vertical short-form video content.\""
    },
    {
      "id": "storyboard-previsualization",
      "title": "Storyboard and previsualization direction",
      "description": "Provider-independent storyboard and previsualization direction for AI agents turning briefs, scripts, treatments, ads, films, social videos, and generated-media concepts into shot-by-shot boards, animatics, previs plans, camera/blocking/movement direction, reference packs, AI image/video prompt plans, review workflows, continuity checks, and production handoffs."
    },
    {
      "id": "segment-selector-brief",
      "title": "Pemilih Segmen Berbasis Brief",
      "description": "Pilih segmen klip dari transkrip banyak sumber berdasarkan aturan brief campaign (Clippo) — bab semantik, penilaian kepatuhan brief, daftar kandidat untuk persetujuan operator, lalu serahkan ke renderer clip-pro."
    },
    {
      "id": "flow-affiliate-video",
      "title": "Flow Affiliate Video",
      "description": "Bikin paket lengkap untuk video affiliate pendek (TikTok/Reels/Shorts/Shopee Video) yang dibuat di Google Flow (Veo) dengan karakter yang ngomong. Output-nya script, prompt per klip untuk Flow, teks caption/subtitle ber-timing, dan caption posting plus hashtag. Pakai skill ini setiap kali user menyebut Flow, Veo, prompt video AI, video affiliate, video review produk, karakter ngomong, talking character, UGC AI, konten jualan, atau minta dibikinin prompt video dari nama/deskripsi produk, walaupun user nggak bilang \"skill\" atau nggak nyebut format spesifik."
    }
  ]
