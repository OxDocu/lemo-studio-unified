// Transform pratinjau caption yang dihitung dari posisi playhead,
// meniru tag ASS di crates/caption-core/src/preset_render.rs persis:
// intro 45% durasi grup (dijepit 50..600ms), easing \t(accel) libass
// adalah pangkat: faktor = progres^accel. Dengan dihitung dari
// playhead (bukan animasi CSS yang jalan sendiri), pratinjau yang
// dijeda/digeser di tengah intro sama dengan frame hasil render di
// detik yang sama.

export interface CaptionAnimTransform {
  scale: number
  opacity: number
  /** Geser horizontal dalam cqw (persen lebar panggung 9:16). */
  translateXCqw: number
  /** Geser vertikal dalam cqw (tinggi panggung = 177,78 cqw). */
  translateYCqw: number
  rotateDeg: number
  /** Lebar garis bawah 0..1 (animasi underline-grow). */
  underline: number
}

const IDENTITY: CaptionAnimTransform = {
  scale: 1,
  opacity: 1,
  translateXCqw: 0,
  translateYCqw: 0,
  rotateDeg: 0,
  underline: 0,
}

export function captionIntroMs(durationMs: number): number {
  const duration = Math.max(1, durationMs)
  return Math.min(Math.max(Math.floor(duration * 0.45), 50), 600, Math.max(duration, 50))
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value))
const lerp = (from: number, to: number, t: number) => from + (to - from) * t

/** Skala pop ASS: 40% -> 112% (accel 0,6) -> 100%. */
function popScale(elapsedMs: number, introMs: number): number {
  const up = (introMs * 9) / 16
  if (elapsedMs <= 0) return 0.4
  if (elapsedMs < up) return lerp(0.4, 1.12, Math.pow(elapsedMs / up, 0.6))
  if (elapsedMs < introMs) return lerp(1.12, 1, (elapsedMs - up) / Math.max(1, introMs - up))
  return 1
}

export function captionAnimTransform(
  animationId: string | null,
  elapsedMs: number,
  durationMs: number,
): CaptionAnimTransform {
  if (!animationId) return { ...IDENTITY }
  const duration = Math.max(1, durationMs)
  const elapsed = Math.min(Math.max(0, elapsedMs), duration)
  const intro = captionIntroMs(duration)
  const progress = clamp01(elapsed / intro)
  switch (animationId) {
    case 'pop':
      return { ...IDENTITY, scale: popScale(elapsed, intro) }
    case 'zoom-in': {
      const t = Math.pow(progress, 0.7)
      return { ...IDENTITY, scale: lerp(0.1, 1, t), opacity: t }
    }
    case 'fade':
      return { ...IDENTITY, opacity: progress }
    case 'slide-up':
      // ASS: move dari y + 8% tinggi, fad(intro,0).
      return {
        ...IDENTITY,
        opacity: progress,
        translateYCqw: (1 - progress) * 0.08 * (1600 / 9),
      }
    case 'slide-left':
      return {
        ...IDENTITY,
        opacity: progress,
        translateXCqw: -(1 - progress) * 25,
      }
    case 'slide-right':
      return {
        ...IDENTITY,
        opacity: progress,
        translateXCqw: (1 - progress) * 25,
      }
    case 'drop-down':
      return {
        ...IDENTITY,
        opacity: progress,
        translateYCqw: (progress - 1) * 0.22 * (1600 / 9),
      }
    case 'bounce': {
      const drop = 0.09 * (1600 / 9)
      const segments: [number, number, number][] = [
        [40, -drop, 0],
        [25, 0, -drop / 3],
        [20, -drop / 3, 0],
        [15, 0, -drop / 8],
      ]
      let cursor = 0
      for (const [percent, from, to] of segments) {
        const seg = Math.max(20, (intro * percent) / 100)
        if (elapsed < cursor + seg) {
          return { ...IDENTITY, translateYCqw: lerp(from, to, (elapsed - cursor) / seg) }
        }
        cursor += seg
      }
      const settle = Math.max(20, intro / 8)
      if (elapsed < cursor + settle) {
        return {
          ...IDENTITY,
          translateYCqw: lerp(-drop / 8, 0, (elapsed - cursor) / settle),
        }
      }
      return { ...IDENTITY }
    }
    case 'wiggle': {
      const swing = 140
      const swings = Math.min(8, Math.max(2, Math.floor((duration * 3) / 5 / swing)))
      if (elapsed >= swings * swing + swing) return { ...IDENTITY }
      const index = Math.min(swings, Math.floor(elapsed / swing))
      const fromAngle = index === 0
        ? -4
        : (index - 1) % 2 === 0
          ? 4 * (1 - (index - 1) / (swings + 1))
          : -4 * (1 - (index - 1) / (swings + 1))
      const toAngle = index >= swings
        ? 0
        : index % 2 === 0
          ? 4 * (1 - index / (swings + 1))
          : -4 * (1 - index / (swings + 1))
      const t = clamp01((elapsed - index * swing) / swing)
      return { ...IDENTITY, rotateDeg: lerp(fromAngle, toAngle, t) }
    }
    case 'pulse': {
      const beat = 420
      const beats = Math.min(10, Math.max(1, Math.floor((duration - 120) / beat)))
      if (elapsed >= beats * beat) return { ...IDENTITY }
      const phase = (elapsed % beat) / beat
      const scale = phase < 0.5
        ? lerp(1, 1.14, phase * 2)
        : lerp(1.14, 1, (phase - 0.5) * 2)
      return { ...IDENTITY, scale }
    }
    case 'underline-grow':
      return {
        ...IDENTITY,
        opacity: progress,
        underline: clamp01(elapsed / Math.min(700, Math.max(80, duration / 2))),
      }
    case 'kinetik':
      // Di ASS kinetik diskala per kata; pemanggil memberi elapsed
      // sejak kata aktif mulai dan durasi segmen kata itu.
      return { ...IDENTITY, scale: kinetikScale(elapsed, duration) }
    default:
      return { ...IDENTITY }
  }
}

