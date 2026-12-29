export type DownloadLinkKind =
  | 'folder-publik'
  | 'platform'
  | 'file-langsung'
  | 'halaman-web'
  | 'tidak-valid'

export interface DownloadLinkDetection {
  kind: DownloadLinkKind
  label: string
  engineLabel: string
  canScan: boolean
}

const PLATFORM_HOSTS = [
  'youtube.com',
  'youtu.be',
  'tiktok.com',
  'instagram.com',
  'facebook.com',
  'fb.watch',
  'x.com',
  'twitter.com',
  'twitch.tv',
  'vimeo.com',
  'dailymotion.com',
  'bilibili.com',
  'reddit.com',
  'soundcloud.com',
]

const DIRECT_EXTENSIONS = new Set([
  'mp4', 'mkv', 'webm', 'mov', 'avi', 'mp3', 'm4a', 'wav', 'ogg', 'flac',
  'pdf', 'zip', 'rar', '7z', 'tar', 'gz', 'jpg', 'jpeg', 'png', 'gif',
  'webp', 'srt', 'vtt', 'ass',
])

export function isNextcloudShareUrl(url: URL): boolean {
  const segments = url.pathname.split('/').filter(Boolean)
  for (let index = 0; index < segments.length; index += 1) {
    const tokenIndex =
      segments[index] === 'index.php' && segments[index + 1] === 's'
        ? index + 2
        : segments[index] === 's' && segments[index - 1] !== 'index.php'
          ? index + 1
          : -1
    const token = tokenIndex >= 0 ? segments[tokenIndex] : undefined
    if (
      token &&
      token.length >= 6 &&
      token.length <= 64 &&
      /^[A-Za-z0-9_-]+$/.test(token)
    ) {
      const rest = segments.slice(tokenIndex + 1)
      if (rest.length === 0 || (rest.length === 1 && rest[0] === 'download')) {
        return true
      }
    }
  }
  return false
}

/** Router link otomatis, sama urutannya dengan backend Rust. */
export function detectDownloadLink(raw: string): DownloadLinkDetection | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  let url: URL
  try {
    url = new URL(trimmed)
  } catch {
    return {
      kind: 'tidak-valid',
      label: 'Link belum valid',
      engineLabel: 'Periksa lagi alamatnya, harus diawali http:// atau https://',
      canScan: false,
    }
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return {
      kind: 'tidak-valid',
      label: 'Link belum valid',
      engineLabel: 'Hanya link http:// dan https:// yang bisa diunduh',
      canScan: false,
    }
  }
  if (isNextcloudShareUrl(url)) {
    return {
      kind: 'folder-publik',
      label: 'Folder publik Nextcloud/Zodia',
      engineLabel:
        'Pindai dulu buat lihat daftar file, atau Unduh semua sebagai zip lalu ekstrak otomatis',
      canScan: true,
    }
  }
  const host = url.hostname.toLowerCase().replace(/^www\./, '')
  if (PLATFORM_HOSTS.some((platform) => host === platform || host.endsWith(`.${platform}`))) {
    return {
      kind: 'platform',
      label: 'Video platform',
      engineLabel: 'Diunduh pakai yt-dlp, bisa ambil audio dulu buat dianalisa',
      canScan: false,
    }
  }
  const lastSegment = url.pathname.split('/').filter(Boolean).pop() ?? ''
  const extension = lastSegment.includes('.')
    ? lastSegment.split('.').pop()?.toLowerCase() ?? ''
    : ''
  if (DIRECT_EXTENSIONS.has(extension)) {
    return {
      kind: 'file-langsung',
      label: 'File langsung',
      engineLabel: 'Diunduh langsung apa adanya, video bisa diambil audionya dulu',
      canScan: false,
    }
  }
  return {
    kind: 'halaman-web',
    label: 'Halaman web umum',
    engineLabel:
      'Pindai link buat daftar file di dalamnya, atau Unduh biasa lewat yt-dlp kalau ini halaman video',
    canScan: true,
  }
}
