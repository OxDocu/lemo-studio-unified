import { useRef, useState } from 'react'
import { Check, Copy, Pencil, Plus, Trash2 } from 'lucide-react'
import { Link } from 'react-router-dom'
import { MOTION_MODES } from '../lib/motionModes'
import { MOTION_MODE_STYLES, type MotionModeStyle } from '../lib/motionModeStyles'
import {
  CUSTOM_ENTERS,
  CUSTOM_PATTERNS,
  CUSTOM_TEXT_FX,
  CUSTOM_TRANSITIONS,
  ENTER_LABELS,
  FRAME_LABELS,
  PATTERN_LABELS,
  TEXT_FX_LABELS,
  TRANSITION_LABELS,
  defaultCustomDef,
  defToStyle,
  loadCustomVideoModes,
  newCustomModeId,
  sanitizeCustomModeDef,
  saveCustomVideoModes,
  type CustomMotionModeDef,
  type CustomVideoMode,
} from '../lib/customVideoModes'
import './videoModeGallery.css'

function patternBackground(style: MotionModeStyle, def?: CustomMotionModeDef): string {
  const angle = def ? def.bgAngle : 180
  const base = `linear-gradient(${angle}deg, ${style.bg[0]}, ${style.bg[1]})`
  const size = def ? def.patternScale / 100 : 1
  const alpha = def ? Math.round((def.patternOpacity / 100) * 255).toString(16).padStart(2, '0') : null
  const a2 = alpha ? `${style.accent2}${alpha}` : `${style.accent2}55`
  const ac = alpha ? `${style.accent}${alpha}` : `${style.accent}40`
  switch (style.pattern) {
    case 'dots':
      return `radial-gradient(circle, ${a2} 2.5px, transparent 3px) 0 0/${22 * size}px ${22 * size}px, ${base}`
    case 'halftone':
      return `radial-gradient(circle, ${a2} 2px, transparent 2.6px) 0 0/${16 * size}px ${16 * size}px, ${base}`
    case 'grid':
      return `linear-gradient(${a2} 1px, transparent 1px) 0 0/100% ${22 * size}px, linear-gradient(90deg, ${a2} 1px, transparent 1px) 0 0/${22 * size}px 100%, ${base}`
    case 'stripes':
      return `repeating-linear-gradient(45deg, ${a2} 0 ${10 * size}px, transparent ${10 * size}px ${22 * size}px), ${base}`
    case 'rays':
      return `repeating-conic-gradient(from 0deg at 50% -10%, ${a2} 0deg 15deg, transparent 15deg 30deg), ${base}`
    case 'blobs':
      return `radial-gradient(circle at 18% 22%, ${a2} 0 ${26 * size}px, transparent ${27 * size}px), radial-gradient(circle at 84% 68%, ${ac} 0 ${20 * size}px, transparent ${21 * size}px), ${base}`
    case 'waves':
      return `radial-gradient(ellipse 120% 34% at 50% 112%, ${ac} 0 55%, transparent 56%), radial-gradient(ellipse 120% 30% at 50% 118%, ${a2} 0 55%, transparent 56%), ${base}`
    default:
      return base
  }
}

