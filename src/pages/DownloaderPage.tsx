import { useEffect, useState } from 'react'
import { isTauri } from '@tauri-apps/api/core'
import {
  CircleCheck,
  Download,
  FolderOpen,
  Info,
  RefreshCw,
  TriangleAlert,
} from 'lucide-react'
import { PageHeading } from '../components/PageHeading'
import {
  checkYtdlpUpdate,
  downloadFile,
  downloaderProbe,
  formatBytes,
  formatEta,
  onDownloadProgress,
  onYtdlpUpdateProgress,
  updateYtdlp,
  type DownloadFileResult,
  type DownloadMode,
  type DownloadProgress,
  type DownloadQuality,
  type DownloaderProbe,
  type YtDlpUpdateCheck,
} from '../lib/downloader'
import { pickFolder } from '../lib/filePicker'
import './downloader.css'

function errorText(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

export function DownloaderPage() {
  const [url, setUrl] = useState('')
  const [outputDir, setOutputDir] = useState('')
  const [quality, setQuality] = useState<DownloadQuality>('best')
  const [mode, setMode] = useState<DownloadMode>('video')
  const [playlist, setPlaylist] = useState(false)
  const [probe, setProbe] = useState<DownloaderProbe | null>(null)
  const [progress, setProgress] = useState<DownloadProgress | null>(null)
  const [result, setResult] = useState<DownloadFileResult | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const [updateCheck, setUpdateCheck] = useState<YtDlpUpdateCheck | null>(null)
  const [checkingUpdate, setCheckingUpdate] = useState(false)
  const [confirmingUpdate, setConfirmingUpdate] = useState(false)
  const [updating, setUpdating] = useState(false)
  const [updateMessage, setUpdateMessage] = useState('')
  const [updateError, setUpdateError] = useState('')

  const inDesktopApp = isTauri()

  useEffect(() => {
    if (!inDesktopApp) return
    let disposed = false
    downloaderProbe()
      .then((value) => {
        if (!disposed) setProbe(value)
      })
      .catch((cause: unknown) => {
        if (!disposed) setError(errorText(cause))
      })
    return () => {
      disposed = true
    }
  }, [inDesktopApp])

  useEffect(() => {
    let unlisten: (() => void) | undefined
    let disposed = false
    onDownloadProgress((value) => setProgress(value))
      .then((stop) => {
        if (disposed) stop()
        else unlisten = stop
      })
      .catch(() => {})
    return () => {
      disposed = true
      unlisten?.()
    }
  }, [])

  useEffect(() => {
    let unlisten: (() => void) | undefined
    let disposed = false
    onYtdlpUpdateProgress((value) => setUpdateMessage(value.message))
      .then((stop) => {
        if (disposed) stop()
        else unlisten = stop
      })
      .catch(() => {})
    return () => {
      disposed = true
      unlisten?.()
    }
  }, [])

  async function handlePickFolder() {
    const picked = await pickFolder({
      title: 'Pilih folder tujuan unduhan',
      defaultPath: outputDir,
    })
    if (picked) setOutputDir(picked)
  }

  async function handleDownload() {
    const trimmedUrl = url.trim()
    if (!/^https?:\/\//i.test(trimmedUrl)) {
      setError('Link harus diawali http:// atau https://.')
      return
    }
    setBusy(true)
    setError('')
    setResult(null)
    setProgress({
      phase: 'menyiapkan',
      percent: null,
      downloadedBytes: null,
      totalBytes: null,
      speedBps: null,
      etaSeconds: null,
      fileName: null,
      message: 'Menyiapkan unduhan…',
    })
    try {
      setResult(
        await downloadFile({
          url: trimmedUrl,
          outputDir,
          quality,
          mode,
          playlist,
        }),
      )
    } catch (downloadError) {
      setError(errorText(downloadError))
    } finally {
      setBusy(false)
    }
  }

  async function handleCheckUpdate() {
    setCheckingUpdate(true)
    setUpdateError('')
    setConfirmingUpdate(false)
    try {
      setUpdateCheck(await checkYtdlpUpdate())
    } catch (checkError) {
      setUpdateCheck(null)
      setUpdateError(errorText(checkError))
    } finally {
      setCheckingUpdate(false)
    }
  }

  async function handleUpdate() {
    setConfirmingUpdate(false)
    setUpdating(true)
    setUpdateError('')
    setUpdateMessage('Menjalankan update yt-dlp…')
    try {
      const updateResult = await updateYtdlp()
      setUpdateMessage(updateResult.message)
      setUpdateCheck(null)
      setProbe(await downloaderProbe())
    } catch (updateFailure) {
      setUpdateMessage('')
      setUpdateError(errorText(updateFailure))
    } finally {
      setUpdating(false)
    }
  }

  const percent = progress?.percent ?? null
  const progressDetail = progress
    ? [
        progress.downloadedBytes !== null && progress.totalBytes !== null
          ? `${formatBytes(progress.downloadedBytes)} dari ${formatBytes(progress.totalBytes)}`
          : progress.downloadedBytes !== null
            ? formatBytes(progress.downloadedBytes)
            : null,
        progress.speedBps !== null
          ? `${formatBytes(progress.speedBps)}/dtk`
          : null,
        progress.etaSeconds !== null
          ? `sisa ±${formatEta(progress.etaSeconds)}`
          : null,
      ]
        .filter(Boolean)
        .join(' · ')
    : ''

  return (
    <div className="downloader-page">
      <PageHeading
        eyebrow="UNDUH DARI INTERNET"
        title="Unduh Video / Audio"
        description="Tempel link video dari YouTube, TikTok, Instagram, X, Facebook, dan platform lain yang didukung yt-dlp — atau link file langsung (.mp4, .mp3, .pdf, dll). Pilih kualitas atau ambil audionya saja sebagai MP3."
      />

      {!inDesktopApp && (
        <p className="storage-notice" role="alert">
          <TriangleAlert size={15} /> Halaman ini hanya bekerja di aplikasi
          desktop Lemo Studio, bukan di browser.
        </p>
      )}

      {error && (
        <p className="storage-notice" role="alert">
          <TriangleAlert size={15} /> {error}
        </p>
      )}

      <section className="downloader-panel">
        <label className="form-field">
          <span>Link video / file</span>
          <input
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            placeholder="https://www.youtube.com/watch?v=… atau https://…/video.mp4"
            spellCheck={false}
          />
        </label>

        <div className="form-field">
          <span>Folder tujuan</span>
          <div className="path-field">
            <input
              value={outputDir}
              onChange={(event) => setOutputDir(event.target.value)}
              placeholder="C:\videos\unduhan"
              spellCheck={false}
              aria-label="Folder tujuan"
            />
            <button
              type="button"
              className="button button-secondary"
              onClick={handlePickFolder}
              disabled={busy}
            >
              <FolderOpen size={15} /> Pilih folder…
            </button>
          </div>
          <small>
            File yang sudah ada tidak ditimpa. File langsung yang namanya sama
            diberi akhiran (1), (2), dan seterusnya.
          </small>
        </div>

        <div className="downloader-options">
          <label className="form-field">
            <span>Mode</span>
            <select
              value={mode}
              onChange={(event) => setMode(event.target.value as DownloadMode)}
              disabled={busy}
            >
              <option value="video">Video</option>
              <option value="audio">Audio saja (MP3)</option>
            </select>
          </label>
          <label className="form-field">
            <span>Kualitas video</span>
            <select
              value={quality}
              onChange={(event) =>
                setQuality(event.target.value as DownloadQuality)
              }
              disabled={busy || mode === 'audio'}
            >
              <option value="best">Terbaik</option>
              <option value="1080">1080p</option>
              <option value="720">720p</option>
              <option value="480">480p</option>
            </select>
          </label>
        </div>
        <small className="downloader-hint">
          Kualitas hanya berlaku untuk video platform. Link file langsung
          diunduh apa adanya (maksimal 4 GB).
        </small>

        <label className="downloader-checkbox">
          <input
            type="checkbox"
            checked={playlist}
            onChange={(event) => setPlaylist(event.target.checked)}
            disabled={busy}
          />
          <span>
            Unduh seluruh playlist
            <small>
              Mati secara default: hanya video dari link itu saja yang
              diunduh, walaupun link-nya bagian dari playlist.
            </small>
          </span>
        </label>

        <div className="downloader-actions">
          <button
            type="button"
            className="button button-primary"
            onClick={handleDownload}
            disabled={busy || !url.trim() || !outputDir.trim()}
          >
            <Download size={15} /> {busy ? 'Mengunduh…' : 'Unduh'}
          </button>
        </div>

        {progress && (busy || progress.phase === 'selesai') && (
          <div className="downloader-progress" aria-live="polite">
            <div
              className="downloader-progress-track"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={percent !== null ? Math.round(percent) : undefined}
            >
              <div
                className={
                  percent !== null
                    ? 'downloader-progress-fill'
                    : 'downloader-progress-fill downloader-progress-indeterminate'
                }
                style={
                  percent !== null
                    ? { width: `${Math.min(100, Math.max(0, percent))}%` }
                    : undefined
                }
              />
            </div>
            <p>
              {progress.message}
              {progressDetail ? ` — ${progressDetail}` : ''}
            </p>
          </div>
        )}

        {result && (
          <div className="downloader-result">
            <p>
              <CircleCheck size={15} /> <strong>{result.message}</strong>
            </p>
            {result.files.map((file) => (
              <p key={file.path} className="downloader-result-file">
                {file.path} ({formatBytes(file.sizeBytes)})
              </p>
            ))}
          </div>
        )}

        <div className="downloader-notes">
          <p>
            <Info size={14} /> Gunakan hanya untuk konten milikmu sendiri atau
            yang kamu punya izin untuk mengunduhnya. Konten privat, berbayar,
            atau yang butuh login tidak bisa diunduh — aplikasi ini tidak
            memakai cookie/login dan tidak membypass DRM.
          </p>
        </div>
      </section>

      <section className="downloader-panel downloader-ytdlp">
        <h2>yt-dlp</h2>
        {probe ? (
          <p>
            {probe.ytdlpAvailable ? (
              <>
                Terpasang: <strong>yt-dlp {probe.ytdlpVersion}</strong>
                {probe.installKind ? ` (${probe.installKind})` : ''}
                {probe.ytdlpPath ? (
                  <>
                    {' '}
                    · <span className="downloader-path">{probe.ytdlpPath}</span>
                  </>
                ) : null}
                {probe.ffmpegAvailable
                  ? ' · FFmpeg tersedia.'
                  : ' · FFmpeg tidak ditemukan (dibutuhkan untuk gabung video+audio / MP3).'}
              </>
            ) : (
              probe.message
            )}
          </p>
        ) : (
          <p>Memeriksa yt-dlp…</p>
        )}

        <div className="downloader-actions">
          <button
            type="button"
            className="button"
            onClick={handleCheckUpdate}
            disabled={!inDesktopApp || checkingUpdate || updating}
          >
            <RefreshCw size={15} />{' '}
            {checkingUpdate ? 'Memeriksa…' : 'Cek update yt-dlp'}
          </button>
          {probe?.ytdlpAvailable && !confirmingUpdate && (
            <button
              type="button"
              className="button"
              onClick={() => setConfirmingUpdate(true)}
              disabled={updating || checkingUpdate}
            >
              <Download size={15} /> Update yt-dlp
            </button>
          )}
        </div>

        {confirmingUpdate && (
          <div className="downloader-confirm" role="alertdialog">
            <p>
              Update yt-dlp sekarang? Perintah update dijalankan sesuai cara
              install-nya
              {probe?.installKind === 'pip'
                ? ' (pip install -U yt-dlp)'
                : probe?.installKind === 'winget'
                  ? ' (winget upgrade)'
                  : ' (yt-dlp -U)'}
              . Butuh koneksi internet dan bisa makan waktu semenit.
            </p>
            <div className="downloader-actions">
              <button
                type="button"
                className="button button-primary"
                onClick={handleUpdate}
                disabled={updating}
              >
                Ya, update
              </button>
              <button
                type="button"
                className="button"
                onClick={() => setConfirmingUpdate(false)}
                disabled={updating}
              >
                Batal
              </button>
            </div>
          </div>
        )}

        {updateCheck && (
          <p className="downloader-update-status">
            {updateCheck.updateAvailable ? (
              <TriangleAlert size={14} />
            ) : (
              <CircleCheck size={14} />
            )}{' '}
            {updateCheck.message}
          </p>
        )}
        {updateMessage && (
          <p className="downloader-update-status" aria-live="polite">
            {updateMessage}
          </p>
        )}
        {updateError && (
          <p className="storage-notice" role="alert">
            <TriangleAlert size={15} /> {updateError}
          </p>
        )}
      </section>
    </div>
  )
}
