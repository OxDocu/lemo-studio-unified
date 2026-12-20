// Visual preview styles for the caption preset gallery.
//
// Source of truth: crates/caption-core/presets/*.json (the same files the
// Rust renderer embeds). Every color, font, outline, shadow, box, glow,
// emphasis mode, and uppercase flag below is transcribed from those files;
// nothing here is invented. The Tauri `list_caption_presets` command only
// returns id/name/category/fontFamily/wordsPerLine, so the gallery needs
// this mapping to preview each preset faithfully.
//
// Font files themselves are not bundled into the frontend (they live in
// crates/caption-core/assets/fonts for the ASS renderer), so previews use
// the named family when installed on the system and fall back otherwise.

export type CaptionEmphasis =
  | 'none'
  | 'fill'
  | 'color_active'
  | 'underline_active'
  | 'scale_active'

export interface CaptionPresetStyle {
  /** CSS font-family stack; first entry is the preset's real family. */
  fontFamily: string
  fontWeight: number
  uppercase: boolean
  /** Letter spacing in px at preview scale (preset value is for 1080px wide). */
  letterSpacing: number
  /** Relative font size: preset size / 96, so 1 ≈ the largest presets. */
  sizeScale: number
  textColor: string
  highlightColor: string
  outlineColor: string
  /** Outline width in px at preview scale (preset outline / ~4). */
  outlineWidth: number
  /** CSS text-shadow offset in px, 0 when the preset has no shadow. */
  shadowOffset: number
  /** Warna bayangan CSS; kosong = hitam transparan bawaan. */
  shadowColor?: string
  /** Background box color, or null when the preset has no box. */
  boxColor: string | null
  /** Glow color for neon-style presets, or null. */
  glowColor: string | null
  emphasis: CaptionEmphasis
  /** Active-word scale for scale_active presets (1 = no scaling). */
  emphasisScale: number
  /** True when the preset JSON sets "animation": "pop". */
  pop: boolean
}

const POPPINS = "'Poppins', 'Segoe UI', Arial, sans-serif"
const POPPINS_XB = "'Poppins ExtraBold', 'Poppins', 'Segoe UI', Arial, sans-serif"
const ANTON = "'Anton', 'Arial Narrow', Impact, sans-serif"
const BANGERS = "'Bangers', 'Comic Sans MS', Impact, sans-serif"

