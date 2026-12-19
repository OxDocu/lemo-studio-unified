import { invoke } from '@tauri-apps/api/core'

/** Jenis transisi antar klip; dipetakan ke xfade FFmpeg di Rust. */
export type TransitionKind =
  | 'none'
  | 'fade'
  | 'slide'
  | 'zoom'
  | 'whip'
  | 'glitch'
  | 'blur'

export interface TransitionOption {
  value: TransitionKind
  label: string
  description: string
}

export const TRANSITION_OPTIONS: TransitionOption[] = [
  {
    value: 'none',
    label: 'Potong langsung',
    description: 'Tanpa efek, klip langsung berganti',
  },
  {
    value: 'fade',
    label: 'Fade (memudar)',
    description: 'Klip lama memudar, klip baru muncul',
  },
  {
    value: 'slide',
    label: 'Geser (slide)',
    description: 'Klip baru menggeser masuk dari kanan',
  },
  {
    value: 'zoom',
    label: 'Zoom masuk',
    description: 'Klip baru muncul sambil membesar',
  },
  {
    value: 'whip',
    label: 'Whip / pan cepat',
    description: 'Geseran cepat halus ala whip pan',
  },
  {
    value: 'glitch',
    label: 'Glitch (pixel)',
    description: 'Kesan digital rusak, gambar jadi pixel',
  },
  {
    value: 'blur',
    label: 'Blur',
    description: 'Klip lama memburam lalu berganti',
  },
]

export interface JoinTransition {
  kind: TransitionKind
  /** Durasi overlap dalam detik; diabaikan untuk "none". */
  durationSeconds: number
}

export interface JoinClipsRequest {
  clipPaths: string[]
  /** Satu transisi per sambungan (jumlah klip - 1). */
  transitions: JoinTransition[]
  outputPath: string
}

export interface JoinClipsResult {
  ok: boolean
  outputPath: string
  clipCount: number
  durationSeconds: number
  width: number
  height: number
}

export function joinClips(
  request: JoinClipsRequest,
): Promise<JoinClipsResult> {
  return invoke<JoinClipsResult>('join_clips', { request })
}
