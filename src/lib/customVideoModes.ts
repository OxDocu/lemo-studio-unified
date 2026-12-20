// Custom video modes made by the user in the Video Mode gallery.
//
// The library of custom modes lives in localStorage on this device (same
// pattern as uiMode / pre-production). When a custom mode is picked for a
// project, a snapshot of its definition is also stored in the project
// workflow (workflow.customMotionMode in SQLite), so rendering keeps
// working even if the library entry is later edited or deleted, and on
// another machine that opens the same project database.
//
// A definition is only ever palette + pattern + motion choices from the
// enums the renderer (render-demo.html) actually supports. It is
// validated here, again in Rust (lib.rs), and again in the renderer.
import type { MotionModeStyle } from './motionModeStyles'

export interface CustomMotionModeDef {
  label: string
  bg: [string, string]
  /** Gradient direction in degrees; 180 = top to bottom (renderer default). */
  bgAngle: number
  ink: string
  accent: string
  accent2: string
  pattern: MotionModeStyle['pattern']
  /** Pattern strength / size / drift speed, percent of renderer default. */
  patternOpacity: number
  patternScale: number
  patternSpeed: number
  /** Product stage size percent, vertical centre percent, frame treatment. */
  productSize: number
  productY: number
  productFrame: 'sticker' | 'none' | 'rounded' | 'circle'
  frameColor: string
  frameRadius: number
  shadowOpacity: number
  shadowBlur: number
  /** Floating bob + tilt amount, percent. */
  bobAmount: number
  /** Badge chip: empty text = product name (renderer default). */
  badgeText: string
  badgeColor: string | null
  badgeTextColor: string
  badgeSize: number
  badgeX: number
  badgeY: number
  titleColor: string | null
  titleSize: number
  titleWeight: number
  titleAlign: 'center' | 'left' | 'right'
  /** Vertical shift of headline block, percent of frame height (-10..10). */
  titleY: number
  /** Free headline placement: anchor centre at titleX/titleYAbs percent. */
  titleFree: boolean
  titleX: number
  titleYAbs: number
  titleRotation: number
  supportText: string
  supportColor: string | null
  supportSize: number
  ctaColor: string | null
  ctaTextColor: string
  ctaSize: number
  ctaY: number
  ctaPulse: boolean
  showArrow: boolean
  arrowColor: string | null
  confettiAmount: number
  confettiSize: number
  showProgress: boolean
  progressColor: string | null
  /** Entrance + text animation speed, percent (higher = faster). */
  enterSpeed: number
  textSpeed: number
  enter: string
  textFx: string
  transition: string
  confetti: boolean
  dark: boolean
}

export interface CustomVideoMode {
  id: string
  def: CustomMotionModeDef
}

export const CUSTOM_MODE_PREFIX = 'custom:'
const STORAGE_KEY = 'lemo-custom-video-modes-v1'

export const CUSTOM_PATTERNS = ['blobs', 'waves', 'dots', 'rays', 'grid', 'halftone', 'stripes', 'none'] as const
export const CUSTOM_ENTERS = ['pop', 'rise', 'slide', 'zoom'] as const
export const CUSTOM_TEXT_FX = ['pop', 'slide', 'type'] as const
export const CUSTOM_TRANSITIONS = [
  'zoom', 'slide', 'iris', 'whip', 'blur', 'dissolve', 'drop', 'fade',
  'glitch', 'spin', 'wipe', 'flash', 'cut',
] as const

export const PATTERN_LABELS: Record<string, string> = {
  blobs: 'Gelembung', waves: 'Gelombang', dots: 'Titik-titik', rays: 'Sinar',
  grid: 'Kotak-kotak', halftone: 'Halftone', stripes: 'Garis miring', none: 'Polos',
}
export const ENTER_LABELS: Record<string, string> = {
  pop: 'Pop membal', rise: 'Naik halus', slide: 'Geser masuk', zoom: 'Zoom masuk',
}
export const TEXT_FX_LABELS: Record<string, string> = {
  pop: 'Pop per kata', slide: 'Geser per kata', type: 'Mesin tik',
}
export const FRAME_LABELS: Record<string, string> = {
  sticker: 'Stiker putih', none: 'Tanpa bingkai', rounded: 'Sudut membulat', circle: 'Lingkaran',
}
export const TRANSITION_LABELS: Record<string, string> = {
  zoom: 'Zoom', slide: 'Geser', iris: 'Lingkaran', whip: 'Whip cepat',
  blur: 'Blur', dissolve: 'Larut', drop: 'Jatuh', fade: 'Pudar',
  glitch: 'Glitch', spin: 'Putar', wipe: 'Sapu', flash: 'Kilatan', cut: 'Potong langsung',
}