function ModeStage({
  modeId,
  styleOverride,
  def,
  large = false,
  onDragTitle,
}: {
  modeId: string
  styleOverride?: MotionModeStyle
  def?: CustomMotionModeDef
  large?: boolean
  onDragTitle?: (xPercent: number, yPercent: number) => void
}) {
  const stageRef = useRef<HTMLDivElement>(null)
  function dragTitle(event: React.PointerEvent) {
    if (!onDragTitle || !stageRef.current) return
    event.preventDefault()
    const rect = stageRef.current.getBoundingClientRect()
    const move = (ev: PointerEvent) => {
      const x = Math.min(100, Math.max(0, Math.round(((ev.clientX - rect.left) / rect.width) * 100)))
      const y = Math.min(100, Math.max(0, Math.round(((ev.clientY - rect.top) / rect.height) * 100)))
      onDragTitle(x, y)
    }
    move(event.nativeEvent)
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }
  if (modeId === 'classic' && !styleOverride) {
    return (
      <div className={`video-mode-stage video-mode-stage-classic${large ? ' video-mode-stage-large' : ''}`}>
        <div className="video-mode-classic-photo" aria-hidden="true">
          <div className="video-mode-product" />
        </div>
        <span className="video-mode-stage-text">Stand Holder Lipat</span>
      </div>
    )
  }
  const style = styleOverride ?? MOTION_MODE_STYLES[modeId]
  if (!style) return null
  const titleFree = def?.titleFree
  return (
    <div
      className={`video-mode-stage${large ? ' video-mode-stage-large' : ''}`}
      onPointerDown={onDragTitle ? dragTitle : undefined}
      ref={stageRef}
      style={{ background: patternBackground(style, def), color: style.ink, cursor: onDragTitle ? 'crosshair' : undefined, touchAction: onDragTitle ? 'none' : undefined }}
      title={onDragTitle ? 'Klik / seret untuk menaruh judul di mana saja' : undefined}
    >
      <span
        className="video-mode-stage-badge"
        style={{
          background: def?.badgeColor ?? style.accent,
          color: def?.badgeTextColor ?? '#fff',
          fontSize: def ? `${0.5 * (def.badgeSize / 100)}em` : undefined,
          left: def ? `${def.badgeX}%` : undefined,
          top: def ? `${def.badgeY}%` : undefined,
          transform: def ? 'translate(-50%, -50%)' : undefined,
        }}
      >
        {def?.badgeText || 'PROMO'}
      </span>
      {def?.confetti && (
        <span className="video-mode-stage-confetti" aria-hidden="true">
          {Array.from({ length: Math.min(24, def.confettiAmount) }).map((_, i) => (
            <i
              key={i}
              style={{
                left: `${(i * 37) % 100}%`,
                top: `${(i * 53) % 90}%`,
                width: 5 * (def.confettiSize / 100),
                height: 3.5 * (def.confettiSize / 100),
                background: [style.accent, style.accent2, '#fff', style.ink][i % 4],
              }}
            />
          ))}
        </span>
      )}
      <div
        className="video-mode-product"
        style={{
          borderColor: def && def.productFrame !== 'none' ? def.frameColor : style.ink,
          borderWidth: def?.productFrame === 'none' ? 0 : undefined,
          borderRadius: def?.productFrame === 'circle' ? '50%' : def ? `${12 * (def.frameRadius / 100)}%` : undefined,
          width: def ? `${46 * (def.productSize / 100)}%` : undefined,
          marginTop: def ? `${(def.productY - 32) * 1.6}%` : undefined,
          boxShadow: def
            ? `0 ${8 * (def.shadowBlur / 100)}px ${18 * (def.shadowBlur / 100)}px rgba(0,0,0,${0.22 * (def.shadowOpacity / 100)})`
            : undefined,
        }}
        aria-hidden="true"
      />
      <span
        className={`video-mode-stage-text${onDragTitle ? ' video-mode-stage-text-draggable' : ''}`}
        onPointerDown={onDragTitle ? dragTitle : undefined}
        style={{
          color: def?.titleColor ?? undefined,
          fontSize: def ? `${(large ? 1.05 : 0.72) * (def.titleSize / 100)}em` : undefined,
          fontWeight: def?.titleWeight,
          textAlign: def?.titleAlign,
          transform: def?.titleRotation ? `rotate(${def.titleRotation}deg)` : undefined,
          ...(titleFree
            ? {
                position: 'absolute' as const,
                left: `${def.titleX}%`,
                top: `${def.titleYAbs}%`,
                translate: '-50% -50%',
                width: '86%',
              }
            : def
              ? { marginTop: `${def.titleY * 2}%` }
              : {}),
        }}
        title={onDragTitle ? 'Seret untuk memindah teks' : undefined}
      >
        Stand Holder Lipat
      </span>
      {def?.supportText && (
        <span
          className="video-mode-stage-support"
          style={{
            color: def.supportColor ?? style.ink,
            fontSize: `${0.55 * (def.supportSize / 100)}em`,
          }}
        >
          {def.supportText}
        </span>
      )}
      <span
        className="video-mode-stage-cta"
        style={{
          background: def?.ctaColor ?? style.accent,
          color: def?.ctaTextColor ?? '#fff',
          fontSize: def ? `${(large ? 0.7 : 0.52) * (def.ctaSize / 100)}em` : undefined,
          ...(def ? { position: 'absolute' as const, left: '50%', top: `${def.ctaY}%`, translate: '-50% -50%' } : {}),
        }}
      >
        Keranjang kiri bawah
      </span>
      {def?.showArrow && <span className="video-mode-stage-arrow" style={{ color: def.arrowColor ?? style.accent }}>↙</span>}
      {(!def || def.showProgress) && (
        <span
          className="video-mode-stage-progress"
          style={{ background: def?.progressColor ?? style.accent }}
          aria-hidden="true"
        />
      )}
    </div>
  )
}