export const CAPTION_PRESET_STYLES: Record<string, CaptionPresetStyle> = {
  // kata_per_kata
  'kata-tebal-putih': {
    fontFamily: POPPINS_XB, fontWeight: 800, uppercase: true, letterSpacing: 0,
    sizeScale: 1, textColor: '#FFFFFF', highlightColor: '#FFE14D',
    outlineColor: '#000000', outlineWidth: 2, shadowOffset: 2,
    boxColor: null, glowColor: null, emphasis: 'none', emphasisScale: 1, pop: true,
  },
  'kata-anton-kuning': {
    fontFamily: ANTON, fontWeight: 400, uppercase: true, letterSpacing: 0.5,
    sizeScale: 1.02, textColor: '#FFD400', highlightColor: '#FFFFFF',
    outlineColor: '#000000', outlineWidth: 2, shadowOffset: 3,
    boxColor: null, glowColor: null, emphasis: 'none', emphasisScale: 1, pop: true,
  },
  'kata-bangers': {
    fontFamily: BANGERS, fontWeight: 400, uppercase: true, letterSpacing: 0.5,
    sizeScale: 1.04, textColor: '#FF9F1C', highlightColor: '#FFFFFF',
    outlineColor: '#1A1A1A', outlineWidth: 2, shadowOffset: 2,
    boxColor: null, glowColor: null, emphasis: 'none', emphasisScale: 1, pop: false,
  },
  'kata-kotak-merah': {
    fontFamily: POPPINS_XB, fontWeight: 800, uppercase: true, letterSpacing: 0,
    sizeScale: 0.92, textColor: '#FFFFFF', highlightColor: '#FFE14D',
    outlineColor: '#8B0A3C', outlineWidth: 0, shadowOffset: 2,
    boxColor: '#8B0A3C', glowColor: null, emphasis: 'none', emphasisScale: 1, pop: true,
  },
  // baris_bergaya
  'baris-isi-kuning': {
    fontFamily: POPPINS, fontWeight: 700, uppercase: false, letterSpacing: 0,
    sizeScale: 0.71, textColor: '#FFFFFF', highlightColor: '#FFE14D',
    outlineColor: '#000000', outlineWidth: 2, shadowOffset: 1,
    boxColor: null, glowColor: null, emphasis: 'fill', emphasisScale: 1, pop: false,
  },
  'baris-kotak-hitam': {
    fontFamily: POPPINS, fontWeight: 700, uppercase: false, letterSpacing: 0,
    sizeScale: 0.67, textColor: '#FFFFFF', highlightColor: '#FFE14D',
    outlineColor: '#000000', outlineWidth: 0, shadowOffset: 0,
    boxColor: '#000000', glowColor: null, emphasis: 'none', emphasisScale: 1, pop: false,
  },
  'baris-kotak-kuning': {
    fontFamily: POPPINS, fontWeight: 700, uppercase: false, letterSpacing: 0,
    sizeScale: 0.67, textColor: '#111111', highlightColor: '#8B0A3C',
    outlineColor: '#FFE14D', outlineWidth: 0, shadowOffset: 0,
    boxColor: '#FFE14D', glowColor: null, emphasis: 'none', emphasisScale: 1, pop: false,
  },
  'baris-neon-mint': {
    fontFamily: POPPINS_XB, fontWeight: 800, uppercase: true, letterSpacing: 1,
    sizeScale: 0.75, textColor: '#5CFFC0', highlightColor: '#FFFFFF',
    outlineColor: '#003820', outlineWidth: 1.5, shadowOffset: 0,
    boxColor: null, glowColor: '#5CFFC0', emphasis: 'none', emphasisScale: 1, pop: false,
  },
  // model baru (visualisasi 51 disetujui user)
  'stiker-putih': {
    fontFamily: POPPINS_XB, fontWeight: 800, uppercase: true, letterSpacing: 0,
    sizeScale: 0.88, textColor: '#111111', highlightColor: '#E63946',
    outlineColor: '#FFFFFF', outlineWidth: 0, shadowOffset: 2,
    boxColor: '#FFFFFF', glowColor: null, emphasis: 'none', emphasisScale: 1, pop: true,
  },
  'kotak-kaca': {
    fontFamily: POPPINS, fontWeight: 700, uppercase: false, letterSpacing: 0,
    sizeScale: 0.67, textColor: '#FFFFFF', highlightColor: '#FFE14D',
    outlineColor: '#000000', outlineWidth: 0, shadowOffset: 0,
    boxColor: 'rgba(0, 0, 0, 0.6)', glowColor: null, emphasis: 'none', emphasisScale: 1, pop: false,
  },
  'stabilo-lime': {
    fontFamily: POPPINS_XB, fontWeight: 800, uppercase: false, letterSpacing: 0,
    sizeScale: 0.71, textColor: '#111111', highlightColor: '#FF2E88',
    outlineColor: '#C6FF3D', outlineWidth: 0, shadowOffset: 0,
    boxColor: '#C6FF3D', glowColor: null, emphasis: 'none', emphasisScale: 1, pop: false,
  },
  'neon-pink': {
    fontFamily: POPPINS_XB, fontWeight: 800, uppercase: true, letterSpacing: 1,
    sizeScale: 0.75, textColor: '#FF4FD8', highlightColor: '#FFFFFF',
    outlineColor: '#40002E', outlineWidth: 1.5, shadowOffset: 0,
    boxColor: null, glowColor: '#FF4FD8', emphasis: 'none', emphasisScale: 1, pop: false,
  },
  'bayangan-pop': {
    fontFamily: POPPINS_XB, fontWeight: 800, uppercase: true, letterSpacing: 0,
    sizeScale: 0.81, textColor: '#FFFFFF', highlightColor: '#FFE14D',
    outlineColor: '#111111', outlineWidth: 1.5, shadowOffset: 3, shadowColor: '#FF2E88',
    boxColor: null, glowColor: null, emphasis: 'color_active', emphasisScale: 1, pop: false,
  },
  'outline-komik': {
    fontFamily: BANGERS, fontWeight: 400, uppercase: true, letterSpacing: 0.5,
    sizeScale: 1.08, textColor: '#FFFFFF', highlightColor: '#FFE14D',
    outlineColor: '#000000', outlineWidth: 3, shadowOffset: 2,
    boxColor: null, glowColor: null, emphasis: 'none', emphasisScale: 1, pop: true,
  },
  // penekanan_kata
  'tekan-warna-kuning': {
    fontFamily: POPPINS_XB, fontWeight: 800, uppercase: true, letterSpacing: 0.5,
    sizeScale: 0.81, textColor: '#FFFFFF', highlightColor: '#FFE14D',
    outlineColor: '#000000', outlineWidth: 2, shadowOffset: 2,
    boxColor: null, glowColor: null, emphasis: 'color_active', emphasisScale: 1, pop: false,
  },
  'tekan-besar': {
    fontFamily: POPPINS_XB, fontWeight: 800, uppercase: true, letterSpacing: 0,
    sizeScale: 0.79, textColor: '#FFFFFF', highlightColor: '#C6FF3D',
    outlineColor: '#000000', outlineWidth: 2, shadowOffset: 2,
    boxColor: null, glowColor: null, emphasis: 'scale_active', emphasisScale: 1.18, pop: false,
  },
  'tekan-garis-bawah': {
    fontFamily: ANTON, fontWeight: 400, uppercase: true, letterSpacing: 0.5,
    sizeScale: 0.96, textColor: '#FFFFFF', highlightColor: '#FFE14D',
    outlineColor: '#000000', outlineWidth: 1.5, shadowOffset: 1,
    boxColor: null, glowColor: null, emphasis: 'underline_active', emphasisScale: 1, pop: false,
  },
  'tekan-ungu-kotak-gelap': {
    fontFamily: POPPINS, fontWeight: 700, uppercase: false, letterSpacing: 0,
    sizeScale: 0.75, textColor: '#FFFFFF', highlightColor: '#B388FF',
    outlineColor: '#141414', outlineWidth: 0, shadowOffset: 0,
    boxColor: '#141414', glowColor: null, emphasis: 'color_active', emphasisScale: 1, pop: false,
  },
}

