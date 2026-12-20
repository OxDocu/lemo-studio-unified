import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowRight,
  BookOpen,
  CalendarClock,
  Check,
  Circle,
  ClipboardList,
  Download,
  FolderOpen,
  Palette,
  Plus,
  RefreshCcw,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { PageHeading } from '../components/PageHeading'
import {
  createChecklistItem,
  createPlan,
  loadPreProductionState,
  PRE_PRODUCTION_SKILL_REFERENCES,
  resetPlan,
  savePreProductionState,
  type PreProductionPlan,
  type PreProductionState,
  type PreProductionTextField,
} from '../lib/preProduction'
import { loadCustomVideoModes } from '../lib/customVideoModes'
import { MOTION_MODES } from '../lib/motionModes'
import { listSkills } from '../lib/skills'
import './preProduction.css'

const CHOSEN_PRESET_KEY = 'lemo.selectedSkillPreset'

const BRIEF_FIELDS: PreProductionTextField[] = [
  'title',
  'productTopic',
  'audience',
  'hook',
  'script',
  'shotlist',
  'assets',
  'postingAt',
]

function planLabel(plan: PreProductionPlan, index: number): string {
  return plan.title.trim() || `Rencana ${index + 1} (belum ada judul)`
}

function formatUpdatedAt(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleString('id-ID', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function PreProductionPage() {
  const [state, setState] = useState<PreProductionState>(() =>
    loadPreProductionState(),
  )
  const [newItemLabel, setNewItemLabel] = useState('')
  const [saveFailed, setSaveFailed] = useState(false)
  const [showBriefEditor, setShowBriefEditor] = useState(false)
  const [customModeCount] = useState(() => {
    try { return loadCustomVideoModes().length } catch { return 0 }
  })
  const [skillPresetLabel, setSkillPresetLabel] = useState<string | null>(null)
  useEffect(() => {
    let presetId: string | null = null
    try { presetId = window.localStorage.getItem(CHOSEN_PRESET_KEY) } catch { presetId = null }
    if (!presetId) { setSkillPresetLabel(null); return }
    listSkills()
      .then((index) => {
        const found = index.skills.find((s) => s.id === presetId)
        setSkillPresetLabel(found ? found.title : presetId)
      })
      .catch(() => setSkillPresetLabel(presetId))
  }, [])

  // Simpan otomatis setiap ada perubahan: semua mutasi lewat sini.
  function applyState(next: PreProductionState) {
    setSaveFailed(!savePreProductionState(next))
    setState(next)
  }

  const activePlan =
    state.plans.find((plan) => plan.id === state.activePlanId) ?? state.plans[0]

  const doneCount = activePlan.checklist.filter((item) => item.done).length
  const totalCount = activePlan.checklist.length
  const progressPercent =
    totalCount === 0 ? 0 : Math.round((doneCount / totalCount) * 100)
  const briefFilled = useMemo(
    () =>
      BRIEF_FIELDS.filter((field) => activePlan[field].trim() !== '').length,
    [activePlan],
  )

  function updateActivePlan(patch: Partial<PreProductionPlan>) {
    applyState({
      ...state,
      plans: state.plans.map((plan) =>
        plan.id === state.activePlanId
          ? { ...plan, ...patch, updatedAt: new Date().toISOString() }
          : plan,
      ),
    })
  }

  function setField(field: PreProductionTextField, value: string) {
    updateActivePlan({ [field]: value })
  }

  function handleNewPlan() {
    const plan = createPlan()
    applyState({
      ...state,
      activePlanId: plan.id,
      plans: [...state.plans, plan],
    })
  }

  function handleDeletePlan() {
    if (
      !window.confirm(
        `Hapus "${planLabel(activePlan, state.plans.indexOf(activePlan))}"? Isi rencana ini hilang dan tidak bisa dikembalikan.`,
      )
    ) {
      return
    }
    const plans = state.plans.filter((plan) => plan.id !== state.activePlanId)
    if (plans.length === 0) {
      const plan = createPlan()
      applyState({ ...state, activePlanId: plan.id, plans: [plan] })
    } else {
      applyState({ ...state, activePlanId: plans[0].id, plans })
    }
  }

  function handleResetPlan() {
    if (
      !window.confirm(
        'Reset isi rencana ini? Semua isian brief dikosongkan dan checklist kembali ke bawaan.',
      )
    ) {
      return
    }
    updateActivePlan(resetPlan(activePlan))
  }

  function toggleItem(itemId: string) {
    updateActivePlan({
      checklist: activePlan.checklist.map((item) =>
        item.id === itemId ? { ...item, done: !item.done } : item,
      ),
    })
  }

  function deleteItem(itemId: string) {
    updateActivePlan({
      checklist: activePlan.checklist.filter((item) => item.id !== itemId),
    })
  }

  function handleAddItem() {
    const label = newItemLabel.trim()
    if (!label) return
    updateActivePlan({
      checklist: [...activePlan.checklist, createChecklistItem(label)],
    })
    setNewItemLabel('')
  }

  const assetLines = activePlan.assets.split('\n').map((l) => l.trim()).filter(Boolean)
  const postingLabel = [activePlan.platform.trim(), activePlan.postingAt ? formatUpdatedAt(activePlan.postingAt) : '']
    .filter(Boolean).join(' · ')

  return (
    <div className="preprod-page">
      <PageHeading
        eyebrow="PRA-PRODUKSI"
        title="Siapkan dulu, baru produksi."
        description="Semua persiapan dalam satu tempat sebelum masuk Bikin Video Afiliasi."
      />

      <ol className="preprod-flow" aria-label="Alur pra-produksi">
        <li><strong>1</strong> Pilih gaya</li>
        <li aria-hidden="true">›</li>
        <li><strong>2</strong> Siapkan bahan</li>
        <li aria-hidden="true">›</li>
        <li><strong>3</strong> Brief &amp; checklist</li>
        <li aria-hidden="true">›</li>
        <li><strong>4</strong> Bikin Video Afiliasi</li>
      </ol>

      <div className="preprod-hub-grid">
        <Link className="preprod-hub-card" to="/pra-produksi/mode-video">
          <h2><Palette size={17} /> Mode Video Saya</h2>
          <p>{MOTION_MODES.length} mode bawaan + mode custom-mu. Bikin gaya khas channel sekali, pakai berkali-kali.</p>
          <span className="preprod-hub-badge">{customModeCount > 0 ? `${customModeCount} mode custom tersimpan` : 'Belum ada mode custom'}</span>
        </Link>
        <Link className="preprod-hub-card" to="/unduh-file">
          <h2><Download size={17} /> Unduh File</h2>
          <p>Ambil bahan dari YouTube, TikTok, Instagram, dan platform lain pakai yt-dlp.</p>
          <span className="preprod-hub-badge">Siapkan bahan</span>
        </Link>
        <Link className="preprod-hub-card" to="/konverter">
          <h2><RefreshCcw size={17} /> Konverter</h2>
          <p>Ubah format gambar, audio, dan video — termasuk AAC — sebelum masuk proyek.</p>
          <span className="preprod-hub-badge">Siap pakai</span>
        </Link>

        <section className="preprod-hub-card preprod-hub-wide" aria-label="Brief dan checklist proyek">
          <h2><ClipboardList size={17} /> Brief &amp; Checklist Proyek</h2>
          <p>{planLabel(activePlan, state.plans.indexOf(activePlan))} · brief terisi {briefFilled} dari {BRIEF_FIELDS.length} bagian · checklist {doneCount} dari {totalCount} selesai.</p>
          <ul className="preprod-hub-checks">
            {activePlan.checklist.slice(0, 4).map((item) => (
              <li key={item.id}>{item.done ? <Check size={14} /> : <Circle size={14} />} {item.label}</li>
            ))}
          </ul>
          <button type="button" className="button button-secondary" onClick={() => setShowBriefEditor((v) => !v)} aria-expanded={showBriefEditor}>
            {showBriefEditor ? 'Tutup brief & checklist' : 'Buka brief & checklist'}
          </button>
        </section>

        <section className="preprod-hub-card" aria-label="Skill preset aktif">
          <h2><Sparkles size={17} /> Skill Preset Aktif</h2>
          <p>Aturan produksi yang dipakai sebagai preset pilihanmu.</p>
          <span className="preprod-hub-badge">{skillPresetLabel ?? 'Belum ada preset dipilih'}</span>
          <p className="preprod-hub-note">Pilih preset di menu Skills (Mode lanjutan).</p>
        </section>

        <section className="preprod-hub-card preprod-hub-wide" aria-label="Aset terakhir">
          <h2><FolderOpen size={17} /> Aset Terakhir</h2>
          <p>{assetLines.length > 0 ? assetLines.slice(0, 3).join(' · ') : 'Belum ada aset dicatat di brief aktif. Catat foto produk, VO, dan musik di brief.'}</p>
          <span className="preprod-hub-badge">{assetLines.length > 0 ? `${assetLines.length} aset tercatat` : 'Belum ada aset'}</span>
        </section>

        <section className="preprod-hub-card" aria-label="Target posting">
          <h2><CalendarClock size={17} /> Target Posting</h2>
          <p>{postingLabel || 'TikTok & Shopee Video — safe zone bawah 35% jadi aturan bawaan.'}</p>
          <span className="preprod-hub-badge">Keranjang kiri bawah</span>
        </section>
      </div>

      <Link className="preprod-cta" to="/production/affiliate">
        <span>Persiapan beres?</span>
        <strong>Mulai Bikin Video Afiliasi <ArrowRight size={18} /></strong>
      </Link>

      {showBriefEditor && (
        <div className="preprod-brief-editor">
      <div className="preprod-plan-bar">
        <label className="form-field preprod-plan-picker">
          <span>Rencana yang lagi dibuka</span>
          <select
            value={activePlan.id}
            onChange={(event) =>
              applyState({ ...state, activePlanId: event.target.value })
            }
          >
            {state.plans.map((plan, index) => (
              <option key={plan.id} value={plan.id}>
                {planLabel(plan, index)}
              </option>
            ))}
          </select>
        </label>
        <div className="preprod-plan-actions">
          <button
            type="button"
            className="button button-primary"
            onClick={handleNewPlan}
          >
            <Plus size={15} /> Rencana baru
          </button>
          <button
            type="button"
            className="button button-secondary"
            onClick={handleResetPlan}
          >
            <RotateCcw size={15} /> Reset isi
          </button>
          <button
            type="button"
            className="button button-secondary"
            onClick={handleDeletePlan}
          >
            <Trash2 size={15} /> Hapus rencana
          </button>
        </div>
      </div>

      <p className="storage-notice" role={saveFailed ? 'alert' : undefined}>
        <Save size={15} />
        {saveFailed
          ? 'Gagal menyimpan otomatis — penyimpanan perangkat ini mungkin penuh atau tidak tersedia. Isianmu belum tentu tersimpan.'
          : `Tersimpan otomatis di perangkat ini saja (tidak ke akun/server). Terakhir diubah ${formatUpdatedAt(activePlan.updatedAt)}.`}
      </p>

      <div className="preprod-layout">
        <section className="preprod-panel" aria-label="Brief video">
          <h2>
            <ClipboardList size={16} /> Brief video
          </h2>
          <p className="preprod-panel-hint">
            Brief terisi {briefFilled} dari {BRIEF_FIELDS.length} bagian. Tidak
            harus langsung sempurna — isi yang sudah kepikiran dulu.
          </p>

          <label className="form-field">
            <span>Judul / ide video</span>
            <input
              value={activePlan.title}
              onChange={(event) => setField('title', event.target.value)}
              placeholder="Mis. Sepatu kotor jadi bersih tanpa air"
            />
          </label>
          <label className="form-field">
            <span>Produk / topik</span>
            <input
              value={activePlan.productTopic}
              onChange={(event) =>
                setField('productTopic', event.target.value)
              }
              placeholder="Nama produk atau topik, boleh sekalian link-nya"
            />
          </label>
          <label className="form-field">
            <span>Target penonton</span>
            <input
              value={activePlan.audience}
              onChange={(event) => setField('audience', event.target.value)}
              placeholder="Mis. anak kos yang sepatunya sering kotor"
            />
          </label>
          <label className="form-field">
            <span>Hook (3 detik pertama)</span>
            <textarea
              value={activePlan.hook}
              onChange={(event) => setField('hook', event.target.value)}
              placeholder="Kalimat/visual pembuka yang bikin orang berhenti scroll"
              rows={2}
            />
          </label>
          <label className="form-field">
            <span>Script / naskah</span>
            <textarea
              value={activePlan.script}
              onChange={(event) => setField('script', event.target.value)}
              placeholder="Tulis naskah lengkapnya di sini, per baris per adegan juga boleh"
              rows={7}
            />
          </label>
          <label className="form-field">
            <span>Shotlist (urutan adegan/klip)</span>
            <textarea
              value={activePlan.shotlist}
              onChange={(event) => setField('shotlist', event.target.value)}
              placeholder={
                '1. Close-up sepatu kotor\n2. Usap pakai tisu\n3. Hasil bersih, CTA keranjang'
              }
              rows={5}
            />
          </label>
          <label className="form-field">
            <span>Aset yang dibutuhkan</span>
            <textarea
              value={activePlan.assets}
              onChange={(event) => setField('assets', event.target.value)}
              placeholder="Foto produk asli, klip B-roll, musik, logo, font…"
              rows={3}
            />
          </label>
          <div className="preprod-schedule">
            <label className="form-field">
              <span>Platform posting</span>
              <input
                value={activePlan.platform}
                onChange={(event) => setField('platform', event.target.value)}
                placeholder="TikTok / Reels / Shorts / Shopee Video"
                list="preprod-platforms"
              />
              <datalist id="preprod-platforms">
                <option value="TikTok" />
                <option value="Instagram Reels" />
                <option value="YouTube Shorts" />
                <option value="Shopee Video" />
              </datalist>
            </label>
            <label className="form-field">
              <span>Jadwal posting</span>
              <input
                type="datetime-local"
                value={activePlan.postingAt}
                onChange={(event) =>
                  setField('postingAt', event.target.value)
                }
              />
            </label>
          </div>
        </section>

        <section className="preprod-panel preprod-checklist-panel" aria-label="Checklist persiapan">
          <h2>Checklist persiapan</h2>
          <p className="preprod-progress-label">
            {doneCount} dari {totalCount} selesai
            {totalCount > 0 && doneCount === totalCount
              ? ' — semua beres, siap produksi!'
              : ''}
          </p>
          <div
            className="preprod-progress"
            role="progressbar"
            aria-valuenow={doneCount}
            aria-valuemin={0}
            aria-valuemax={totalCount}
            aria-label={`${doneCount} dari ${totalCount} checklist selesai`}
          >
            <div
              className="preprod-progress-fill"
              style={{ width: `${progressPercent}%` }}
            />
          </div>

          {totalCount === 0 ? (
            <p className="preprod-panel-hint">
              Checklist kosong. Tambahkan item pertamamu di bawah.
            </p>
          ) : (
            <ul className="preprod-checklist">
              {activePlan.checklist.map((item) => (
                <li key={item.id} className={item.done ? 'is-done' : undefined}>
                  <label>
                    <input
                      type="checkbox"
                      checked={item.done}
                      onChange={() => toggleItem(item.id)}
                    />
                    <span>{item.label}</span>
                  </label>
                  <button
                    type="button"
                    className="preprod-item-delete"
                    onClick={() => deleteItem(item.id)}
                    aria-label={`Hapus item: ${item.label}`}
                    title="Hapus item ini"
                  >
                    <Trash2 size={14} />
                  </button>
                </li>
              ))}
            </ul>
          )}

          <div className="preprod-add-item">
            <input
              value={newItemLabel}
              onChange={(event) => setNewItemLabel(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  handleAddItem()
                }
              }}
              placeholder="Tambah item sendiri…"
              aria-label="Item checklist baru"
            />
            <button
              type="button"
              className="button button-secondary"
              onClick={handleAddItem}
              disabled={!newItemLabel.trim()}
            >
              <Plus size={15} /> Tambah
            </button>
          </div>
        </section>
      </div>

      <section className="preprod-skills" aria-label="Referensi skill pra-produksi">
        <h2>
          <BookOpen size={16} /> Referensi skill pra-produksi
        </h2>
        <p className="preprod-panel-hint">
          Skill-skill ini sudah ada di aplikasi. Judul dan deskripsi di bawah
          persis dari katalog skill. Untuk membaca isi lengkapnya, aktifkan{' '}
          <strong>Mode lanjutan</strong> di sidebar, lalu buka menu{' '}
          <strong>Skills</strong>.
        </p>
        <div className="preprod-skill-grid">
          {PRE_PRODUCTION_SKILL_REFERENCES.map((skill) => (
            <article key={skill.id} className="preprod-skill-card">
              <h3>{skill.title}</h3>
              <p title={skill.description}>{skill.description}</p>
              <span className="preprod-skill-id">{skill.id}</span>
            </article>
          ))}
        </div>
      </section>
        </div>
      )}
    </div>
  )
}