const HEX = /^#[0-9a-fA-F]{6}$/

export function isHexColor(value: unknown): value is string {
  return typeof value === 'string' && HEX.test(value)
}

/** Returns a clean definition, or null when anything is unsupported. */
export function sanitizeCustomModeDef(raw: unknown): CustomMotionModeDef | null {
  if (!raw || typeof raw !== 'object') return null
  const d = raw as Record<string, unknown>
  const label = typeof d.label === 'string' ? d.label.trim().slice(0, 40) : ''
  if (!label || [...label].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)) return null
  if (!Array.isArray(d.bg) || d.bg.length !== 2 || !d.bg.every(isHexColor)) return null
  if (!isHexColor(d.ink) || !isHexColor(d.accent) || !isHexColor(d.accent2)) return null
  if (!CUSTOM_PATTERNS.includes(d.pattern as never)) return null
  if (!CUSTOM_ENTERS.includes(d.enter as never)) return null
  if (!CUSTOM_TEXT_FX.includes(d.textFx as never)) return null
  if (!CUSTOM_TRANSITIONS.includes(d.transition as never)) return null
  const num = (value: unknown, fallback: number, min: number, max: number) =>
    typeof value === 'number' && Number.isFinite(value)
      ? Math.min(max, Math.max(min, Math.round(value)))
      : fallback
  const optColor = (value: unknown) => (isHexColor(value) ? value.toLowerCase() : null)
  const text = (value: unknown, max: number) =>
    typeof value === 'string' && ![...value].some((c) => c.charCodeAt(0) < 32)
      ? value.trim().slice(0, max)
      : ''
  return {
    label,
    bg: [d.bg[0].toLowerCase(), d.bg[1].toLowerCase()],
    ink: d.ink.toLowerCase(),
    accent: d.accent.toLowerCase(),
    accent2: d.accent2.toLowerCase(),
    pattern: d.pattern as MotionModeStyle['pattern'],
    bgAngle: num(d.bgAngle, 180, 0, 360),
    patternOpacity: num(d.patternOpacity, 100, 0, 100),
    patternScale: num(d.patternScale, 100, 40, 250),
    patternSpeed: num(d.patternSpeed, 100, 0, 300),
    productSize: num(d.productSize, 100, 50, 130),
    productY: num(d.productY, 32, 20, 78),
    productFrame: (['sticker', 'none', 'rounded', 'circle'].includes(d.productFrame as string)
      ? d.productFrame
      : 'sticker') as CustomMotionModeDef['productFrame'],
    frameColor: isHexColor(d.frameColor) ? d.frameColor.toLowerCase() : '#ffffff',
    frameRadius: num(d.frameRadius, 100, 0, 300),
    shadowOpacity: num(d.shadowOpacity, 100, 0, 100),
    shadowBlur: num(d.shadowBlur, 100, 0, 300),
    bobAmount: num(d.bobAmount, 100, 0, 250),
    badgeText: text(d.badgeText, 24),
    badgeColor: optColor(d.badgeColor),
    badgeTextColor: isHexColor(d.badgeTextColor) ? d.badgeTextColor.toLowerCase() : '#ffffff',
    badgeSize: num(d.badgeSize, 100, 50, 200),
    badgeX: num(d.badgeX, 43, 0, 100),
    badgeY: num(d.badgeY, 10, 3, 25),
    titleColor: optColor(d.titleColor),
    titleSize: num(d.titleSize, 100, 50, 180),
    titleWeight: num(d.titleWeight, 800, 400, 900),
    titleAlign: (['center', 'left', 'right'].includes(d.titleAlign as string)
      ? d.titleAlign
      : 'center') as CustomMotionModeDef['titleAlign'],
    titleY: num(d.titleY, 0, -12, 12),
    titleFree: d.titleFree === true,
    titleX: num(d.titleX, 43, 0, 100),
    titleYAbs: num(d.titleYAbs, 18, 0, 100),
    titleRotation: num(d.titleRotation, 0, -45, 45),
    supportText: text(d.supportText, 60),
    supportColor: optColor(d.supportColor),
    supportSize: num(d.supportSize, 100, 50, 200),
    ctaColor: optColor(d.ctaColor),
    ctaTextColor: isHexColor(d.ctaTextColor) ? d.ctaTextColor.toLowerCase() : '#ffffff',
    ctaSize: num(d.ctaSize, 100, 50, 200),
    ctaY: num(d.ctaY, 60, 30, 95),
    ctaPulse: d.ctaPulse !== false,
    showArrow: d.showArrow !== false,
    arrowColor: optColor(d.arrowColor),
    confettiAmount: num(d.confettiAmount, 22, 0, 80),
    confettiSize: num(d.confettiSize, 100, 40, 300),
    showProgress: d.showProgress !== false,
    progressColor: optColor(d.progressColor),
    enterSpeed: num(d.enterSpeed, 100, 40, 300),
    textSpeed: num(d.textSpeed, 100, 40, 300),
    enter: d.enter as string,
    textFx: d.textFx as string,
    transition: d.transition as string,
    confetti: d.confetti === true,
    dark: d.dark === true,
  }
}