function SliderField({
  label, value, min, max, unit = '%', onChange,
}: {
  label: string; value: number; min: number; max: number; unit?: string
  onChange: (value: number) => void
}) {
  return (
    <label className="video-mode-editor-slider">
      <span>{label}: <strong>{value}{unit}</strong></span>
      <span className="video-mode-editor-slider-row">
        <input max={max} min={min} onChange={(e) => onChange(Number(e.target.value))} type="range" value={value} />
        <input
          aria-label={`${label} (angka)`}
          max={max} min={min}
          onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) onChange(Math.min(max, Math.max(min, v))) }}
          type="number" value={value}
        />
      </span>
    </label>
  )
}

function OptColorField({
  label, value, fallback, onChange,
}: {
  label: string; value: string | null; fallback: string
  onChange: (value: string | null) => void
}) {
  return (
    <span className="video-mode-editor-color">
      <span>{label}{value === null ? ' (otomatis)' : ''}</span>
      <span className="video-mode-editor-color-row">
        <input aria-label={label} onChange={(e) => onChange(e.target.value)} type="color" value={value ?? fallback} />
        {value !== null && (
          <button className="video-mode-cancel-button" onClick={() => onChange(null)} type="button">Otomatis</button>
        )}
      </span>
    </span>
  )
}

interface EditorState {
  editingId: string | null
  def: CustomMotionModeDef
}

