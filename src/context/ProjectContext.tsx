import { isTauri } from '@tauri-apps/api/core'
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  createProject as saveProject,
  deleteProject as removeProject,
  listProjects,
} from '../lib/projectStore'
import type { NewProject, Project } from '../types/project'
import { ProjectContext } from './project-store-context'

const browserStorageMessage =
  'Project storage is available when Lemo Studio is running as a desktop app.'

export function ProjectProvider({ children }: { children: ReactNode }) {
  const isDesktop = isTauri()
  const [projects, setProjects] = useState<Project[]>([])
  const [loading, setLoading] = useState(isDesktop)
  const [error, setError] = useState<string | null>(isDesktop ? null : browserStorageMessage)

  useEffect(() => {
    if (!isDesktop) return

    let disposed = false
    async function loadProjects() {
      try {
        const savedProjects = await listProjects()
        if (!disposed) setProjects(savedProjects)
      } catch (cause) {
        if (!disposed) setError(cause instanceof Error ? cause.message : String(cause))
      } finally {
        if (!disposed) setLoading(false)
      }
    }

    void loadProjects()
    return () => {
      disposed = true
    }
  }, [isDesktop])

  const refresh = useCallback(async () => {
    if (!isTauri()) {
      setProjects([])
      setError(browserStorageMessage)
      setLoading(false)
      return
    }

    setLoading(true)
    setError(null)
    try {
      setProjects(await listProjects())
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setLoading(false)
    }
  }, [])

  const create = useCallback(async (project: NewProject) => {
    const saved = await saveProject(project)
    setProjects((current) => [saved, ...current])
    return saved
  }, [])

  const remove = useCallback(async (id: number) => {
    const deleted = await removeProject(id)
    setProjects((current) => current.filter((project) => project.id !== id))
    return deleted
  }, [])

  const value = useMemo(
    () => ({ projects, loading, error, refresh, create, remove }),
    [projects, loading, error, refresh, create, remove],
  )

  return <ProjectContext.Provider value={value}>{children}</ProjectContext.Provider>
}
