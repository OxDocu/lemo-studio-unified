// Visual style data for the Video Mode gallery.
// Transcribed verbatim from MOTION_MODES in src-tauri/src/render-demo.html
// (the actual renderer). Keep in sync: a check script compares all fields.
// 'classic' has no motion palette; it renders the photo full-frame.
export interface MotionModeStyle {
  bg: [string, string]
  ink: string
  accent: string
  accent2: string
  pattern: 'blobs' | 'waves' | 'dots' | 'rays' | 'grid' | 'halftone' | 'stripes' | 'none'
  enter: string
  textFx: string
  transition: string
  confetti?: boolean
  dark?: boolean
}

export const MOTION_MODE_STYLES: Record<string, MotionModeStyle> = {
  'pastel-pop': { bg: ['#bfe8fd', '#fff3c4'], ink: '#0b3054', accent: '#ec008c', accent2: '#ffc93c', pattern: 'blobs', enter: 'pop', textFx: 'pop', transition: 'zoom', confetti: true },
  'biru-segar': { bg: ['#aee3ff', '#e8fbff'], ink: '#083b66', accent: '#0284c7', accent2: '#38bdf8', pattern: 'waves', enter: 'rise', textFx: 'slide', transition: 'slide' },
  'pink-manis': { bg: ['#ffd6ec', '#fff0f7'], ink: '#6d1039', accent: '#ec4899', accent2: '#f9a8d4', pattern: 'dots', enter: 'pop', textFx: 'pop', transition: 'iris' },
  'kuning-ceria': { bg: ['#fff3b0', '#fffbe8'], ink: '#5b4a00', accent: '#f59e0b', accent2: '#ec008c', pattern: 'rays', enter: 'zoom', textFx: 'pop', transition: 'whip', confetti: true },
  'mint-tenang': { bg: ['#d9fbe9', '#f4fff9'], ink: '#0c4a34', accent: '#10b981', accent2: '#6ee7b7', pattern: 'blobs', enter: 'rise', textFx: 'slide', transition: 'blur' },
  'lavender-lembut': { bg: ['#e6dcff', '#faf7ff'], ink: '#3b2a63', accent: '#8b5cf6', accent2: '#c4b5fd', pattern: 'dots', enter: 'pop', textFx: 'slide', transition: 'dissolve' },
  'senja-oranye': { bg: ['#ffd9b0', '#fff3e2'], ink: '#5f2d0c', accent: '#ea580c', accent2: '#fbbf24', pattern: 'waves', enter: 'slide', textFx: 'pop', transition: 'drop' },
  'mono-elegan': { bg: ['#f4f4f5', '#ffffff'], ink: '#18181b', accent: '#18181b', accent2: '#a1a1aa', pattern: 'none', enter: 'rise', textFx: 'slide', transition: 'fade' },
  'neon-malam': { bg: ['#0b1026', '#1b1140'], ink: '#f5f3ff', accent: '#22d3ee', accent2: '#f472b6', pattern: 'grid', enter: 'zoom', textFx: 'pop', transition: 'glitch', dark: true },
  'krim-vintage': { bg: ['#f7ead2', '#fdf8ec'], ink: '#4a3421', accent: '#b45309', accent2: '#d97706', pattern: 'halftone', enter: 'rise', textFx: 'type', transition: 'blur' },
  'merah-berani': { bg: ['#ffe1e1', '#fff5f5'], ink: '#5f0f0f', accent: '#dc2626', accent2: '#f97316', pattern: 'rays', enter: 'zoom', textFx: 'pop', transition: 'whip' },
  'awan-lembut': { bg: ['#e3f2ff', '#ffffff'], ink: '#1e3a5f', accent: '#60a5fa', accent2: '#93c5fd', pattern: 'blobs', enter: 'rise', textFx: 'slide', transition: 'fade' },
  'permen': { bg: ['#ffe4f1', '#e0f7ff'], ink: '#6d1039', accent: '#ec008c', accent2: '#06b6d4', pattern: 'stripes', enter: 'pop', textFx: 'pop', transition: 'spin', confetti: true },
  'tropis': { bg: ['#ccfbf1', '#fef9c3'], ink: '#134e4a', accent: '#0d9488', accent2: '#84cc16', pattern: 'waves', enter: 'slide', textFx: 'slide', transition: 'slide' },
  'emas-premium': { bg: ['#101828', '#1d2939'], ink: '#f9fafb', accent: '#d4af37', accent2: '#f6e27a', pattern: 'none', enter: 'rise', textFx: 'slide', transition: 'zoom', dark: true },
  'putih-bersih': { bg: ['#ffffff', '#f1f5f9'], ink: '#0f172a', accent: '#0ea5e9', accent2: '#64748b', pattern: 'none', enter: 'rise', textFx: 'slide', transition: 'fade' },
  'fajar': { bg: ['#ffe5d4', '#ffeef7'], ink: '#612a0c', accent: '#f97316', accent2: '#ec4899', pattern: 'blobs', enter: 'pop', textFx: 'pop', transition: 'dissolve' },
  'elektrik': { bg: ['#dbeafe', '#eff6ff'], ink: '#172554', accent: '#2563eb', accent2: '#06b6d4', pattern: 'grid', enter: 'zoom', textFx: 'pop', transition: 'glitch' },
  'stroberi': { bg: ['#ffe4e6', '#fff1f2'], ink: '#4c0519', accent: '#e11d48', accent2: '#fb7185', pattern: 'dots', enter: 'pop', textFx: 'pop', transition: 'iris', confetti: true },
  'kopi-susu': { bg: ['#efe6da', '#faf6f0'], ink: '#3f2d20', accent: '#92400e', accent2: '#d6a05a', pattern: 'halftone', enter: 'rise', textFx: 'type', transition: 'dissolve' },
}
