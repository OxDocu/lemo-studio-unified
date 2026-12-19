import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import {
  AudioLines,
  BookOpen,
  Captions,
  Check,
  Clapperboard,
  Image,
  Package,
  ShieldCheck,
  Sparkles,
  TriangleAlert,
  UserRound,
  Workflow,
  Zap,
  type LucideIcon,
} from 'lucide-react'
import { PageHeading } from '../components/PageHeading'
import {
  listSkills,
  readSkill,
  type SkillContent,
  type SkillEntry,
} from '../lib/skills'
import {
  categoryForSkill,
  FALLBACK_CATEGORY,
  SKILL_CATEGORIES,
} from '../lib/skillCategories'

const CATEGORY_ICONS: Record<string, LucideIcon> = {
  'hook-naskah': Zap,
  'caption-teks': Captions,
  'audio-suara': AudioLines,
  'motion-animasi': Clapperboard,
  karakter: UserRound,
  'produk-broll': Package,
  thumbnail: Image,
  'workflow-flow': Workflow,
  lainnya: Sparkles,
}

const CHOSEN_PRESET_KEY = 'lemo.selectedSkillPreset'

function cleanDescription(description: string): string {
  return description.replace(/^["'>\s-]+/, '').trim()
}

export function SkillsPage() {
  const [skills, setSkills] = useState<SkillEntry[]>([])
  const [query, setQuery] = useState('')
  const [categoryFilter, setCategoryFilter] = useState<string>('semua')
  const [selected, setSelected] = useState<SkillEntry | null>(null)
  const [content, setContent] = useState<SkillContent | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [chosenPresetId, setChosenPresetId] = useState<string | null>(() => {
    try {
      return window.localStorage.getItem(CHOSEN_PRESET_KEY)
    } catch {
      return null
    }
  })

  useEffect(() => {
    listSkills()
      .then((index) => {
        setSkills(index.skills)
        const global = index.skills.find((skill) => skill.global)
        if (global) void openSkill(global)
      })
      .catch((loadError) =>
        setError(
          loadError instanceof Error ? loadError.message : String(loadError),
        ),
      )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const globalSkill = skills.find((skill) => skill.global) ?? null
  const presetSkills = useMemo(
    () => skills.filter((skill) => !skill.global),
    [skills],
  )
  const chosenPreset =
    presetSkills.find((skill) => skill.id === chosenPresetId) ?? null

  const categoriesPresent = useMemo(() => {
    const present = SKILL_CATEGORIES.filter((category) =>
      presetSkills.some((skill) => category.skillIds.includes(skill.id)),
    )
    const hasFallback = presetSkills.some(
      (skill) => categoryForSkill(skill.id).id === FALLBACK_CATEGORY.id,
    )
    return hasFallback ? [...present, FALLBACK_CATEGORY] : present
  }, [presetSkills])

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return presetSkills.filter((skill) => {
      if (
        categoryFilter !== 'semua' &&
        categoryForSkill(skill.id).id !== categoryFilter
      ) {
        return false
      }
      if (!needle) return true
      return `${skill.id} ${skill.title} ${skill.description} ${categoryForSkill(skill.id).label}`
        .toLowerCase()
        .includes(needle)
    })
  }, [presetSkills, query, categoryFilter])

  async function openSkill(skill: SkillEntry, file?: string) {
    setSelected(skill)
    setBusy(true)
    setError('')
    try {
      setContent(await readSkill(skill.id, file ?? null))
    } catch (readError) {
      setContent(null)
      setError(
        readError instanceof Error ? readError.message : String(readError),
      )
    } finally {
      setBusy(false)
    }
  }

  function choosePreset(skill: SkillEntry) {
    setChosenPresetId(skill.id)
    try {
      window.localStorage.setItem(CHOSEN_PRESET_KEY, skill.id)
    } catch {
      // Pilihan tetap berlaku selama sesi ini.
    }
  }

  function renderCard(skill: SkillEntry) {
    const category = skill.global
      ? null
      : categoryForSkill(skill.id)
    const Icon = skill.global
      ? ShieldCheck
      : (CATEGORY_ICONS[category?.id ?? 'lainnya'] ?? Sparkles)
    const accent = skill.global ? '#e9ad7e' : (category?.accent ?? '#a39d94')
    const isSelected = selected?.id === skill.id
    const isChosen = chosenPresetId === skill.id
    const description = cleanDescription(skill.description)
    return (
      <button
        key={skill.id}
        type="button"
        className={
          isSelected
            ? 'skill-preset-card skill-preset-card-selected'
            : 'skill-preset-card'
        }
        style={{ '--skill-accent': accent } as CSSProperties}
        aria-pressed={isSelected}
        onClick={() => void openSkill(skill)}
      >
        <span className="skill-preset-stage">
          <span className="skill-preset-icon">
            <Icon size={22} />
          </span>
          {isSelected && (
            <span className="caption-card-check">
              <Check size={13} />
            </span>
          )}
          {isChosen && (
            <span className="skill-preset-chosen-badge">Preset aktif</span>
          )}
          <span className="skill-preset-snippet">
            {description || skill.title}
          </span>
        </span>
        <span className="skill-preset-meta">
          <strong>
            {skill.global ? '★ ' : ''}
            {skill.title}
          </strong>
          <small>
            {skill.global
              ? 'Berlaku untuk semua skill'
              : `${category?.label} · ${skill.files.length} file`}
          </small>
        </span>
      </button>
    )
  }

  return (
    <div className="skills-page">
      <PageHeading
        eyebrow="PRESET SKILL EDITING"
        title="Skills"
        description="Pilih preset skill seperti memilih model caption: klik kartunya, baca isinya, lalu pakai sebagai preset workflow berikutnya."
      />
      {error && (
        <p className="storage-notice" role="alert">
          <TriangleAlert size={16} /> {error}
        </p>
      )}
      {chosenPreset && (
        <p className="skill-preset-summary" role="status">
          <Check size={15} /> Preset terpilih:{' '}
          <strong>{chosenPreset.title}</strong> (
          {categoryForSkill(chosenPreset.id).label}). Pilihan ini tersimpan
          untuk workflow berikutnya; skill-nya belum dijalankan otomatis.
        </p>
      )}
      <div className="skills-preset-layout">
        <section className="skills-gallery-panel">
          {globalSkill && (
            <div className="skills-global-row">{renderCard(globalSkill)}</div>
          )}
          <label className="form-field">
            <span>Cari preset skill</span>
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="hook, flow, karakter, caption..."
            />
          </label>
          <div className="captions-category-filter" role="group" aria-label="Filter kategori skill">
            <button
              type="button"
              className={
                categoryFilter === 'semua'
                  ? 'captions-chip captions-chip-active'
                  : 'captions-chip'
              }
              onClick={() => setCategoryFilter('semua')}
            >
              Semua ({presetSkills.length})
            </button>
            {categoriesPresent.map((category) => {
              const count = presetSkills.filter(
                (skill) => categoryForSkill(skill.id).id === category.id,
              ).length
              return (
                <button
                  key={category.id}
                  type="button"
                  className={
                    categoryFilter === category.id
                      ? 'captions-chip captions-chip-active'
                      : 'captions-chip'
                  }
                  onClick={() => setCategoryFilter(category.id)}
                >
                  {category.label} ({count})
                </button>
              )
            })}
          </div>
          <div className="skills-gallery">
            {visible.map((skill) => renderCard(skill))}
          </div>
          {visible.length === 0 && (
            <p className="captions-gallery-empty">
              Tidak ada preset skill yang cocok.
            </p>
          )}
        </section>
        <section className="skills-reader">
          {selected && (
            <>
              <h2>
                <BookOpen size={18} /> {selected.title}
              </h2>
              {!selected.global && (
                <div className="skill-preset-actions">
                  <button
                    type="button"
                    className="button"
                    disabled={chosenPresetId === selected.id}
                    onClick={() => choosePreset(selected)}
                  >
                    {chosenPresetId === selected.id
                      ? 'Preset ini sedang aktif'
                      : 'Pakai preset ini'}
                  </button>
                  <small>
                    Menandai preset untuk workflow berikutnya; belum
                    menjalankan skill secara otomatis.
                  </small>
                </div>
              )}
              {selected.files.length > 1 && (
                <label className="form-field">
                  <span>File</span>
                  <select
                    value={content?.file ?? selected.mainFile ?? ''}
                    onChange={(event) =>
                      void openSkill(selected, event.target.value)
                    }
                  >
                    {selected.files.map((file) => (
                      <option key={file} value={file}>
                        {file}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </>
          )}
          {busy && <p>Memuat...</p>}
          {content && <pre className="skills-content">{content.content}</pre>}
          {!content && !busy && <p>Pilih kartu preset untuk membaca isinya.</p>}
        </section>
      </div>
    </div>
  )
}
