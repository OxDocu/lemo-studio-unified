import { Check } from 'lucide-react'
import { MOTION_MODES } from '../lib/motionModes'
import { MOTION_MODE_STYLES, type MotionModeStyle } from '../lib/motionModeStyles'
import './videoModeGallery.css'

function patternBackground(style: MotionModeStyle): string {
  const base = `linear-gradient(180deg, ${style.bg[0]}, ${style.bg[1]})`
  switch (style.pattern) {
    case 'dots':
      return `radial-gradient(circle, ${style.accent2}55 2.5px, transparent 3px) 0 0/22px 22px, ${base}`
    case 'halftone':
      return `radial-gradient(circle, ${style.accent2}47 2px, transparent 2.6px) 0 0/16px 16px, ${base}`
    case 'grid':
      return `linear-gradient(${style.accent2}33 1px, transparent 1px) 0 0/100% 22px, linear-gradient(90deg, ${style.accent2}33 1px, transparent 1px) 0 0/22px 100%, ${base}`
    case 'stripes':
      return `repeating-linear-gradient(45deg, ${style.accent2}26 0 10px, transparent 10px 22px), ${base}`
    case 'rays':
      return `repeating-conic-gradient(from 0deg at 50% -10%, ${style.accent2}26 0deg 15deg, transparent 15deg 30deg), ${base}`
    case 'blobs':
      return `radial-gradient(circle at 18% 22%, ${style.accent2}59 0 26px, transparent 27px), radial-gradient(circle at 84% 68%, ${style.accent}40 0 20px, transparent 21px), ${base}`
    case 'waves':
      return `radial-gradient(ellipse 120% 34% at 50% 112%, ${style.accent}38 0 55%, transparent 56%), radial-gradient(ellipse 120% 30% at 50% 118%, ${style.accent2}4d 0 55%, transparent 56%), ${base}`
    default:
      return base
  }
}

function ModeStage({ modeId, large = false }: { modeId: string; large?: boolean }) {
  if (modeId === 'classic') {
    return (
      <div className={`video-mode-stage video-mode-stage-classic${large ? ' video-mode-stage-large' : ''}`}>
        <div className="video-mode-classic-photo" aria-hidden="true">
          <div className="video-mode-product" />
        </div>
        <span className="video-mode-stage-text">Stand Holder Lipat</span>
      </div>
    )
  }
  const style = MOTION_MODE_STYLES[modeId]
  if (!style) return null
  return (
    <div
      className={`video-mode-stage${large ? ' video-mode-stage-large' : ''}`}
      style={{ background: patternBackground(style), color: style.ink }}
    >
      <span className="video-mode-stage-badge" style={{ background: style.accent }}>PROMO</span>
      <div className="video-mode-product" style={{ borderColor: style.ink }} aria-hidden="true" />
      <span className="video-mode-stage-text">Stand Holder Lipat</span>
      <span className="video-mode-stage-cta" style={{ background: style.accent }}>Keranjang kiri bawah</span>
    </div>
  )
}

export default function VideoModeGallery({
  value,
  onChange,
}: {
  value: string
  onChange: (modeId: string) => void
}) {
  const selected = MOTION_MODES.find((mode) => mode.id === value) ?? MOTION_MODES[0]
  const style = MOTION_MODE_STYLES[selected.id]
  return (
    <div className="video-mode-gallery">
      <div className="video-mode-gallery-head">
        <div>
          <strong>Mode video</strong>
          <span>Pilih gaya visualnya dari contoh di bawah, bukan dari nama saja.</span>
        </div>
        <span className="video-mode-selected-name">{selected.label}</span>
      </div>
      <div className="video-mode-gallery-body">
        <div className="video-mode-grid" role="radiogroup" aria-label="Pilih mode video">
          {MOTION_MODES.map((mode) => {
            const active = mode.id === value
            return (
              <button
                aria-checked={active}
                className={`video-mode-card${active ? ' video-mode-card-selected' : ''}`}
                key={mode.id}
                onClick={() => onChange(mode.id)}
                role="radio"
                type="button"
              >
                <ModeStage modeId={mode.id} />
                <span className="video-mode-card-label">{mode.label}</span>
                {active && <span className="video-mode-card-check"><Check size={13} /></span>}
              </button>
            )
          })}
        </div>
        <figure className="video-mode-preview">
          <ModeStage large modeId={selected.id} />
          <figcaption>
            <strong>{selected.label}</strong>
            {style ? (
              <span>
                Pola {style.pattern}, masuk {style.enter}, teks {style.textFx}, transisi {style.transition}
                {style.confetti ? ', ada confetti' : ''}
              </span>
            ) : (
              <span>Foto produk memenuhi layar, gaya renderer asli.</span>
            )}
          </figcaption>
        </figure>
      </div>
    </div>
  )
}