/** Skala kinetik ASS per kata: 82% -> 108% (accel 0,55) -> 100%. */
export function kinetikScale(elapsedMs: number, segmentMs: number): number {
  const pop = Math.min(220, Math.max(40, segmentMs * 0.6))
  if (elapsedMs <= 0) return 0.82
  if (elapsedMs < pop) return lerp(0.82, 1.08, Math.pow(elapsedMs / pop, 0.55))
  if (elapsedMs < pop + 120) return lerp(1.08, 1, (elapsedMs - pop) / 120)
  return 1
}

/** Pop bawaan preset kata-per-kata ASS: 85% -> 108% -> 100% dalam 160ms. */
export function presetPopScale(elapsedMs: number, durationMs: number): number {
  const total = Math.min(durationMs, 160)
  if (durationMs < 40 || elapsedMs >= total) return 1
  const up = (total * 90) / 160
  if (elapsedMs < up) return lerp(0.85, 1.08, elapsedMs / up)
  return lerp(1.08, 1, (elapsedMs - up) / Math.max(1, total - up))
}

/**
 * Kemajuan sapuan kotak (0..1): sapuan-masuk 45% durasi accel 0,6,
 * kotak-memanjang 65% durasi linear, sama seperti render_box_animation.
 */
export function boxSweepProgress(
  boxAnimationId: string,
  elapsedMs: number,
  durationMs: number,
): number {
  const duration = Math.max(1, durationMs)
  if (boxAnimationId === 'sapuan-masuk') {
    const grow = Math.min(600, Math.max(80, duration * 0.45))
    return Math.pow(clamp01(elapsedMs / grow), 0.6)
  }
  if (boxAnimationId === 'kotak-memanjang') {
    const grow = Math.min(4000, Math.max(80, duration * 0.65))
    return clamp01(elapsedMs / grow)
  }
  return 1
}

/** Skala kotak berdenyut ASS: denyut 460ms, puncak 107% x 112%. */
export function boxPulseScale(
  elapsedMs: number,
  durationMs: number,
): { x: number; y: number } {
  const beat = 460
  const beats = Math.min(12, Math.max(1, Math.floor(durationMs / beat)))
  if (elapsedMs >= beats * beat) return { x: 1, y: 1 }
  const phase = (elapsedMs % beat) / beat
  const peak = phase < 0.5 ? phase * 2 : 1 - (phase - 0.5) * 2
  return { x: lerp(1, 1.07, peak), y: lerp(1, 1.12, peak) }
}

/**
 * Opasitas jejak kata sebelumnya pada sorotan-berjalan: ASS alpha
 * &H70& memudar ke transparan dalam min(280ms, durasi segmen).
 */
export function boxTrailOpacity(elapsedInWordMs: number, segmentMs: number): number {
  const fade = Math.min(280, Math.max(1, segmentMs))
  const start = 1 - 0x70 / 255
  return start * (1 - clamp01(elapsedInWordMs / fade))
}