export function defToStyle(def: CustomMotionModeDef): MotionModeStyle {
  return {
    bg: def.bg, ink: def.ink, accent: def.accent, accent2: def.accent2,
    pattern: def.pattern, enter: def.enter, textFx: def.textFx,
    transition: def.transition, confetti: def.confetti, dark: def.dark,
  }
}

export function newCustomModeId(label: string): string {
  const slug = label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24) || 'mode'
  const rand = Math.random().toString(36).slice(2, 8)
  return `${CUSTOM_MODE_PREFIX}${slug}-${rand}`
}

export function loadCustomVideoModes(): CustomVideoMode[] {
  try {
    if (typeof localStorage === 'undefined') return []
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]') as unknown
    if (!Array.isArray(parsed)) return []
    const modes: CustomVideoMode[] = []
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue
      const { id, def } = item as { id?: unknown; def?: unknown }
      const clean = sanitizeCustomModeDef(def)
      if (typeof id === 'string' && id.startsWith(CUSTOM_MODE_PREFIX) && clean) {
        modes.push({ id, def: clean })
      }
    }
    return modes
  } catch {
    return []
  }
}

export function saveCustomVideoModes(modes: CustomVideoMode[]): void {
  try {
    if (typeof localStorage === 'undefined') return
    localStorage.setItem(STORAGE_KEY, JSON.stringify(modes))
  } catch {
    // Storage full/blocked: the in-memory list still works this session.
  }
}

export function defaultCustomDef(): CustomMotionModeDef {
  return {
    label: 'Mode Saya',
    bg: ['#dbeafe', '#fdf4ff'],
    ink: '#1e1b4b',
    accent: '#7c3aed',
    accent2: '#f59e0b',
    pattern: 'blobs',
    bgAngle: 180,
    patternOpacity: 100,
    patternScale: 100,
    patternSpeed: 100,
    productSize: 100,
    productY: 32,
    productFrame: 'sticker',
    frameColor: '#ffffff',
    frameRadius: 100,
    shadowOpacity: 100,
    shadowBlur: 100,
    bobAmount: 0, // foto diam secara default; user bisa menaikkan sendiri
    badgeText: '',
    badgeColor: null,
    badgeTextColor: '#ffffff',
    badgeSize: 100,
    badgeX: 43,
    badgeY: 10,
    titleColor: null,
    titleSize: 100,
    titleWeight: 800,
    titleAlign: 'center',
    titleY: 0,
    titleFree: false,
    titleX: 43,
    titleYAbs: 18,
    titleRotation: 0,
    supportText: '',
    supportColor: null,
    supportSize: 100,
    ctaColor: null,
    ctaTextColor: '#ffffff',
    ctaSize: 100,
    ctaY: 60,
    ctaPulse: true,
    showArrow: true,
    arrowColor: null,
    confettiAmount: 22,
    confettiSize: 100,
    showProgress: true,
    progressColor: null,
    enterSpeed: 100,
    textSpeed: 100,
    enter: 'pop',
    textFx: 'pop',
    transition: 'zoom',
    confetti: false,
    dark: false,
  }
}
