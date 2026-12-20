import { invoke } from '@tauri-apps/api/core'
import type { NewProject, Project } from '../types/project'

export function listProjects() {
  return invoke<Project[]>('list_projects')
}

export function createProject(project: NewProject) {
  return invoke<Project>('create_project', {
    name: project.name,
    productionType: project.productionType,
    description: project.description,
  })
}

export interface DeletedProject {
  id: number
  name: string
  removedAssetDirs: number
  assetCleanupWarning: string | null
}

export function deleteProject(id: number) {
  return invoke<DeletedProject>('delete_project', { id })
}
