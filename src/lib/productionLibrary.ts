import { invoke, isTauri } from '@tauri-apps/api/core'
import type { AffiliateRenderResult } from './cinematicRenderer'

export interface ProductionLibrary {
  outputRoot: string
  defaultRoot: string
  usingCustomFolder: boolean
  legacyCount: number
  legacyBytes: number
  notice: string
  items: AffiliateRenderResult[]
}

export interface ProductionCleanupResult {
  removedItems: number
  freedBytes: number
  item: AffiliateRenderResult
}

export function getProductionLibrary() {
  return invoke<ProductionLibrary>('get_production_library')
}

export function setProductionOutputFolder(folder: string, moveExisting: boolean) {
  return invoke<ProductionLibrary>('set_production_output_folder', {
    folder,
    moveExisting,
  })
}

export function updateProductionItem(
  outputDirectory: string,
  description: string,
  hashtags: string[],
  posted: boolean,
) {
  return invoke<AffiliateRenderResult>('update_production_item', {
    outputDirectory,
    description,
    hashtags,
    posted,
  })
}

export function cleanupProductionRender(outputDirectory: string) {
  return invoke<ProductionCleanupResult>('cleanup_production_render', {
    outputDirectory,
  })
}

export function deleteProductionVideo(
  outputDirectory: string,
  confirmFileName: string,
) {
  return invoke<void>('delete_production_video', {
    outputDirectory,
    confirmFileName,
  })
}

export function openProductionFolder(outputDirectory?: string) {
  return invoke<void>('open_production_folder', {
    outputDirectory: outputDirectory ?? null,
  })
}

export function inDesktopApp() {
  return isTauri()
}

/** "21 Des 2026 · 18.02 WIB" dari timestamp milidetik lokal. */
export function formatCreatedAt(createdAtMs: number): string {
  if (!createdAtMs) return 'Waktu tidak tercatat'
  const date = new Date(createdAtMs)
  const day = date.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
  const time = date
    .toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
    .replace(':', '.')
  const zone =
    new Intl.DateTimeFormat('id-ID', { timeZoneName: 'short' })
      .formatToParts(date)
      .find((part) => part.type === 'timeZoneName')?.value ?? ''
  return `${day} · ${time}${zone ? ` ${zone}` : ''}`
}

export function formatBytes(bytes: number): string {
  if (!bytes) return '—'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`
}

export interface ProductionGroup {
  projectId: number
  productName: string
  items: AffiliateRenderResult[]
}

/** Kelompokkan per proyek, urutan mengikuti video terbaru. */
export function groupProductionItems(
  items: AffiliateRenderResult[],
): ProductionGroup[] {
  const groups: ProductionGroup[] = []
  for (const item of items) {
    const key = item.projectId ?? 0
    let group = groups.find((candidate) => candidate.projectId === key)
    if (!group) {
      group = {
        projectId: key,
        productName: item.productName || `Proyek ${key || ''}`.trim(),
        items: [],
      }
      groups.push(group)
    }
    group.items.push(item)
  }
  return groups
}

export function descriptionCopyText(item: AffiliateRenderResult): string {
  return (item.description ?? '').trim()
}

export function hashtagCopyText(item: AffiliateRenderResult): string {
  return (item.hashtags ?? []).join(' ')
}

export function fullCopyText(item: AffiliateRenderResult): string {
  return [descriptionCopyText(item), hashtagCopyText(item)]
    .filter(Boolean)
    .join('\n\n')
}

export function parseHashtags(text: string): string[] {
  return text
    .split(/[\s,]+/)
    .map((tag) => tag.trim())
    .filter(Boolean)
    .map((tag) => (tag.startsWith('#') ? tag : `#${tag}`))
}
