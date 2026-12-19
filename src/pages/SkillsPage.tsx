import { useEffect, useMemo, useState } from 'react'
import { BookOpen, TriangleAlert } from 'lucide-react'
import { PageHeading } from '../components/PageHeading'
import {
  listSkills,
  readSkill,
  type SkillContent,
  type SkillEntry,
} from '../lib/skills'

export function SkillsPage() {
  const [skills, setSkills] = useState<SkillEntry[]>([])
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<SkillEntry | null>(null)
  const [content, setContent] = useState<SkillContent | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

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

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return skills
    return skills.filter((skill) =>
      `${skill.id} ${skill.title} ${skill.description}`
        .toLowerCase()
        .includes(needle),
    )
  }, [skills, query])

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

  return (
    <div className="skills-page">
      <PageHeading
        eyebrow="AFFILIATE-VIDEO-SKILLS, NOW INSIDE LEMO"
        title="Skills"
        description="Aturan dan resep produksi video affiliate dari affiliate-video-skills, sekarang di dalam Lemo."
      />
      {error && (
        <p className="storage-notice" role="alert">
          <TriangleAlert size={16} /> {error}
        </p>
      )}
      <div className="skills-layout">
        <section className="skills-list-panel">
          <label className="form-field">
            <span>Cari skill</span>
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="hook, flow, karakter, caption..."
            />
          </label>
          <ul className="skills-list">
            {visible.map((skill) => (
              <li key={skill.id}>
                <button
                  type="button"
                  className={
                    selected?.id === skill.id
                      ? 'skills-item skills-item-active'
                      : 'skills-item'
                  }
                  onClick={() => void openSkill(skill)}
                >
                  <strong>
                    {skill.global ? '★ ' : ''}
                    {skill.title}
                  </strong>
                  <span>{skill.id}</span>
                  {skill.description && <small>{skill.description}</small>}
                </button>
              </li>
            ))}
          </ul>
          {visible.length === 0 && <p>Tidak ada skill yang cocok.</p>}
        </section>
        <section className="skills-reader">
          {selected && (
            <>
              <h2>
                <BookOpen size={18} /> {selected.title}
              </h2>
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
          {!content && !busy && <p>Pilih skill di sebelah kiri untuk membaca.</p>}
        </section>
      </div>
    </div>
  )
}
