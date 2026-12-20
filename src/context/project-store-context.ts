import { createContext } from 'react'
import type { DeletedProject } from '../lib/projectStore'
import type { NewProject, Project } from '../types/project'

export interface ProjectContextValue {
  projects: Project[]
  loading: boolean
  error: string | null
  refresh: () => Promise<void>
  create: (project: NewProject) => Promise<Project>
  remove: (id: number) => Promise<DeletedProject>
}

export const ProjectContext = createContext<ProjectContextValue | null>(null)
