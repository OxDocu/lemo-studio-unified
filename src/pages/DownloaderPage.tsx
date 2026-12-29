import { useEffect, useState } from 'react'
import { isTauri } from '@tauri-apps/api/core'
import {
  CircleCheck,
  Download,
  FolderOpen,
  Info,
  Music,
  RefreshCw,
  Search,
  TriangleAlert,
} from 'lucide-react'
import {
  checkYtdlpUpdate,
  downloadFile,
  downloadSelectedFiles,
  downloaderProbe,
  extractRemoteAudio,
  formatBytes,
  formatEta,
  onDownloadProgress,
  onYtdlpUpdateProgress,
  scanDownloadLink,
  updateYtdlp,
  type DownloadFileResult,
  type DownloadMode,
  type DownloadProgress,
  type DownloadQuality,
  type DownloaderProbe,
  type ScanDownloadLinkResult,
  type ScannedDownloadItem,
  type YtDlpUpdateCheck,
} from '../lib/downloader'
import { detectDownloadLink } from '../lib/downloadRouter'
import {
  clipperAnalyze,
  clipperTranscribe,
  type ClipMoment,
  type TranscriptResult,
} from '../lib/clipper'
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
  const [scan, setScan] = useState<ScanDownloadLinkResult | null>(null)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [scanning, setScanning] = useState(false)
  const [analyzing, setAnalyzing] = useState(false)
  const [analysis, setAnalysis] = useState<{
    title: string
    audioPath: string
    transcript: TranscriptResult | null
    moments: ClipMoment[]
    message: string
    item: ScannedDownloadItem | null
  } | null>(null)
  const detection = detectDownloadLink(url)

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

  async function handleScan() {
    setScanning(true)
    setError('')
    setResult(null)
    try {
      const mock = (
        window as unknown as {
          __LEMO_DOWNLOADER_MOCK__?: ScanDownloadLinkResult
        }
      ).__LEMO_DOWNLOADER_MOCK__
      const scanned = mock ?? (await scanDownloadLink(url.trim()))
      setScan(scanned)
      setSelectedIds(new Set(scanned.items.map((item) => item.id)))
    } catch (scanError) {
      setScan(null)
      setError(errorText(scanError))
    } finally {
      setScanning(false)
    }
  }

  async function handleDownloadItems(items: ScannedDownloadItem[]) {
    if (!items.length) {
      setError('Centang dulu file yang mau diunduh.')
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
      message: `Menyiapkan unduhan ${items.length} file pilihan…`,
    })
    try {
      setResult(
        await downloadSelectedFiles({
          url: url.trim(),
          outputDir,
          items,
        }),
      )
    } catch (downloadError) {
      setError(errorText(downloadError))
    } finally {
      setBusy(false)
    }
  }

  async function handleAnalyzeAudio(item: ScannedDownloadItem | null) {
    if (!outputDir.trim()) {
      setError('Pilih folder tujuan dulu, audio hasil analisa disimpan di sana.')
      return
    }
    setAnalyzing(true)
    setBusy(true)
    setError('')
    setAnalysis(null)
    setProgress({
      phase: 'menyiapkan',
      percent: null,
      downloadedBytes: null,
      totalBytes: null,
      speedBps: null,
      etaSeconds: null,
      fileName: item?.name ?? null,
      message: 'Mengambil audio ringan dulu, video belum diunduh…',
    })
    try {
      let audioPath = ''
      let audioMessage = ''
      if (item && item.kind === 'Audio') {
        const downloaded = await downloadSelectedFiles({
          url: url.trim(),
          outputDir,
          items: [item],
        })
        audioPath = downloaded.files[0]?.path ?? ''
        audioMessage = downloaded.message
      } else if (item) {
        const extracted = await extractRemoteAudio({
          url: url.trim(),
          relativePath: item.relativePath,
          fileUrl: item.url,
          outputDir,
          fileName: item.name,
        })
        audioPath = extracted.files[0]?.path ?? ''
        audioMessage = extracted.message
      } else if (detection?.kind === 'platform') {
        const downloaded = await downloadFile({
          url: url.trim(),
          outputDir,
          quality: 'best',
          mode: 'audio',
          playlist: false,
        })
        audioPath = downloaded.files[0]?.path ?? ''
        audioMessage = downloaded.message
      } else if (detection?.kind === 'file-langsung') {
        const extracted = await extractRemoteAudio({
          url: url.trim(),
          fileUrl: url.trim(),
          outputDir,
          fileName: url.trim().split('/').pop() ?? 'video',
        })
        audioPath = extracted.files[0]?.path ?? ''
        audioMessage = extracted.message
      } else {
        throw new Error(
          'Pindai link dulu lalu pilih file videonya. Folder Zodia/Nextcloud tidak punya endpoint audio-saja, jadi audio diambil lewat streaming file terpilih; kalau server menolak, pakai metadata hasil pindai atau unduh videonya/proxy dulu.',
        )
      }
      if (!audioPath) throw new Error('Audio hasil analisa tidak ditemukan.')
      setProgress({
        phase: 'menyiapkan',
        percent: null,
        downloadedBytes: null,
        totalBytes: null,
        speedBps: null,
        etaSeconds: null,
        fileName: item?.name ?? null,
        message: 'Audio dapat, sekarang transkrip Whisper + analisa momen…',
      })
      const transcript = await clipperTranscribe(audioPath, 'id')
      let moments: ClipMoment[] = []
      if (transcript.segments.length) {
        const analyzed = await clipperAnalyze({
          segments: transcript.segments,
          totalDuration: transcript.durationSeconds,
          clipDuration: 45,
          maxClips: 5,
        })
        moments = analyzed.moments
      }
      setAnalysis({
        title: item?.name ?? 'Video dari link utama',
        audioPath,
        transcript,
        moments,
        message: transcript.segments.length
          ? `${audioMessage}. Transkrip ${transcript.segments.length} baris, ${moments.length} momen disarankan. Video belum diunduh.`
          : `${audioMessage}. Tidak ada omongan terdeteksi, jadi keputusan pakai metadata/nama file atau preview visual. Video belum diunduh.`,
        item,
      })
    } catch (analyzeError) {
      setError(errorText(analyzeError))
    } finally {
      setAnalyzing(false)
      setBusy(false)
    }
  }

  async function handleDownloadAnalyzedVideo() {
    if (!analysis) return
    if (analysis.item) {
      await handleDownloadItems([analysis.item])
      return
    }
    setBusy(true)
    setError('')
    try {
      setResult(
        await downloadFile({
          url: url.trim(),
          outputDir,
          quality,
          mode: 'video',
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
            onChange={(event) => {
              setUrl(event.target.value)
              setScan(null)
              setSelectedIds(new Set())
              setAnalysis(null)
            }}
            placeholder="Link YouTube/TikTok, folder Zodia/Nextcloud, halaman web, atau file .mp4"
            spellCheck={false}
          />
        </label>

        {detection && (
          <p className="downloader-detected" aria-live="polite">
            <strong>Terdeteksi: {detection.label}.</strong> {detection.engineLabel}
          </p>
        )}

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
          Kualitas hanya berlaku untuk video platform. Folder publik
          Nextcloud/Zodia diunduh semua sebagai zip lalu diekstrak otomatis,
          atau pindai dulu buat centang file tertentu.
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
            <Download size={15} />{' '}
            {busy
              ? 'Mengunduh…'
              : detection?.kind === 'folder-publik'
                ? 'Unduh semua + ekstrak'
                : 'Unduh'}
          </button>
          {detection?.canScan && (
            <button
              type="button"
              className="button button-secondary"
              onClick={handleScan}
              disabled={busy || scanning || !url.trim()}
            >
              <Search size={15} /> {scanning ? 'Memindai…' : 'Pindai link'}
            </button>
          )}
          {(detection?.kind === 'platform' ||
            detection?.kind === 'file-langsung') && (
            <button
              type="button"
              className="button button-secondary"
              onClick={() => handleAnalyzeAudio(null)}
              disabled={busy || analyzing || !url.trim() || !outputDir.trim()}
            >
              <Music size={15} />{' '}
              {analyzing ? 'Menganalisa audio…' : 'Analisa audio dulu'}
            </button>
          )}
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
            {result.files.slice(0, 50).map((file) => (
              <p key={file.path} className="downloader-result-file">
                {file.path} ({formatBytes(file.sizeBytes)})
              </p>
            ))}
            {result.files.length > 50 && (
              <p className="downloader-result-file">
                …dan {result.files.length - 50} file lainnya di folder tujuan.
              </p>
            )}
          </div>
        )}

        {scan && (
          <div className="downloader-scan">
            <p>
              <strong>{scan.title ?? 'Hasil pindai link'}</strong> — {scan.message}
            </p>
            <div className="downloader-actions">
              <button
                type="button"
                className="button"
                onClick={() =>
                  setSelectedIds(new Set(scan.items.map((item) => item.id)))
                }
                disabled={busy}
              >
                Centang semua
              </button>
              <button
                type="button"
                className="button"
                onClick={() => setSelectedIds(new Set())}
                disabled={busy}
              >
                Kosongkan
              </button>
              <button
                type="button"
                className="button button-primary"
                onClick={() =>
                  handleDownloadItems(
                    scan.items.filter((item) => selectedIds.has(item.id)),
                  )
                }
                disabled={busy || !outputDir.trim() || selectedIds.size === 0}
              >
                <Download size={15} /> Unduh yang dicentang ({selectedIds.size})
              </button>
              <button
                type="button"
                className="button button-secondary"
                onClick={() =>
                  scan.kind === 'folder-publik'
                    ? handleDownload()
                    : handleDownloadItems(scan.items)
                }
                disabled={busy || !outputDir.trim()}
              >
                Unduh semua
              </button>
            </div>
            <div className="downloader-scan-list">
              {scan.items.map((item) => (
                <label key={item.id} className="downloader-scan-item">
                  <input
                    type="checkbox"
                    checked={selectedIds.has(item.id)}
                    disabled={busy}
                    onChange={(event) =>
                      setSelectedIds((previous) => {
                        const next = new Set(previous)
                        if (event.target.checked) next.add(item.id)
                        else next.delete(item.id)
                        return next
                      })
                    }
                  />
                  <span className="downloader-scan-name">
                    <strong>{item.name}</strong>
                    {item.relativePath && item.relativePath !== item.name && (
                      <small>{item.relativePath}</small>
                    )}
                  </span>
                  <span className="downloader-scan-meta">
                    {item.kind}
                    {item.sizeBytes !== null
                      ? ` · ${formatBytes(item.sizeBytes)}`
                      : ' · ukuran tidak diketahui'}
                    {item.contentType ? ` · ${item.contentType}` : ''}
                  </span>
                  {(item.kind === 'Video' || item.kind === 'Audio') && (
                    <button
                      type="button"
                      className="button downloader-scan-audio"
                      disabled={busy || analyzing || !outputDir.trim()}
                      onClick={(event) => {
                        event.preventDefault()
                        handleAnalyzeAudio(item)
                      }}
                    >
                      <Music size={14} /> Audio dulu
                    </button>
                  )}
                </label>
              ))}
            </div>
            {scan.kind === 'folder-publik' && (
              <small>
                Analisa audio dulu di folder Zodia/Nextcloud: server tidak
                menyediakan audio saja, jadi Lemo mengambil audionya lewat
                streaming file terpilih tanpa menyimpan videonya. Kalau
                streaming ditolak, pakai metadata daftar ini untuk memilih
                atau unduh videonya/proxy dulu.
              </small>
            )}
          </div>
        )}

        {analysis && (
          <div className="downloader-analysis">
            <p>
              <strong>Analisa audio: {analysis.title}</strong>
            </p>
            <p>{analysis.message}</p>
            <p className="downloader-result-file">Audio: {analysis.audioPath}</p>
            {analysis.moments.length > 0 && (
              <ul>
                {analysis.moments.map((moment) => (
                  <li key={moment.id}>
                    {moment.start.toFixed(1)}–{moment.end.toFixed(1)} dtk · skor{' '}
                    {Math.round(moment.score)} · {moment.title || moment.reason}
                  </li>
                ))}
              </ul>
            )}
            {analysis.transcript && analysis.transcript.segments.length > 0 && (
              <div className="downloader-transcript">
                {analysis.transcript.segments.slice(0, 30).map((segment) => (
                  <p key={segment.id}>
                    <span>{segment.start.toFixed(1)} dtk</span> {segment.text}
                  </p>
                ))}
              </div>
            )}
            <div className="downloader-actions">
              <button
                type="button"
                className="button button-primary"
                onClick={handleDownloadAnalyzedVideo}
                disabled={busy}
              >
                <Download size={15} /> Sekarang unduh videonya
              </button>
            </div>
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
