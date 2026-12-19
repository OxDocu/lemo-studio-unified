import { useState } from 'react'
import { Scissors, TriangleAlert } from 'lucide-react'
import { PageHeading } from '../components/PageHeading'
import {
  clipperProbe,
  runClipper,
  type ClipperProbe,
  type ReframeEngine,
  type RunClipperResult,
} from '../lib/clipper'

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
        eyebrow="CLIP-PRO, NOW INSIDE LEMO"
        title="Clipper"
        description="Cut a long 16:9 video into 9:16 Shorts with Whisper transcription, keyword segment picking, face-tracking reframe, hook overlay, and word-by-word subtitles from Clip-Pro."
      />

      {error && (
        <p className="storage-notice" role="alert">
          <TriangleAlert size={15} /> {error}
        </p>
      )}

      <section className="clipper-panel">
        <label className="form-field">
          <span>Input video path</span>
          <input
            value={inputPath}
            onChange={(event) => setInputPath(event.target.value)}
            placeholder="C:\videos\long-video.mp4"
            spellCheck={false}
          />
        </label>
        <label className="form-field">
          <span>Output folder</span>
          <input
            value={outputDir}
            onChange={(event) => setOutputDir(event.target.value)}
            placeholder="C:\videos\clips"
            spellCheck={false}
          />
          <small>Clips are written as {'<video>_clip01.mp4'}, and so on.</small>
        </label>
        <label className="form-field">
          <span>Hook text (optional)</span>
          <input
            value={hookText}
            onChange={(event) => setHookText(event.target.value)}
            placeholder="Leave empty to take the hook from the transcript"
            spellCheck={false}
          />
        </label>

        <div className="clipper-options">
          <label className="form-field">
            <span>Reframe engine</span>
            <select
              value={engine}
              onChange={(event) =>
                setEngine(event.target.value as ReframeEngine)
              }
            >
              <option value="auto">Auto</option>
              <option value="single">Single person</option>
              <option value="dual">Two people</option>
              <option value="multi">Multi (podcast)</option>
            </select>
          </label>
          <label className="form-field">
            <span>Clip duration (seconds)</span>
            <input
              type="number"
              min={5}
              max={600}
              value={clipDuration}
              onChange={(event) => setClipDuration(Number(event.target.value))}
            />
          </label>
          <label className="form-field">
            <span>Max clips</span>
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
            Check dependencies
          </button>
          <button
            type="button"
            className="button button-primary"
            onClick={handleRun}
            disabled={busy || !inputPath.trim() || !outputDir.trim()}
          >
            <Scissors size={15} /> {busy ? 'Working…' : 'Make clips'}
          </button>
        </div>

        {probe && (
          <div className="clipper-result">
            <p>
              <strong>{probe.ready ? 'Ready.' : 'Not ready yet.'}</strong>{' '}
              Python {probe.python} · Whisper model {probe.whisperModel}
              {probe.modelCached ? ' (cached)' : ' (downloads on first use)'}
            </p>
            {!probe.ready && (
              <p>
                Missing: {probe.missing.join(', ')}. Install
                sidecars/clip-pro/requirements.txt and FFmpeg, or set
                LEMO_PYTHON to an interpreter that has them.
              </p>
            )}
          </div>
        )}

        {result && (
          <div className="clipper-result">
            <p>
              <strong>Done:</strong> {result.successClips}/{result.totalClips}{' '}
              clips in {result.outputDir}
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
