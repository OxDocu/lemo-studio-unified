import { useState } from 'react'
import { Trash2 } from 'lucide-react'
import { useProjects } from '../context/useProjects'
import type { Project } from '../types/project'

/**
 * Tombol hapus proyek dengan konfirmasi bahasa Indonesia yang menyebut
 * nama proyek. Menghapus proyek beserta data terkait dan folder
 * asetnya di backend; tidak bisa dibatalkan.
 */
export function DeleteProjectButton({ project }: { project: Project }) {
  const { remove } = useProjects()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function handleDelete(event: React.MouseEvent) {
    event.preventDefault()
    event.stopPropagation()
    const confirmed = window.confirm(
      `Hapus proyek "${project.name}"?\n\n` +
        'Brief, storyboard, foto produk, audio, dan hasil render proyek ini ' +
        'ikut terhapus dari komputer ini. Tindakan ini tidak bisa dibatalkan.',
    )
    if (!confirmed) return
    setBusy(true)
    setError('')
    try {
      const deleted = await remove(project.id)
      if (deleted.assetCleanupWarning) {
        window.alert(deleted.assetCleanupWarning)
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
      setBusy(false)
    }
  }

  return (
    <span className="delete-project-wrap">
      <button
        type="button"
        className="delete-project-button"
        onClick={handleDelete}
        disabled={busy}
        aria-label={`Hapus proyek ${project.name}`}
        title={`Hapus proyek "${project.name}"`}
      >
        <Trash2 size={15} />
        <span>{busy ? 'Menghapus…' : 'Hapus'}</span>
      </button>
      {error && (
        <span className="delete-project-error" role="alert">
          {error}
        </span>
      )}
    </span>
  )
}
