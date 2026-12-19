// Kategori preset skill, dipetakan eksplisit dari id asli di
// resources/skills/skills.json (41 skill + aturan global).
// Skill baru yang belum dipetakan jatuh ke "Lainnya" agar tetap tampil.

export interface SkillCategory {
  id: string
  label: string
  /** Warna aksen kartu (gradasi panggung mini). */
  accent: string
  skillIds: string[]
}

export const SKILL_CATEGORIES: SkillCategory[] = [
  {
    id: 'hook-naskah',
    label: 'Hook & Naskah',
    accent: '#e9ad7e',
    skillIds: [
      'hook-naskah-video',
      'tiktok-script',
      'ig-hook-extractor',
      'viral-reverse-engineering',
      'youtube-storytelling',
    ],
  },
  {
    id: 'caption-teks',
    label: 'Caption & Teks',
    accent: '#ffd93b',
    skillIds: ['lower-thirds'],
  },
  {
    id: 'audio-suara',
    label: 'Audio & Suara',
    accent: '#5cffc0',
    skillIds: [
      'audio-mixing-mastering',
      'sound-design-foley',
      'flow-suara-konsisten',
    ],
  },
  {
    id: 'motion-animasi',
    label: 'Motion & Animasi',
    accent: '#b79cff',
    skillIds: [
      'animated-infographic',
      'animation-principles',
      'bang-motion',
      'chart-animation',
      'explainer-video',
      'javascript-animation',
      'lemo-opuscar-film',
      'motion-art-direction',
      'motion-graphic-2d',
      'remotion-video',
      'repo-launch-video',
      'talking-head-b-roll',
    ],
  },
  {
    id: 'karakter',
    label: 'Karakter',
    accent: '#ff9db1',
    skillIds: [
      'character-design-continuity',
      'karakter-keluarga-andi-dona-jodi',
      'karakter-tetap-affiliate',
    ],
  },
  {
    id: 'produk-broll',
    label: 'Produk & B-Roll',
    accent: '#7ed6ff',
    skillIds: [
      'flow-broll-produk',
      'video-produk-melayang',
      'flow-affiliate-skincare',
    ],
  },
  {
    id: 'thumbnail',
    label: 'Thumbnail',
    accent: '#ffb37e',
    skillIds: ['thumbnail-cover'],
  },
  {
    id: 'workflow-flow',
    label: 'Workflow / Flow',
    accent: '#9fe870',
    skillIds: [
      'ai-video-to-shorts-repurposing-engine',
      'cinematic-shot-direction',
      'content-atomizer',
      'edit-footage-asli',
      'flow-affiliate-gaya-video',
      'flow-affiliate-video',
      'flow-durasi-klip',
      'flow-kontinuitas-gerak',
      'lighting-direction',
      'segment-selector-brief',
      'storyboard-previsualization',
      'video-afiliasi-lokal',
      'video-prompt-enam-bagian',
    ],
  },
]

export const FALLBACK_CATEGORY: SkillCategory = {
  id: 'lainnya',
  label: 'Lainnya',
  accent: '#a39d94',
  skillIds: [],
}

const CATEGORY_BY_SKILL = new Map<string, SkillCategory>()
for (const category of SKILL_CATEGORIES) {
  for (const skillId of category.skillIds) {
    CATEGORY_BY_SKILL.set(skillId, category)
  }
}

export function categoryForSkill(skillId: string): SkillCategory {
  return CATEGORY_BY_SKILL.get(skillId) ?? FALLBACK_CATEGORY
}
