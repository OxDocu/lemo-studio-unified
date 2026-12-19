import { invoke } from '@tauri-apps/api/core'

export interface SkillEntry {
  id: string
  title: string
  description: string
  mainFile: string | null
  files: string[]
  global?: boolean
}

export interface SkillsIndex {
  generatedFrom: string
  skillCount: number
  skills: SkillEntry[]
}

export interface SkillContent {
  id: string
  title: string
  file: string
  content: string
}

export function listSkills(): Promise<SkillsIndex> {
  return invoke<SkillsIndex>('list_skills')
}

export function readSkill(
  id: string,
  file?: string | null,
): Promise<SkillContent> {
  return invoke<SkillContent>('read_skill', { id, file: file ?? null })
}
