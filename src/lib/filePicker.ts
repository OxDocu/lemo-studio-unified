import { invoke, isTauri } from '@tauri-apps/api/core'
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

/**
 * Simpan teks ke file pilihan pengguna. Di Tauri: dialog Simpan native
 * lalu backend yang menulis file-nya (download Blob browser tidak
 * jalan di WebView, kliknya tidak ada respon). Di browser biasa tetap
 * download Blob. Mengembalikan path tujuan, atau null bila dibatalkan.
 * Error dialog/tulis diteruskan ke pemanggil buat ditampilkan.
 */
export async function saveTextFile(
  content: string,
  defaultName: string,
  filters: FileFilter[],
): Promise<string | null> {
  if (!isTauri()) {
    const url = URL.createObjectURL(new Blob([content], { type: 'text/plain;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = defaultName
    link.click()
    URL.revokeObjectURL(url)
    return defaultName
  }
  const selected = await save({ filters, title: 'Simpan file ekspor', defaultPath: defaultName })
  if (typeof selected !== 'string' || !selected) return null
  return invoke<string>('campaign_write_text_file', { path: selected, content })
}
