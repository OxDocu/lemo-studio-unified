import { isTauri } from '@tauri-apps/api/core'
import { open, save } from '@tauri-apps/plugin-dialog'

export interface FileFilter {
  name: string
  extensions: string[]
}

/**
 * Thin wrappers around the native Tauri file dialogs.
 *
 * Outside Tauri (plain browser / dev screenshots) they resolve to `null`
 * instead of throwing, so pages keep working with manual path input.
 * The same applies when the user cancels the dialog.
 */
export async function pickFile(
  filters: FileFilter[],
  options: { title?: string; defaultPath?: string } = {},
): Promise<string | null> {
  if (!isTauri()) return null
  try {
    const selected = await open({
      multiple: false,
      directory: false,
      filters,
      title: options.title,
      defaultPath: options.defaultPath || undefined,
    })
    return typeof selected === 'string' ? selected : null
  } catch {
    return null
  }
}

/** Pilih beberapa file sekaligus; kosong bila batal / di luar Tauri. */
export async function pickFiles(
  filters: FileFilter[],
  options: { title?: string; defaultPath?: string } = {},
): Promise<string[]> {
  if (!isTauri()) return []
  try {
    const selected = await open({
      multiple: true,
      directory: false,
      filters,
      title: options.title,
      defaultPath: options.defaultPath || undefined,
    })
    if (Array.isArray(selected)) return selected.filter((v) => typeof v === 'string')
    return typeof selected === 'string' ? [selected] : []
  } catch {
    return []
  }
}

export async function pickFolder(
  options: { title?: string; defaultPath?: string } = {},
): Promise<string | null> {
  if (!isTauri()) return null
  try {
    const selected = await open({
      multiple: false,
      directory: true,
      title: options.title,
      defaultPath: options.defaultPath || undefined,
    })
    return typeof selected === 'string' ? selected : null
  } catch {
    return null
  }
}

export async function pickSavePath(
  filters: FileFilter[],
  options: { title?: string; defaultPath?: string } = {},
): Promise<string | null> {
  if (!isTauri()) return null
  try {
    const selected = await save({
      filters,
      title: options.title,
      defaultPath: options.defaultPath || undefined,
    })
    return typeof selected === 'string' ? selected : null
  } catch {
    return null
  }
}
