import { useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  Clapperboard,
  ImagePlus,
  Music,
  Plus,
  Trash2,
  TriangleAlert,
  WandSparkles,
  X,
} from 'lucide-react'
import { PageHeading } from '../components/PageHeading'
import { pickFile, pickSavePath } from '../lib/filePicker'
import {
  PHOTO_ANIMATION_OPTIONS,
  SCENE_TRANSITION_OPTIONS,
  TEXT_ANIMATION_OPTIONS,
  TEXT_POSITION_OPTIONS,
  renderProductAnimation,
  type PhotoAnimation,
  type ProductAnimationResult,
  type ProductScene,
} from '../lib/productAnimation'
import '../components/textAnimation.css'
import './productAnimation.css'

interface SceneItem extends ProductScene {
  id: number
}

const PHOTO_FILTER = [
  { name: 'Foto produk', extensions: ['jpg', 'jpeg', 'png', 'webp', 'bmp'] },
]
const AUDIO_FILTER = [
  {
    name: 'Audio musik / VO',
    extensions: ['mp3', 'wav', 'm4a', 'aac', 'ogg', 'flac', 'opus'],
  },
]

let fallbackId = 100

function sceneTemplate(patch: Partial<ProductScene>): SceneItem {
  return {
    id: fallbackId++,
    photoPath: '',
    durationSeconds: 3,
    photoAnimation: 'zoom-in',
    transitionKind: 'fade',
    transitionDurationSeconds: 0.5,
    text: '',
    textAnimation: 'pop',
    textPosition: 'bawah',
    textX: null,
    textY: null,
    textAlign: 'tengah',
    textScale: 100,
    textRotation: 0,
    ...patch,
  }
}

/** Preset cepat afiliasi: Hook -> Keunggulan -> CTA. */
function affiliatePreset(): SceneItem[] {
  return [
    sceneTemplate({
      photoAnimation: 'zoom-in',
      transitionKind: 'fade',
      text: 'Sepatu kotor? Tenang!',
      textAnimation: 'pop',
      textPosition: 'atas',
    }),
    sceneTemplate({
      photoAnimation: 'geser-kiri',
      transitionKind: 'slide',
      text: 'Bersih tanpa air, isi 80 lembar',
      textAnimation: 'underline-grow',
      textPosition: 'bawah',
    }),
    sceneTemplate({
      photoAnimation: 'zoom-out',
      transitionKind: 'fade',
      text: 'Cek keranjang kuning!',
      textAnimation: 'pulse',
      textPosition: 'tengah',
    }),
  ]
}

/**
 * Y bawaan per posisi preset. "bawah" = 58% (bukan 78% lama): zona aman
 * afiliasi — 35% terbawah kosong untuk kartu produk Shopee/TikTok,
 * teks 2 baris selesai di atas garis 65%. Cerminan text_y_percent Rust.
 */
function defaultTextY(position: ProductScene['textPosition']): number {
  return position === 'atas' ? 18 : position === 'tengah' ? 50 : 58
}

function fileName(path: string): string {
  return path.split(/[\\/]/).pop() || path
}

