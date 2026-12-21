// Video modes for the affiliate renderer. 'classic' is the original
// full-frame photo renderer; every other id is a motion-graphic mode
// implemented in the render page (render-demo.html MOTION_MODES), where the
// product floats as an object over a designed background. Keep the ids in
// sync with MOTION_MODES in src-tauri/src/render-demo.html and the
// validation list in src-tauri/src/lib.rs.
export interface MotionModeOption {
  id: string
  label: string
}

export const MOTION_MODES: MotionModeOption[] = [
  { id: 'classic', label: 'Klasik — foto layar penuh' },
  { id: 'pastel-pop', label: 'Pastel Pop' },
  { id: 'biru-segar', label: 'Biru Segar' },
  { id: 'pink-manis', label: 'Pink Manis' },
  { id: 'kuning-ceria', label: 'Kuning Ceria' },
  { id: 'mint-tenang', label: 'Mint Tenang' },
  { id: 'lavender-lembut', label: 'Lavender Lembut' },
  { id: 'senja-oranye', label: 'Senja Oranye' },
  { id: 'mono-elegan', label: 'Mono Elegan' },
  { id: 'neon-malam', label: 'Neon Malam' },
  { id: 'krim-vintage', label: 'Krim Vintage' },
  { id: 'merah-berani', label: 'Merah Berani' },
  { id: 'awan-lembut', label: 'Awan Lembut' },
  { id: 'permen', label: 'Permen' },
  { id: 'tropis', label: 'Tropis' },
  { id: 'emas-premium', label: 'Emas Premium' },
  { id: 'putih-bersih', label: 'Putih Bersih' },
  { id: 'fajar', label: 'Fajar' },
  { id: 'elektrik', label: 'Elektrik' },
  { id: 'stroberi', label: 'Stroberi' },
  { id: 'kopi-susu', label: 'Kopi Susu' },
]

// Total duration window for motion-graphic modes, storyboard or
// voice-synced. Keep in sync with MOTION_MIN/MAX_DURATION_SECONDS in
// src-tauri/src/lib.rs. Classic mode keeps its wider legacy range.
export const MOTION_MIN_DURATION_SECONDS = 10
export const MOTION_MAX_DURATION_SECONDS = 60

export function isMotionDurationAllowed(totalSeconds: number): boolean {
  return Number.isFinite(totalSeconds)
    && totalSeconds >= MOTION_MIN_DURATION_SECONDS
    && totalSeconds <= MOTION_MAX_DURATION_SECONDS
}

export function isMotionMode(mode: string | undefined): boolean {
  if (!mode || mode === 'classic') return false
  // Custom modes (custom:<id>) render through the same motion-graphic
  // engine; their definition travels in workflow.customMotionMode.
  if (mode.startsWith('custom:')) return true
  return MOTION_MODES.some((option) => option.id === mode)
}
