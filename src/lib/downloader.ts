import { invoke, isTauri } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'

export type DownloadQuality = 'best' | '1080' | '720' | '480'
export type DownloadMode = 'video' | 'audio'

export interface DownloadFileRequest {
  url: string
  outputDir: string
  quality: DownloadQuality
  mode: DownloadMode
  playlist: boolean
}

export interface DownloadedFile {
  path: string
  fileName: string
  sizeBytes: number
}

export interface DownloadFileResult {
  ok: boolean
  /** "yt-dlp" | "langsung" | "folder-publik" | "pilihan" | "audio-dulu". */
  engine: string
  files: DownloadedFile[]
  outputDir: string
  message: string
}

export interface DownloadProgress {
  phase: string
  percent: number | null
  downloadedBytes: number | null
  totalBytes: number | null
  speedBps: number | null
  etaSeconds: number | null
  fileName: string | null
  message: string
}

export interface DownloaderProbe {
  ytdlpAvailable: boolean
  ytdlpVersion: string | null
  ytdlpPath: string | null
  /** "standalone" | "pip" | "winget" */
  installKind: string | null
  ffmpegAvailable: boolean
  message: string
}

export interface YtDlpUpdateCheck {
  installedVersion: string | null
  latestVersion: string
  updateAvailable: boolean
  releaseUrl: string
  installKind: string | null
  message: string
}

export interface YtDlpUpdateResult {
  ok: boolean
  previousVersion: string | null
  newVersion: string | null
  installKind: string
  commandLabel: string
  message: string
  outputTail: string
}

export interface YtDlpUpdateProgress {
  message: string
}

export interface ScannedDownloadItem {
  id: string
  name: string
  relativePath: string | null
  url: string | null
  sizeBytes: number | null
  contentType: string | null
  kind: string
}

export interface ScanDownloadLinkResult {
  kind: string
  title: string | null
  items: ScannedDownloadItem[]
  message: string
}

export function scanDownloadLink(url: string): Promise<ScanDownloadLinkResult> {
  return invoke<ScanDownloadLinkResult>('scan_download_link', { request: { url } })
}

export function downloadSelectedFiles(request: {
  url: string
  outputDir: string
  items: ScannedDownloadItem[]
}): Promise<DownloadFileResult> {
  return invoke<DownloadFileResult>('download_selected_files', { request })
}

export function extractRemoteAudio(request: {
  url: string
  relativePath?: string | null
  fileUrl?: string | null
  outputDir: string
  fileName?: string | null
}): Promise<DownloadFileResult> {
  return invoke<DownloadFileResult>('extract_remote_audio', { request })
}

export function downloaderProbe(): Promise<DownloaderProbe> {
  return invoke<DownloaderProbe>('downloader_probe')
}

export function downloadFile(
  request: DownloadFileRequest,
): Promise<DownloadFileResult> {
  return invoke<DownloadFileResult>('download_file', { request })
}

export function checkYtdlpUpdate(): Promise<YtDlpUpdateCheck> {
  return invoke<YtDlpUpdateCheck>('check_ytdlp_update')
}

export function updateYtdlp(): Promise<YtDlpUpdateResult> {
  return invoke<YtDlpUpdateResult>('update_ytdlp')
}

/** Dengarkan progress unduhan. Di luar Tauri (browser) tidak melakukan apa-apa. */
export async function onDownloadProgress(
  handler: (progress: DownloadProgress) => void,
): Promise<() => void> {
  if (!isTauri()) return () => {}
  return listen<DownloadProgress>('download-file-progress', (event) => {
    handler(event.payload)
  })
}

/** Dengarkan baris output saat update yt-dlp. */
export async function onYtdlpUpdateProgress(
  handler: (progress: YtDlpUpdateProgress) => void,
): Promise<() => void> {
  if (!isTauri()) return () => {}
  return listen<YtDlpUpdateProgress>('ytdlp-update-progress', (event) => {
    handler(event.payload)
  })
}

export function formatBytes(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  if (unit === 0) return `${bytes} B`
  return `${value.toFixed(1).replace('.', ',')} ${units[unit]}`
}

export function formatEta(seconds: number): string {
  if (seconds < 60) return `${Math.round(seconds)} dtk`
  const minutes = Math.floor(seconds / 60)
  const rest = Math.round(seconds % 60)
  return rest > 0 ? `${minutes} mnt ${rest} dtk` : `${minutes} mnt`
}