export function ProductAnimationPage() {
  const [scenes, setScenes] = useState<SceneItem[]>(affiliatePreset)
  const [audioPath, setAudioPath] = useState('')
  const [outputPath, setOutputPath] = useState('')
  const [result, setResult] = useState<ProductAnimationResult | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const nextId = useRef(1000)

  const totalSeconds =
    scenes.reduce((sum, scene) => sum + (scene.durationSeconds || 0), 0) -
    scenes
      .slice(0, -1)
      .reduce(
        (sum, scene) =>
          sum +
          (scene.transitionKind === 'none'
            ? 0
            : scene.transitionDurationSeconds || 0),
        0,
      )

  function updateScene(index: number, patch: Partial<ProductScene>) {
    setScenes((current) =>
      current.map((scene, i) => (i === index ? { ...scene, ...patch } : scene)),
    )
    setResult(null)
  }

  function addScene() {
    setScenes((current) => [
      ...current,
      { ...sceneTemplate({}), id: nextId.current++ },
    ])
    setResult(null)
  }

  function removeScene(index: number) {
    setScenes((current) => current.filter((_, i) => i !== index))
    setResult(null)
  }

  function moveScene(index: number, direction: -1 | 1) {
    const target = index + direction
    if (target < 0 || target >= scenes.length) return
    setScenes((current) => {
      const next = [...current]
      ;[next[index], next[target]] = [next[target], next[index]]
      return next
    })
    setResult(null)
  }

  async function handlePickPhoto(index: number) {
    const picked = await pickFile(PHOTO_FILTER, {
      title: `Pilih foto produk scene ${index + 1}`,
    })
    if (picked) updateScene(index, { photoPath: picked })
  }

  async function handlePickAudio() {
    const picked = await pickFile(AUDIO_FILTER, {
      title: 'Pilih file musik atau voice-over',
    })
    if (picked) setAudioPath(picked)
  }

  async function handlePickOutput() {
    const picked = await pickSavePath(
      [{ name: 'Video MP4', extensions: ['mp4'] }],
      { title: 'Simpan video hasil sebagai', defaultPath: 'animasi-produk.mp4' },
    )
    if (picked) setOutputPath(picked)
  }

  async function handleRender() {
    setBusy(true)
    setError('')
    setResult(null)
    try {
      const rendered = await renderProductAnimation({
        scenes: scenes.map(({ id: _id, ...scene }) => scene),
        audioPath: audioPath.trim() ? audioPath.trim() : null,
        outputPath: outputPath.trim(),
      })
      setResult(rendered)
    } catch (renderError) {
      setError(
        renderError instanceof Error ? renderError.message : String(renderError),
      )
    } finally {
      setBusy(false)
    }
  }

  const missingPhoto = scenes.some((scene) => !scene.photoPath.trim())
  const canRender =
    scenes.length > 0 && !missingPhoto && outputPath.trim().length > 0 && !busy

  return (
    <div className="product-animation-page">
      <PageHeading
        eyebrow="Animasi 2D dari foto produk"
        title="Animasi Produk"
        description="Susun foto produk jadi video vertikal 1080×1920: foto beranimasi, transisi antar foto, dan teks animasi yang langsung terbakar ke video. Cocok untuk video afiliasi tanpa rekaman."
      />

      {error && (
        <p className="storage-notice" role="alert">
          <TriangleAlert size={15} /> {error}
        </p>
      )}

      <section className="pa-panel">
        <div className="pa-preset-row">
          <button
            type="button"
            className="button button-secondary"
            onClick={() => {
              setScenes(affiliatePreset())
              setResult(null)
            }}
          >
            <WandSparkles size={15} /> Preset Afiliasi: Hook → Keunggulan → CTA
          </button>
          <span className="pa-total">
            {scenes.length} scene · total ±
            {totalSeconds.toFixed(1).replace('.', ',')} detik
          </span>
        </div>

        <ol className="pa-scenes">
          {scenes.map((scene, index) => (
            <li key={scene.id} className="pa-scene-card">
              <div className="pa-scene-head">
                <span className="pa-scene-number">{index + 1}</span>
                <strong>Scene {index + 1}</strong>
                <span className="pa-scene-actions">
                  <button
                    type="button"
                    className="button button-secondary"
                    onClick={() => moveScene(index, -1)}
                    disabled={index === 0}
                    aria-label={`Naikkan scene ${index + 1}`}
                  >
                    <ArrowUp size={14} />
                  </button>
                  <button
                    type="button"
                    className="button button-secondary"
                    onClick={() => moveScene(index, 1)}
                    disabled={index === scenes.length - 1}
                    aria-label={`Turunkan scene ${index + 1}`}
                  >
                    <ArrowDown size={14} />
                  </button>
                  <button
                    type="button"
                    className="button button-secondary"
                    onClick={() => removeScene(index)}
                    disabled={scenes.length <= 1}
                    aria-label={`Hapus scene ${index + 1}`}
                  >
                    <Trash2 size={14} />
                  </button>
                </span>
              </div>

              <div className="form-field">
                <span>Foto produk</span>
                <div className="path-field">
                  <input
                    type="text"
                    value={scene.photoPath}
                    onChange={(event) =>
                      updateScene(index, { photoPath: event.target.value })
                    }
                    placeholder="C:\foto\produk.jpg"
                  />
                  <button
                    type="button"
                    className="button button-secondary"
                    onClick={() => handlePickPhoto(index)}
                  >
                    <ImagePlus size={15} /> Pilih foto…
                  </button>
                </div>
                {scene.photoPath.trim() && (
                  <small className="pa-file-name">{fileName(scene.photoPath)}</small>
                )}
              </div>

              <div className="pa-grid">
                <label className="form-field">
                  <span>Durasi scene (detik)</span>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    step={0.5}
                    value={scene.durationSeconds}
                    onChange={(event) =>
                      updateScene(index, {
                        durationSeconds: Number(event.target.value),
                      })
                    }
                  />
                </label>
                <label className="form-field">
                  <span>Posisi teks</span>
                  <select
                    value={scene.textPosition}
                    onChange={(event) =>
                      updateScene(index, {
                        textPosition: event.target.value as ProductScene['textPosition'],
                        textX: null,
                        textY: null,
                      })
                    }
                  >
                    {TEXT_POSITION_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="form-field">
                <span>Animasi foto</span>
                <div className="pa-chip-grid" role="group" aria-label="Animasi foto">
                  {PHOTO_ANIMATION_OPTIONS.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      className={`pa-chip${scene.photoAnimation === option.value ? ' pa-chip-selected' : ''}`}
                      aria-pressed={scene.photoAnimation === option.value}
                      title={option.description}
                      onClick={() =>
                        updateScene(index, {
                          photoAnimation: option.value as PhotoAnimation,
                        })
                      }
                    >
                      <span className="pa-chip-stage" aria-hidden="true">
                        <span className={`pa-chip-photo pa-photo-${option.value}`} />
                      </span>
                      <span>{option.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="form-field">
                <span>Teks scene (kosongkan bila tanpa teks)</span>
                <input
                  type="text"
                  value={scene.text}
                  maxLength={500}
                  onChange={(event) =>
                    updateScene(index, { text: event.target.value })
                  }
                  placeholder="Mis. Bersih tanpa air, isi 80 lembar"
                />
              </div>

              <div className="form-field">
                <span>Animasi teks ({TEXT_ANIMATION_OPTIONS.length} pilihan)</span>
                <div
                  className="pa-text-preview"
                  onPointerDown={(event) => {
                    const rect = event.currentTarget.getBoundingClientRect()
                    const move = (ev: PointerEvent) => {
                      updateScene(index, {
                        textX: Math.min(100, Math.max(0, Math.round(((ev.clientX - rect.left) / rect.width) * 100))),
                        textY: Math.min(100, Math.max(0, Math.round(((ev.clientY - rect.top) / rect.height) * 100))),
                      })
                    }
                    move(event.nativeEvent)
                    const up = () => {
                      window.removeEventListener('pointermove', move)
                      window.removeEventListener('pointerup', up)
                    }
                    window.addEventListener('pointermove', move)
                    window.addEventListener('pointerup', up)
                  }}
                  title="Klik / seret untuk menaruh teks di mana saja"
                >
                  {/* Panduan zona aman (samar, tidak menghalangi drag):
                      bawah 35% kartu produk, rel kanan 14%, tab atas 8%. */}
                  <div className="affiliate-safe-zone affiliate-safe-zone-bottom" aria-hidden="true"><span>Kartu produk 35% — kosongkan</span></div>
                  <div className="affiliate-safe-zone affiliate-safe-zone-right" aria-hidden="true"><span>Rel kanan 14%</span></div>
                  <div className="affiliate-safe-zone affiliate-safe-zone-top" aria-hidden="true"><span>Tab atas 8%</span></div>
                  <span
                    className={`ta-preview-text ta-preview-card ta-anim-${scene.textAnimation}`}
                    style={{
                      left: `${scene.textX ?? 50}%`,
                      right: 'auto',
                      // 70% berpusat 50% = tepi kanan 85%, di kiri rel tombol 14%.
                      maxWidth: '70%',
                      width: 'max-content',
                      top: `${scene.textY ?? defaultTextY(scene.textPosition)}%`,
                      translate: '-50% -50%',
                      textAlign: scene.textAlign === 'kiri' ? 'left' : scene.textAlign === 'kanan' ? 'right' : 'center',
                      transform: `rotate(${scene.textRotation}deg) scale(${scene.textScale / 100})`,
                    }}
                  >
                    {scene.text.trim() || 'Teks contoh'}
                  </span>
                </div>
                <div className="pa-text-pos-controls">
                  <label>
                    <span>Posisi X: {scene.textX ?? 50}%</span>
                    <input max={100} min={0} onChange={(e) => updateScene(index, { textX: Number(e.target.value) })} type="range" value={scene.textX ?? 50} />
                    <input aria-label="Posisi X angka" max={100} min={0} onChange={(e) => updateScene(index, { textX: Math.min(100, Math.max(0, Number(e.target.value) || 0)) })} type="number" value={scene.textX ?? 50} />
                  </label>
                  <label>
                    <span>Posisi Y: {scene.textY ?? defaultTextY(scene.textPosition)}%</span>
                    <input max={100} min={0} onChange={(e) => updateScene(index, { textY: Number(e.target.value) })} type="range" value={scene.textY ?? defaultTextY(scene.textPosition)} />
                    <input aria-label="Posisi Y angka" max={100} min={0} onChange={(e) => updateScene(index, { textY: Math.min(100, Math.max(0, Number(e.target.value) || 0)) })} type="number" value={scene.textY ?? defaultTextY(scene.textPosition)} />
                  </label>
                  <label>
                    <span>Perataan</span>
                    <select onChange={(e) => updateScene(index, { textAlign: e.target.value as ProductScene['textAlign'] })} value={scene.textAlign}>
                      <option value="kiri">Kiri</option>
                      <option value="tengah">Tengah</option>
                      <option value="kanan">Kanan</option>
                    </select>
                  </label>
                  <label>
                    <span>Skala teks: {scene.textScale}%</span>
                    <input max={250} min={50} onChange={(e) => updateScene(index, { textScale: Number(e.target.value) })} type="range" value={scene.textScale} />
                  </label>
                  <label>
                    <span>Rotasi: {scene.textRotation}°</span>
                    <input max={45} min={-45} onChange={(e) => updateScene(index, { textRotation: Number(e.target.value) })} type="range" value={scene.textRotation} />
                  </label>
                </div>
                <div className="pa-chip-grid pa-chip-grid-text" role="group" aria-label="Animasi teks">
                  {TEXT_ANIMATION_OPTIONS.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      className={`pa-chip pa-chip-text${scene.textAnimation === option.value ? ' pa-chip-selected' : ''}`}
                      aria-pressed={scene.textAnimation === option.value}
                      onClick={() =>
                        updateScene(index, { textAnimation: option.value })
                      }
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>

              {index < scenes.length - 1 && (
                <div className="pa-grid pa-transition">
                  <label className="form-field">
                    <span>Transisi ke scene berikutnya</span>
                    <select
                      value={scene.transitionKind}
                      onChange={(event) =>
                        updateScene(index, {
                          transitionKind: event.target
                            .value as ProductScene['transitionKind'],
                        })
                      }
                    >
                      {SCENE_TRANSITION_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="form-field">
                    <span>Durasi transisi (detik)</span>
                    <input
                      type="number"
                      min={0.1}
                      max={2}
                      step={0.1}
                      value={scene.transitionDurationSeconds}
                      disabled={scene.transitionKind === 'none'}
                      onChange={(event) =>
                        updateScene(index, {
                          transitionDurationSeconds: Number(event.target.value),
                        })
                      }
                    />
                  </label>
                </div>
              )}
            </li>
          ))}
        </ol>

        <button type="button" className="button button-secondary" onClick={addScene}>
          <Plus size={15} /> Tambah foto / scene
        </button>

        <div className="form-field">
          <span>Musik / voice-over (opsional)</span>
          <div className="path-field">
            <input
              type="text"
              value={audioPath}
              onChange={(event) => setAudioPath(event.target.value)}
              placeholder="Kosong = tanpa musik (trek senyap)"
            />
            <button
              type="button"
              className="button button-secondary"
              onClick={handlePickAudio}
            >
              <Music size={15} /> Pilih audio…
            </button>
            {audioPath.trim() && (
              <button
                type="button"
                className="button button-secondary"
                onClick={() => setAudioPath('')}
                aria-label="Hapus pilihan audio"
              >
                <X size={15} />
              </button>
            )}
          </div>
          <small className="pa-file-name">
            Audio dipotong mengikuti total durasi video dan memudar keluar di akhir.
          </small>
        </div>

        <div className="form-field">
          <span>Simpan video hasil sebagai</span>
          <div className="path-field">
            <input
              type="text"
              value={outputPath}
              onChange={(event) => setOutputPath(event.target.value)}
              placeholder="C:\video\animasi-produk.mp4"
            />
            <button
              type="button"
              className="button button-secondary"
              onClick={handlePickOutput}
            >
              Simpan sebagai…
            </button>
          </div>
        </div>

        <div className="pa-actions">
          <button
            type="button"
            className="button button-primary"
            onClick={handleRender}
            disabled={!canRender}
          >
            <Clapperboard size={15} />
            {busy ? 'Merender…' : 'Render video'}
          </button>
          {missingPhoto && (
            <span className="pa-hint">Pilih foto untuk semua scene dulu ya.</span>
          )}
          {!missingPhoto && !outputPath.trim() && (
            <span className="pa-hint">Pilih tempat simpan hasilnya dulu ya.</span>
          )}
        </div>

        {result && (
          <p className="pa-result" role="status">
            Berhasil: {result.sceneCount} scene jadi video {result.width}×
            {result.height} berdurasi{' '}
            {result.durationSeconds.toFixed(1).replace('.', ',')} detik di{' '}
            {result.outputPath}
          </p>
        )}

        <p className="pa-note">
          Catatan: render memakai FFmpeg di komputermu. Foto dipotong memenuhi
          frame vertikal (sisi foto landscape terpotong). Pratinjau animasi di
          atas pendekatan CSS; hasil render memakai animasi ASS + gerakan foto
          FFmpeg yang sebenarnya, teksnya langsung terbakar ke video.
        </p>
      </section>
    </div>
  )
}