function ColorField({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (value: string) => void
}) {
  return (
    <label className="video-mode-editor-color">
      <span>{label}</span>
      <span className="video-mode-editor-color-row">
        <input
          aria-label={label}
          onChange={(event) => onChange(event.target.value)}
          type="color"
          value={value}
        />
        <input
          aria-label={`${label} (hex)`}
          maxLength={7}
          onChange={(event) => {
            const next = event.target.value
            if (/^#[0-9a-fA-F]{0,6}$/.test(next)) onChange(next.length === 7 ? next.toLowerCase() : value)
          }}
          spellCheck={false}
          type="text"
          value={value}
        />
      </span>
    </label>
  )
}

export default function VideoModeGallery({
  value,
  customValue,
  onChange,
  variant = 'compact',
}: {
  value: string
  /** Snapshot stored in the project, used when the picked custom mode is
   * no longer in this device's library. */
  customValue?: CustomMotionModeDef | null
  onChange: (modeId: string, customDef?: CustomMotionModeDef | null) => void
  /** compact = storyboard picker only; manage = full library + editor on
   * the Mode Video Saya page (Pra-Produksi). */
  variant?: 'compact' | 'manage'
}) {
  const manage = variant === 'manage'
  const [customModes, setCustomModes] = useState<CustomVideoMode[]>(() => loadCustomVideoModes())
  const [editor, setEditor] = useState<EditorState | null>(null)

  const selectedCustom = customModes.find((mode) => mode.id === value)
  const selectedSnapshot = !selectedCustom && value.startsWith('custom:') ? customValue : null
  const selectedLabel =
    selectedCustom?.def.label ??
    selectedSnapshot?.label ??
    MOTION_MODES.find((mode) => mode.id === value)?.label ??
    MOTION_MODES[0].label
  const selectedStyle = selectedCustom
    ? defToStyle(selectedCustom.def)
    : selectedSnapshot
      ? defToStyle(selectedSnapshot)
      : MOTION_MODE_STYLES[value]

  function persist(next: CustomVideoMode[]) {
    setCustomModes(next)
    saveCustomVideoModes(next)
  }

  function saveEditor() {
    if (!editor) return
    const clean = sanitizeCustomModeDef(editor.def)
    if (!clean) return
    if (editor.editingId) {
      const next = customModes.map((mode) =>
        mode.id === editor.editingId ? { id: mode.id, def: clean } : mode,
      )
      persist(next)
      if (value === editor.editingId) onChange(editor.editingId, clean)
    } else {
      const mode: CustomVideoMode = { id: newCustomModeId(clean.label), def: clean }
      persist([...customModes, mode])
      onChange(mode.id, clean)
    }
    setEditor(null)
  }

  function deleteMode(mode: CustomVideoMode) {
    if (!window.confirm(`Hapus mode custom "${mode.def.label}"? Proyek yang sudah memakainya tetap bisa render dari salinan di proyek.`)) return
    persist(customModes.filter((item) => item.id !== mode.id))
    if (editor?.editingId === mode.id) setEditor(null)
    if (value === mode.id) onChange('classic', null)
  }

  function duplicateDef(def: CustomMotionModeDef): CustomVideoMode | null {
    const label = def.label.endsWith(' salinan')
      ? def.label
      : `${def.label.slice(0, 32)} salinan`
    const clean = sanitizeCustomModeDef({ ...def, label })
    if (!clean) return null
    const mode: CustomVideoMode = { id: newCustomModeId(clean.label), def: clean }
    persist([...customModes, mode])
    return mode
  }

  function duplicateMode(mode: CustomVideoMode) {
    const copy = duplicateDef(mode.def)
    if (copy) onChange(copy.id, copy.def)
  }

  function duplicateEditor() {
    if (!editor) return
    const copy = duplicateDef(editor.def)
    if (!copy) return
    onChange(copy.id, copy.def)
    setEditor({ editingId: copy.id, def: { ...copy.def, bg: [...copy.def.bg] } })
  }

  const draftValid = editor ? sanitizeCustomModeDef(editor.def) !== null : false
  const set = (patch: Partial<CustomMotionModeDef>) =>
    editor && setEditor({ ...editor, def: { ...editor.def, ...patch } })

  return (
    <div className={`video-mode-gallery${manage ? ' video-mode-gallery-manage' : ''}`}>
      <div className="video-mode-gallery-head">
        <div>
          <strong>{manage ? 'Galeri mode video' : 'Mode video'}</strong>
          <span>
            {manage
              ? '21 mode bawaan plus mode custom buatanmu. Edit, duplikat, atau hapus dari sini.'
              : 'Pilih gaya visualnya dari contoh di bawah, bukan dari nama saja.'}
          </span>
        </div>
        <span className="video-mode-selected-name">{selectedLabel}</span>
        {manage ? (
          <button
            className="video-mode-create-button"
            onClick={() => setEditor({ editingId: null, def: defaultCustomDef() })}
            type="button"
          >
            <Plus size={14} /> Buat Mode Sendiri
          </button>
        ) : (
          <Link className="video-mode-manage-link" to="/pra-produksi/mode-video">
            Kelola mode di Pra-Produksi
          </Link>
        )}
      </div>

      {manage && editor && (
        <div className="video-mode-editor video-mode-editor-manage">
          <div className="video-mode-editor-preview">
            <div className="video-mode-editor-stage-wrap">
              <ModeStage def={editor.def} large modeId="custom:draft" onDragTitle={(x,y)=>setEditor({...editor,def:{...editor.def,titleFree:true,titleX:x,titleYAbs:y}})} styleOverride={defToStyle(editor.def)} />
              <span className="video-mode-safezone video-mode-safezone-top" aria-hidden="true">Tab atas 8%</span>
              <span className="video-mode-safezone video-mode-safezone-rail" aria-hidden="true">Rel kanan</span>
              <span className="video-mode-safezone video-mode-safezone-bottom" aria-hidden="true">Kartu produk 35% — kosongkan</span>
            </div>
            <span>Pratinjau langsung + panduan zona aman</span>
          </div>
          <div className="video-mode-editor-fields">
            <label className="video-mode-editor-name">
              <span>Nama mode</span>
              <input
                maxLength={40}
                onChange={(event) =>
                  setEditor({ ...editor, def: { ...editor.def, label: event.target.value } })
                }
                placeholder="mis. Ungu Brand Saya"
                type="text"
                value={editor.def.label}
              />
            </label>
            <div className="video-mode-editor-colors">
              <ColorField
                label="Latar atas"
                onChange={(bg0) => setEditor({ ...editor, def: { ...editor.def, bg: [bg0, editor.def.bg[1]] } })}
                value={editor.def.bg[0]}
              />
              <ColorField
                label="Latar bawah"
                onChange={(bg1) => setEditor({ ...editor, def: { ...editor.def, bg: [editor.def.bg[0], bg1] } })}
                value={editor.def.bg[1]}
              />
              <ColorField
                label="Warna teks"
                onChange={(ink) => setEditor({ ...editor, def: { ...editor.def, ink } })}
                value={editor.def.ink}
              />
              <ColorField
                label="Aksen"
                onChange={(accent) => setEditor({ ...editor, def: { ...editor.def, accent } })}
                value={editor.def.accent}
              />
              <ColorField
                label="Aksen kedua"
                onChange={(accent2) => setEditor({ ...editor, def: { ...editor.def, accent2 } })}
                value={editor.def.accent2}
              />
            </div>
            <div className="video-mode-editor-selects">
              <label>
                <span>Pola latar</span>
                <select
                  onChange={(event) =>
                    setEditor({ ...editor, def: { ...editor.def, pattern: event.target.value as CustomMotionModeDef['pattern'] } })
                  }
                  value={editor.def.pattern}
                >
                  {CUSTOM_PATTERNS.map((pattern) => (
                    <option key={pattern} value={pattern}>{PATTERN_LABELS[pattern]}</option>
                  ))}
                </select>
              </label>
              <label>
                <span>Gaya masuk produk</span>
                <select
                  onChange={(event) => setEditor({ ...editor, def: { ...editor.def, enter: event.target.value } })}
                  value={editor.def.enter}
                >
                  {CUSTOM_ENTERS.map((enter) => (
                    <option key={enter} value={enter}>{ENTER_LABELS[enter]}</option>
                  ))}
                </select>
              </label>
              <label>
                <span>Animasi teks</span>
                <select
                  onChange={(event) => setEditor({ ...editor, def: { ...editor.def, textFx: event.target.value } })}
                  value={editor.def.textFx}
                >
                  {CUSTOM_TEXT_FX.map((textFx) => (
                    <option key={textFx} value={textFx}>{TEXT_FX_LABELS[textFx]}</option>
                  ))}
                </select>
              </label>
              <label>
                <span>Transisi antar scene</span>
                <select
                  onChange={(event) => setEditor({ ...editor, def: { ...editor.def, transition: event.target.value } })}
                  value={editor.def.transition}
                >
                  {CUSTOM_TRANSITIONS.map((transition) => (
                    <option key={transition} value={transition}>{TRANSITION_LABELS[transition]}</option>
                  ))}
                </select>
              </label>
            </div>
            <div className="video-mode-editor-toggles">
              <label>
                <input
                  checked={editor.def.confetti}
                  onChange={(event) => setEditor({ ...editor, def: { ...editor.def, confetti: event.target.checked } })}
                  type="checkbox"
                /> Confetti
              </label>
              <label>
                <input
                  checked={editor.def.dark}
                  onChange={(event) => setEditor({ ...editor, def: { ...editor.def, dark: event.target.checked } })}
                  type="checkbox"
                /> Latar gelap
              </label>
            </div>

            <fieldset className="video-mode-editor-group">
              <legend>Latar &amp; pola</legend>
              <div className="video-mode-editor-sliders">
                <SliderField label="Arah gradien" max={360} min={0} onChange={(v) => set({ bgAngle: v })} unit="°" value={editor.def.bgAngle} />
                <SliderField label="Kekuatan pola" max={100} min={0} onChange={(v) => set({ patternOpacity: v })} value={editor.def.patternOpacity} />
                <SliderField label="Ukuran pola" max={250} min={40} onChange={(v) => set({ patternScale: v })} value={editor.def.patternScale} />
                <SliderField label="Kecepatan pola" max={300} min={0} onChange={(v) => set({ patternSpeed: v })} value={editor.def.patternSpeed} />
              </div>
            </fieldset>
            <fieldset className="video-mode-editor-group">
              <legend>Produk &amp; bingkai</legend>
              <div className="video-mode-editor-sliders">
                <SliderField label="Ukuran produk" max={130} min={50} onChange={(v) => set({ productSize: v })} value={editor.def.productSize} />
                <SliderField label="Posisi produk Y" max={78} min={20} onChange={(v) => set({ productY: v })} value={editor.def.productY} />
                <SliderField label="Kelengkungan bingkai" max={300} min={0} onChange={(v) => set({ frameRadius: v })} value={editor.def.frameRadius} />
                <SliderField label="Kekuatan bayangan" max={100} min={0} onChange={(v) => set({ shadowOpacity: v })} value={editor.def.shadowOpacity} />
                <SliderField label="Blur bayangan" max={300} min={0} onChange={(v) => set({ shadowBlur: v })} value={editor.def.shadowBlur} />
                <SliderField label="Gerakan melayang" max={250} min={0} onChange={(v) => set({ bobAmount: v })} value={editor.def.bobAmount} />
              </div>
              <div className="video-mode-editor-selects">
                <label>
                  <span>Bentuk bingkai</span>
                  <select onChange={(e) => set({ productFrame: e.target.value as CustomMotionModeDef['productFrame'] })} value={editor.def.productFrame}>
                    {Object.entries(FRAME_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </label>
              </div>
              <div className="video-mode-editor-colors">
                <ColorField label="Warna bingkai" onChange={(v) => set({ frameColor: v })} value={editor.def.frameColor} />
              </div>
            </fieldset>
            <fieldset className="video-mode-editor-group">
              <legend>Badge</legend>
              <label className="video-mode-editor-name">
                <span>Teks badge (kosong = nama produk)</span>
                <input maxLength={24} onChange={(e) => set({ badgeText: e.target.value })} placeholder="PROMO" type="text" value={editor.def.badgeText} />
              </label>
              <div className="video-mode-editor-colors">
                <OptColorField fallback={editor.def.accent} label="Warna badge" onChange={(v) => set({ badgeColor: v })} value={editor.def.badgeColor} />
                <ColorField label="Warna teks badge" onChange={(v) => set({ badgeTextColor: v })} value={editor.def.badgeTextColor} />
              </div>
              <div className="video-mode-editor-sliders">
                <SliderField label="Ukuran badge" max={200} min={50} onChange={(v) => set({ badgeSize: v })} value={editor.def.badgeSize} />
                <SliderField label="Posisi badge X" max={100} min={0} onChange={(v) => set({ badgeX: v })} value={editor.def.badgeX} />
                <SliderField label="Posisi badge Y" max={25} min={3} onChange={(v) => set({ badgeY: v })} value={editor.def.badgeY} />
              </div>
            </fieldset>
            <fieldset className="video-mode-editor-group">
              <legend>Judul &amp; teks pendukung</legend>
              <div className="video-mode-editor-toggles">
                <label>
                  <input checked={editor.def.titleFree} onChange={(e) => set({ titleFree: e.target.checked })} type="checkbox" />
                  Posisi judul bebas (seret teks di pratinjau)
                </label>
              </div>
              <div className="video-mode-editor-sliders">
                <SliderField label="Posisi judul X" max={100} min={0} onChange={(v) => set({ titleFree: true, titleX: v })} value={editor.def.titleX} />
                <SliderField label="Posisi judul Y" max={100} min={0} onChange={(v) => set({ titleFree: true, titleYAbs: v })} value={editor.def.titleYAbs} />
                <SliderField label="Geser judul (mode standar)" max={12} min={-12} onChange={(v) => set({ titleY: v })} value={editor.def.titleY} />
                <SliderField label="Ukuran judul" max={180} min={50} onChange={(v) => set({ titleSize: v })} value={editor.def.titleSize} />
                <SliderField label="Ketebalan judul" max={900} min={400} onChange={(v) => set({ titleWeight: v })} unit="" value={editor.def.titleWeight} />
                <SliderField label="Rotasi judul" max={45} min={-45} onChange={(v) => set({ titleRotation: v })} unit="°" value={editor.def.titleRotation} />
                <SliderField label="Ukuran teks pendukung" max={200} min={50} onChange={(v) => set({ supportSize: v })} value={editor.def.supportSize} />
              </div>
              <div className="video-mode-editor-selects">
                <label>
                  <span>Perataan judul</span>
                  <select onChange={(e) => set({ titleAlign: e.target.value as CustomMotionModeDef['titleAlign'] })} value={editor.def.titleAlign}>
                    <option value="left">Kiri</option>
                    <option value="center">Tengah</option>
                    <option value="right">Kanan</option>
                  </select>
                </label>
              </div>
              <label className="video-mode-editor-name">
                <span>Teks pendukung (opsional)</span>
                <input maxLength={60} onChange={(e) => set({ supportText: e.target.value })} placeholder="mis. Garansi 12 bulan" type="text" value={editor.def.supportText} />
              </label>
              <div className="video-mode-editor-colors">
                <OptColorField fallback={editor.def.ink} label="Warna judul" onChange={(v) => set({ titleColor: v })} value={editor.def.titleColor} />
                <OptColorField fallback={editor.def.ink} label="Warna teks pendukung" onChange={(v) => set({ supportColor: v })} value={editor.def.supportColor} />
              </div>
            </fieldset>
            <fieldset className="video-mode-editor-group">
              <legend>CTA, panah, confetti, progress</legend>
              <div className="video-mode-editor-colors">
                <OptColorField fallback={editor.def.accent} label="Warna tombol CTA" onChange={(v) => set({ ctaColor: v })} value={editor.def.ctaColor} />
                <ColorField label="Warna teks CTA" onChange={(v) => set({ ctaTextColor: v })} value={editor.def.ctaTextColor} />
                <OptColorField fallback={editor.def.accent} label="Warna panah" onChange={(v) => set({ arrowColor: v })} value={editor.def.arrowColor} />
                <OptColorField fallback={editor.def.accent} label="Warna progress" onChange={(v) => set({ progressColor: v })} value={editor.def.progressColor} />
              </div>
              <div className="video-mode-editor-sliders">
                <SliderField label="Ukuran CTA" max={200} min={50} onChange={(v) => set({ ctaSize: v })} value={editor.def.ctaSize} />
                <SliderField label="Posisi CTA Y" max={95} min={30} onChange={(v) => set({ ctaY: v })} value={editor.def.ctaY} />
                <SliderField label="Jumlah confetti" max={80} min={0} onChange={(v) => set({ confettiAmount: v })} unit="" value={editor.def.confettiAmount} />
                <SliderField label="Ukuran confetti" max={300} min={40} onChange={(v) => set({ confettiSize: v })} value={editor.def.confettiSize} />
                <SliderField label="Kecepatan masuk produk" max={300} min={40} onChange={(v) => set({ enterSpeed: v })} value={editor.def.enterSpeed} />
                <SliderField label="Kecepatan animasi teks" max={300} min={40} onChange={(v) => set({ textSpeed: v })} value={editor.def.textSpeed} />
              </div>
              <div className="video-mode-editor-toggles">
                <label><input checked={editor.def.ctaPulse} onChange={(e) => set({ ctaPulse: e.target.checked })} type="checkbox" /> CTA berdenyut</label>
                <label><input checked={editor.def.showArrow} onChange={(e) => set({ showArrow: e.target.checked })} type="checkbox" /> Panah keranjang</label>
                <label><input checked={editor.def.showProgress} onChange={(e) => set({ showProgress: e.target.checked })} type="checkbox" /> Bar progress</label>
              </div>
            </fieldset>
            <div className="video-mode-editor-actions">
              <button
                className="video-mode-create-button"
                disabled={!draftValid}
                onClick={saveEditor}
                type="button"
              >
                {editor.editingId ? 'Simpan Mode' : 'Simpan & pakai mode ini'}
              </button>
              <button
                className="video-mode-cancel-button"
                disabled={!draftValid}
                onClick={duplicateEditor}
                type="button"
              >
                Duplikat
              </button>
              {editor.editingId && (
                <button
                  className="video-mode-cancel-button video-mode-delete-button"
                  onClick={() => {
                    const mode = customModes.find((item) => item.id === editor.editingId)
                    if (mode) deleteMode(mode)
                  }}
                  type="button"
                >
                  Hapus
                </button>
              )}
              <button className="video-mode-cancel-button" onClick={() => setEditor(null)} type="button">
                Batal
              </button>
              {!draftValid && <span className="video-mode-editor-hint">Isi nama mode dulu ya.</span>}
            </div>
          </div>
        </div>
      )}

      <div className="video-mode-gallery-body">
        <div className="video-mode-grid" role="radiogroup" aria-label="Pilih mode video">
          {MOTION_MODES.map((mode) => {
            const active = mode.id === value
            return (
              <button
                aria-checked={active}
                className={`video-mode-card${active ? ' video-mode-card-selected' : ''}`}
                key={mode.id}
                onClick={() => onChange(mode.id, null)}
                role="radio"
                type="button"
              >
                <ModeStage modeId={mode.id} />
                <span className="video-mode-card-label">{mode.label}</span>
                {active && <span className="video-mode-card-check"><Check size={13} /></span>}
              </button>
            )
          })}
          {customModes.map((mode) => {
            const active = mode.id === value
            return (
              <div
                className={`video-mode-card video-mode-card-custom${active ? ' video-mode-card-selected' : ''}`}
                key={mode.id}
              >
                <button
                  aria-checked={active}
                  className="video-mode-card-main"
                  onClick={() => onChange(mode.id, mode.def)}
                  role="radio"
                  type="button"
                >
                  <ModeStage def={mode.def} modeId={mode.id} styleOverride={defToStyle(mode.def)} />
                  <span className="video-mode-card-label">{mode.def.label}</span>
                </button>
                <span className="video-mode-custom-badge">Custom</span>
                {active && <span className="video-mode-card-check"><Check size={13} /></span>}
                {manage && (
                  <span className="video-mode-card-actions">
                    <button
                      aria-label={`Edit mode ${mode.def.label}`}
                      onClick={() => setEditor({ editingId: mode.id, def: { ...mode.def, bg: [...mode.def.bg] } })}
                      title="Edit"
                      type="button"
                    >
                      <Pencil size={12} />
                    </button>
                    <button
                      aria-label={`Duplikat mode ${mode.def.label}`}
                      onClick={() => duplicateMode(mode)}
                      title="Duplikat"
                      type="button"
                    >
                      <Copy size={12} />
                    </button>
                    <button
                      aria-label={`Hapus mode ${mode.def.label}`}
                      onClick={() => deleteMode(mode)}
                      title="Hapus"
                      type="button"
                    >
                      <Trash2 size={12} />
                    </button>
                  </span>
                )}
              </div>
            )
          })}
          {selectedSnapshot && (
            <div className="video-mode-card video-mode-card-custom video-mode-card-selected">
              <div className="video-mode-card-main">
                <ModeStage def={selectedSnapshot} modeId={value} styleOverride={defToStyle(selectedSnapshot)} />
                <span className="video-mode-card-label">{selectedSnapshot.label}</span>
              </div>
              <span className="video-mode-custom-badge">Custom</span>
              <span className="video-mode-card-check"><Check size={13} /></span>
            </div>
          )}
        </div>
        <figure className="video-mode-preview">
          <ModeStage def={selectedCustom?.def ?? selectedSnapshot ?? undefined} large modeId={value} styleOverride={selectedStyle} />
          <figcaption>
            <strong>{selectedLabel}</strong>
            {selectedStyle ? (
              <span>
                Pola {PATTERN_LABELS[selectedStyle.pattern] ?? selectedStyle.pattern}, masuk{' '}
                {ENTER_LABELS[selectedStyle.enter] ?? selectedStyle.enter}, teks{' '}
                {TEXT_FX_LABELS[selectedStyle.textFx] ?? selectedStyle.textFx}, transisi{' '}
                {TRANSITION_LABELS[selectedStyle.transition] ?? selectedStyle.transition}
                {selectedStyle.confetti ? ', ada confetti' : ''}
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