// Gaya polos saat saklar model mati (plain_caption_preset di caption-core).
CAPTION_PRESET_STYLES['polos'] = {
  fontFamily: POPPINS_XB, fontWeight: 800, uppercase: false, letterSpacing: 0,
  sizeScale: 0.75, textColor: '#FFFFFF', highlightColor: '#FFD400',
  outlineColor: '#000000', outlineWidth: 1.5, shadowOffset: 1,
  boxColor: null, glowColor: null, emphasis: 'none', emphasisScale: 1, pop: false,
}

const FALLBACK_STYLE: CaptionPresetStyle = {
  fontFamily: POPPINS, fontWeight: 700, uppercase: false, letterSpacing: 0,
  sizeScale: 0.8, textColor: '#FFFFFF', highlightColor: '#FFE14D',
  outlineColor: '#000000', outlineWidth: 2, shadowOffset: 2,
  boxColor: null, glowColor: null, emphasis: 'color_active', emphasisScale: 1, pop: false,
}

export function captionPresetStyle(presetId: string): CaptionPresetStyle {
  return CAPTION_PRESET_STYLES[presetId] ?? FALLBACK_STYLE
}

export const CAPTION_CATEGORY_LABELS: Record<string, string> = {
  kata_per_kata: 'Kata per kata',
  baris_bergaya: 'Baris bergaya',
  penekanan_kata: 'Penekanan kata',
}
