import { useState } from 'react'
import { FolderOpen, Scissors, TriangleAlert } from 'lucide-react'
import { PageHeading } from '../components/PageHeading'
import {
  clipperProbe,
  runClipper,
  type ClipperProbe,
  type ReframeEngine,
  type RunClipperResult,
} from '../lib/clipper'
import { pickFile, pickFolder } from '../lib/filePicker'

export function ClipperPage() {
  const [inputPath, setInputPath] = useState('')
  const [outputDir, setOutputDir] = useState('')
  const [engine, setEngine] = useState<ReframeEngine>('auto')
  const [hookText, setHookText] = useState('')
  const [clipDuration, setClipDuration] = useState(45)
  const [maxClips, setMaxClips] = useState(5)
  const [probe, setProbe] = useState<ClipperProbe | null>(null)
  const [result, setResult] = useState<RunClipperResult | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function handlePickVideo() {
    const picked = await pickFile(
      [{ name: 'Video', extensions: ['mp4', 'mov', 'mkv', 'webm', 'avi'] }],
      { title: 'Pilih video yang mau dipotong', defaultPath: inputPath },
    )
    if (picked) setInputPath(picked)
  }

  async function handlePickFolder() {
    const picked = await pickFolder({
      title: 'Pilih folder hasil',
      defaultPath: outputDir,
    })
    if (picked) setOutputDir(picked)
  }

  async function handleProbe() {
    setBusy(true)
    setError('')
    try {
      setProbe(await clipperProbe())
    } catch (probeError) {
      setProbe(null)
      setError(
        probeError instanceof Error ? probeError.message : String(probeError),
      )
    } finally {
      setBusy(false)
    }
  }

  async function handleRun() {
    setBusy(true)
    setError('')
    try {
      setResult(
        await runClipper({
          inputPath,
          outputDir,
          engine,
          hookText: hookText.trim() || null,
          clipDuration,
          maxClips,
        }),
      )
    } catch (runError) {
      setResult(null)
      setError(runError instanceof Error ? runError.message : String(runError))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="clipper-page">
      <PageHeading
        eyebrow="CLIP-PRO, SEKARANG DI DALAM LEMO"
        title="Potong Jadi Shorts"
        description="Potong video panjang 16:9 jadi Shorts 9:16. Suara diubah jadi teks pakai Whisper, bagian paling menarik dipilih otomatis, wajah diikuti supaya tetap di tengah, lalu ditambah teks hook dan subtitle kata per kata."
      />

      {error && (
        <p className="storage-notice" role="alert">
          <TriangleAlert size={15} /> {error}
        </p>
      )}

      <section className="clipper-panel">
        <div className="form-field">
          <span>Video yang mau dipotong</span>
          <div className="path-field">
            <input
              value={inputPath}
              onChange={(event) => setInputPath(event.target.value)}
              placeholder="C:\videos\long-video.mp4"
              spellCheck={false}
              aria-label="Video yang mau dipotong"
            />
            <button
              type="button"
              className="button button-secondary"
              onClick={handlePickVideo}
              disabled={busy}
            >
              <FolderOpen size={15} /> Pilih video…
            </button>
          </div>
        </div>
        <div className="form-field">
          <span>Folder hasil</span>
          <div className="path-field">
            <input
              value={outputDir}
              onChange={(event) => setOutputDir(event.target.value)}
              placeholder="C:\videos\clips"
              spellCheck={false}
              aria-label="Folder hasil"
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
            Klip disimpan sebagai {'<video>_clip01.mp4'}, dan seterusnya.
          </small>
        </div>
        <label className="form-field">
          <span>Teks hook (boleh kosong)</span>
          <input
            value={hookText}
            onChange={(event) => setHookText(event.target.value)}
            placeholder="Kosongkan saja kalau mau diambil otomatis dari isi video"
            spellCheck={false}
          />
        </label>

        <div className="clipper-options">
          <label className="form-field">
            <span>Cara mengikuti wajah</span>
            <select
              value={engine}
              onChange={(event) =>
                setEngine(event.target.value as ReframeEngine)
              }
            >
              <option value="auto">Otomatis</option>
              <option value="single">Satu orang</option>
              <option value="dual">Dua orang</option>
              <option value="multi">Banyak orang (podcast)</option>
            </select>
          </label>
          <label className="form-field">
            <span>Durasi tiap klip (detik)</span>
            <input
              type="number"
              min={5}
              max={600}
              value={clipDuration}
              onChange={(event) => setClipDuration(Number(event.target.value))}
            />
          </label>
          <label className="form-field">
            <span>Jumlah klip maksimal</span>
            <input
              type="number"
              min={1}
              max={100}
              value={maxClips}
              onChange={(event) => setMaxClips(Number(event.target.value))}
            />
          </label>
        </div>

        <div className="clipper-actions">
          <button
            type="button"
            className="button"
            onClick={handleProbe}
            disabled={busy}
          >
            Cek kesiapan
          </button>
          <button
            type="button"
            className="button button-primary"
            onClick={handleRun}
            disabled={busy || !inputPath.trim() || !outputDir.trim()}
          >
            <Scissors size={15} /> {busy ? 'Lagi bekerja…' : 'Buat klip'}
          </button>
        </div>

        {probe && (
          <div className="clipper-result">
            <p>
              <strong>{probe.ready ? 'Siap dipakai.' : 'Belum siap.'}</strong>{' '}
              Python {probe.python} · Model Whisper {probe.whisperModel}
              {probe.modelCached
                ? ' (sudah terunduh)'
                : ' (diunduh saat pertama dipakai)'}
            </p>
            {!probe.ready && (
              <p>
                Yang masih kurang: {probe.missing.join(', ')}. Install
                sidecars/clip-pro/requirements.txt dan FFmpeg, atau atur
                LEMO_PYTHON ke Python yang sudah punya semuanya.
              </p>
            )}
          </div>
        )}

        {result && (
          <div className="clipper-result">
            <p>
              <strong>Selesai:</strong> {result.successClips}/
              {result.totalClips} klip di {result.outputDir}
            </p>
            {result.clips.map((clip) => (
              <p key={clip.path}>
                {clip.path}
                {clip.title ? ` — ${clip.title}` : ''}
              </p>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
