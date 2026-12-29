import { Check, Clapperboard, Cpu, Database, FolderOpen, KeyRound, Plus, RefreshCw, ShieldCheck, Sparkles, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useProjects } from '../context/useProjects'
import {
  getCinematicRenderSettings,
  saveCinematicRenderSettings,
} from '../lib/cinematicRenderer'
import { testGeminiKey } from '../lib/geminiDirector'
import {
  addGeminiKey,
  getAiSettings,
  groqModelOptions,
  markKeyStatus,
  maskApiKey,
  saveAiSettings,
  testGroqConnection,
  type AiProviderSettings,
  type ApiKeyStatus,
} from '../lib/aiProviders'
import {
  getWhisperModel,
  getWhisperModelDir,
  saveWhisperModel,
  saveWhisperModelDir,
  whisperModelOptions,
  type WhisperModel,
} from '../lib/whisperSettings'
import { downloadWhisperModel, validateWhisperModelDir } from '../lib/clipper'
import { pickFolder } from '../lib/filePicker'
import { listVideoGenerationProviders } from '../lib/videoGenerationStore'
import type { VideoProviderDescriptor } from '../types/videoGeneration'

export function SettingsPage() {
  const { loading, error } = useProjects()
  const [videoProviders, setVideoProviders] = useState<VideoProviderDescriptor[]>([])
  const [providerError, setProviderError] = useState<string | null>(null)
  const projectStatus = loading ? 'Checking' : error ? 'Unavailable' : 'Available'
  const projectStatusClass = loading || error ? 'status-pending' : 'status-ready'
  const [enginePath, setEnginePath] = useState(() => getCinematicRenderSettings().enginePath)
  const [ffmpegDirectory, setFfmpegDirectory] = useState(() => getCinematicRenderSettings().ffmpegDirectory)
  const [renderSettingsMessage, setRenderSettingsMessage] = useState<string | null>(null)
  const [ai, setAi] = useState<AiProviderSettings>(() => getAiSettings())
  const [newKey, setNewKey] = useState('')
  const [aiMessage, setAiMessage] = useState<string | null>(null)
  const [testing, setTesting] = useState<string | null>(null)
  const [whisperModel, setWhisperModel] = useState<WhisperModel>(() => getWhisperModel())
  const [whisperMessage, setWhisperMessage] = useState<string | null>(null)
  const [whisperModelDir, setWhisperModelDir] = useState(() => getWhisperModelDir())
  const [whisperBusy, setWhisperBusy] = useState<string | null>(null)
  const rendererPathStatus = enginePath.trim() ? 'Path saved' : 'Needs setup'

  useEffect(() => {
    let active = true
    listVideoGenerationProviders()
      .then((providers) => {
        if (active) setVideoProviders(providers)
      })
      .catch((cause: unknown) => {
        if (active) setProviderError(cause instanceof Error ? cause.message : String(cause))
      })
    return () => {
      active = false
    }
  }, [])

  function persistAi(next: AiProviderSettings, message?: string) {
    setAi(next)
    saveAiSettings(next)
    if (message) setAiMessage(message)
  }
  const statusLabel: Record<ApiKeyStatus, string> = {
    aktif: 'AKTIF DIPAKAI', siaga: 'SIAGA', 'habis-kuota': 'HABIS KUOTA · 429',
    bermasalah: 'BERMASALAH', 'belum-dites': 'BELUM DITES',
  }
  async function testKey(id: string) {
    const entry = ai.geminiKeys.find((item) => item.id === id)
    if (!entry) return
    setTesting(id)
    try {
      await testGeminiKey(entry)
      persistAi(markKeyStatus(ai, id, 'siaga'), 'Key Gemini siap dipakai.')
    } catch (cause) {
      const status = (cause as { status?: number }).status
      persistAi(
        markKeyStatus(ai, id, status === 429 ? 'habis-kuota' : 'bermasalah', cause instanceof Error ? cause.message : String(cause)),
        cause instanceof Error ? cause.message : String(cause),
      )
    } finally { setTesting(null) }
  }
  async function testGroq() {
    setTesting('groq')
    try {
      await testGroqConnection(ai)
      persistAi({ ...ai, groqStatus: 'siaga' }, 'Groq siap jadi cadangan.')
    } catch (cause) {
      const status = (cause as { status?: number }).status
      persistAi({ ...ai, groqStatus: status === 429 ? 'habis-kuota' : 'bermasalah' },
        cause instanceof Error ? cause.message : String(cause))
    } finally { setTesting(null) }
  }
  const activeKeyIndex = ai.geminiKeys.findIndex((entry) => entry.status === 'aktif')

  function chooseWhisperModel(model: WhisperModel) {
    setWhisperModel(model)
    saveWhisperModel(model)
    setWhisperModelDir(getWhisperModelDir(model))
    setWhisperMessage(
      getWhisperModelDir(model)
        ? `Model Whisper ${model} disimpan dan memakai folder lokal di bawah.`
        : `Model Whisper ${model} disimpan. Klik Unduh model ini sekarang, atau pilih folder hasil unduhan di luar aplikasi.`,
    )
  }

  async function chooseWhisperFolder() {
    const picked = await pickFolder({
      title: `Pilih folder model Whisper ${whisperModel}`,
      defaultPath: whisperModelDir || undefined,
    })
    if (!picked) return
    setWhisperBusy('validate')
    try {
      const result = await validateWhisperModelDir(whisperModel, picked)
      setWhisperModelDir(result.modelDir)
      saveWhisperModelDir(whisperModel, result.modelDir)
      setWhisperMessage(`Folder model ${whisperModel} valid (${(result.totalBytes / 1024 ** 3).toFixed(2)} GB): ${result.modelDir}`)
    } catch (cause) {
      setWhisperMessage(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setWhisperBusy(null)
    }
  }

  async function validateWhisperFolder() {
    if (!whisperModelDir.trim()) return
    setWhisperBusy('validate')
    try {
      const result = await validateWhisperModelDir(whisperModel, whisperModelDir.trim())
      setWhisperModelDir(result.modelDir)
      saveWhisperModelDir(whisperModel, result.modelDir)
      setWhisperMessage(`Folder model ${whisperModel} valid (${(result.totalBytes / 1024 ** 3).toFixed(2)} GB). Semua transkrip akan memakai folder ini.`)
    } catch (cause) {
      setWhisperMessage(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setWhisperBusy(null)
    }
  }

  async function downloadSelectedWhisper() {
    setWhisperBusy('download')
    setWhisperMessage(`Mengunduh model Whisper ${whisperModel}. Jangan tutup aplikasi sampai selesai.`)
    try {
      const result = await downloadWhisperModel(whisperModel)
      setWhisperMessage(`Model Whisper ${whisperModel} siap (${(result.totalBytes / 1024 ** 3).toFixed(2)} GB). Semua transkrip akan memakainya.`)
    } catch (cause) {
      setWhisperMessage(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setWhisperBusy(null)
    }
  }

  function saveRenderSettings() {
    try {
      saveCinematicRenderSettings({ enginePath, ffmpegDirectory })
      setRenderSettingsMessage('Rendering paths saved on this device.')
    } catch (cause) {
      setRenderSettingsMessage(cause instanceof Error ? cause.message : String(cause))
    }
  }

  return (
    <div className="settings-page">
      <div className="settings-grid">
        <section className="settings-card">
          <div className="settings-card-heading">
            <span className="settings-icon"><Database size={18} /></span>
            <div><h2>Project storage</h2><p>Where your project details live.</p></div>
          </div>
          <div className="settings-detail-row">
            <span><span className="setting-status-dot" /> Local SQLite database</span>
            <strong>On this device</strong>
          </div>
          <div className="settings-card-note"><ShieldCheck size={15} /> Project metadata stays on your computer. There is no account or cloud sync.</div>
        </section>

        <section className="settings-card">
          <div className="settings-card-heading">
            <span className="settings-icon violet"><Sparkles size={18} /></span>
            <div><h2>AI providers</h2><p>Connect an AI service only when you choose to.</p></div>
          </div>
          {providerError ? (
            <div className="provider-empty" role="alert">
              <span className="provider-empty-icon"><KeyRound size={17} /></span>
              <span><strong>Provider status unavailable</strong><small>{providerError}</small></span>
            </div>
          ) : videoProviders.length === 0 ? (
            <div className="provider-empty">
              <span className="provider-empty-icon"><KeyRound size={17} /></span>
              <span><strong>No video providers registered</strong><small>No API keys are stored or used.</small></span>
              <span className="provider-status">NOT SET UP</span>
            </div>
          ) : (
            <div className="provider-list">
              {videoProviders.map((provider) => (
                <article className="provider-entry" key={provider.id}>
                  <div className="provider-entry-heading">
                    <span className="provider-empty-icon"><Sparkles size={16} /></span>
                    <span><strong>{provider.displayName}</strong><small>{provider.id}</small></span>
                    <span className="provider-status">{provider.mockOnly ? 'MOCK ONLY' : provider.availability.toUpperCase()}</span>
                  </div>
                  <div className="provider-entry-details">
                    <p><strong>Models:</strong> {provider.capabilities.models.join(', ')}</p>
                    <p><strong>Configuration:</strong> {provider.configurationStatus.replaceAll('_', ' ')}</p>
                    <p><strong>Modes:</strong> {provider.capabilities.modes.map((mode) => mode === 'imageToVideo' ? 'image-to-video' : 'text-to-video').join(', ')}</p>
                    <p><strong>Output:</strong> {provider.capabilities.aspectRatios.join(', ')} · {provider.capabilities.resolutions.join(', ')} · {provider.capabilities.minDurationSeconds}–{provider.capabilities.maxDurationSeconds}s</p>
                    <p><strong>Audio generation:</strong> {provider.capabilities.supportsAudioGeneration ? 'Supported' : 'Not supported'}</p>
                    {provider.id === 'huggingface_wan22' && (
                      <div className="provider-mock-notice" role="note">
                        <strong>Mock Only</strong>
                        <span>Live generation unavailable</span>
                        <span>Image upload unavailable</span>
                        <span>ZeroGPU usage inactive</span>
                      </div>
                    )}
                    {provider.pricing && (
                      <>
                        <p><strong>Reference pricing:</strong> {provider.pricing.ratesPerSecond.map((rate) => `${rate.resolution} $${rate.usdPerSecond.toFixed(3)}/s`).join(' · ')}</p>
                        <small className="provider-pricing-note">{provider.pricing.note} <a href={provider.pricing.sourceUrl} rel="noreferrer" target="_blank">Official pricing</a></small>
                      </>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
          <div className="settings-card-note"><Check size={15} /> Gemini and WAN 2.2 are mock-only. Live video generation and external requests are disabled; no API key or ZeroGPU usage is enabled in this build.</div>
        </section>

        <section className="settings-card ai-settings-card">
          <div className="settings-card-heading">
            <span className="settings-icon"><Sparkles size={18} /></span>
            <div><h2>AI — Gemini multi key + Groq</h2><p>Key cadangan bila satu bermasalah, lalu Groq. Batas Gemini per project: key dalam project yang sama berbagi kuota.</p></div>
          </div>
          <div className="ai-status-bar">
            <span>{activeKeyIndex >= 0 ? `Gemini · Key ${activeKeyIndex + 1} dipakai` : ai.geminiKeys.length ? 'Gemini siap' : 'Gemini belum ada key'}</span>
            <span>{ai.groqKey ? 'Cadangan Groq siap' : 'Groq belum diisi'}</span>
            <label className="ai-rotation"><input checked={ai.rotation} onChange={(e) => persistAi({ ...ai, rotation: e.target.checked })} type="checkbox" /> Rotasi otomatis</label>
          </div>
          <div className="ai-key-list">
            {ai.geminiKeys.map((entry, index) => (
              <div className="ai-key-row" key={entry.id}>
                <strong>Key {index + 1}</strong>
                <code>{maskApiKey(entry.key)}</code>
                <span className={`ai-key-status ${entry.status}`}>{statusLabel[entry.status]}</span>
                <button className="button button-secondary ai-mini" disabled={testing === entry.id} onClick={() => void testKey(entry.id)} type="button"><RefreshCw size={12} /> Tes</button>
                <button aria-label={`Hapus Key ${index + 1}`} className="button button-secondary ai-mini" onClick={() => persistAi({ ...ai, geminiKeys: ai.geminiKeys.filter((item) => item.id !== entry.id) }, 'Key dihapus.')} type="button"><Trash2 size={12} /></button>
              </div>
            ))}
            {!ai.geminiKeys.length && <p className="ai-empty">Belum ada API key Gemini. Tambahkan di bawah.</p>}
          </div>
          <div className="ai-add-row">
            <input autoCapitalize="off" autoCorrect="off" onChange={(e) => setNewKey(e.target.value)} placeholder="Tempel API key Gemini baru" spellCheck={false} type="password" value={newKey} />
            <button className="button button-secondary" onClick={() => { if (newKey.trim()) { persistAi(addGeminiKey(ai, newKey), 'Key ditambahkan.'); setNewKey('') } }} type="button"><Plus size={14} /> Tambah API key</button>
          </div>
          <label className="form-field render-setting-field">
            <span>Model Gemini</span>
            <input autoCapitalize="off" autoCorrect="off" onChange={(e) => persistAi({ ...ai, geminiModel: e.target.value })} spellCheck={false} value={ai.geminiModel} />
          </label>
          <div className="ai-groq">
            <strong>Groq — cadangan teks</strong>
            <span className={`ai-key-status ${ai.groqStatus}`}>{ai.groqKey ? statusLabel[ai.groqStatus] : 'BELUM DIISI'}</span>
            <div className="ai-add-row">
              <input autoCapitalize="off" autoCorrect="off" onChange={(e) => persistAi({ ...ai, groqKey: e.target.value.trim(), groqStatus: 'belum-dites' })} placeholder="API key Groq (gsk_…)" spellCheck={false} type="password" value={ai.groqKey} />
              <select onChange={(e) => persistAi({ ...ai, groqModel: e.target.value })} value={ai.groqModel}>
                {groqModelOptions.map((model) => <option key={model} value={model}>{model}</option>)}
              </select>
              <button className="button button-secondary" disabled={!ai.groqKey || testing === 'groq'} onClick={() => void testGroq()} type="button">Tes Groq</button>
            </div>
          </div>
          <p className="ai-fallback">Urutan: 1 Gemini rotasi key → 2 Groq → 3 generator lokal. Suara AI dan baca foto produk tetap Gemini.</p>
          {aiMessage && <span role="status" className="ai-message">{aiMessage}</span>}
          <div className="settings-card-note"><ShieldCheck size={15} /> Key tersimpan hanya di perangkat ini, ditampilkan tersamar, tidak ikut ter-push.</div>
        </section>

        <section className="settings-card">
          <div className="settings-card-heading">
            <span className="settings-icon"><Cpu size={18} /></span>
            <div><h2>Whisper lokal — transkrip suara</h2><p>Model lebih besar lebih akurat, prosesnya lebih lama. Dipakai semua transkrip: Campaign Clipper, Teks Otomatis, Cari Momen Viral, editor, dan sinkron voice-over.</p></div>
          </div>
          <label className="form-field render-setting-field">
            <span>Model Whisper</span>
            <select
              value={whisperModel}
              onChange={(event) => chooseWhisperModel(event.target.value as WhisperModel)}
            >
              {whisperModelOptions.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
            <small>{whisperModelOptions.find((option) => option.value === whisperModel)?.note}</small>
          </label>
          <div className="ai-add-row">
            <button className="button button-secondary" disabled={whisperModel === 'medium' || Boolean(whisperBusy)} onClick={() => chooseWhisperModel('medium')} type="button">
              {whisperModel === 'medium' ? 'Medium aktif' : 'Pakai Medium'}
            </button>
            <button className="button button-secondary" disabled={Boolean(whisperBusy)} onClick={() => void downloadSelectedWhisper()} type="button">
              <RefreshCw size={14} /> {whisperBusy === 'download' ? 'Mengunduh model…' : `Unduh ${whisperModel} sekarang`}
            </button>
          </div>
          <label className="form-field render-setting-field">
            <span>Folder model lokal {whisperModel} (unduhan di luar aplikasi)</span>
            <input
              autoCapitalize="off"
              autoCorrect="off"
              onChange={(event) => setWhisperModelDir(event.target.value)}
              placeholder="Contoh: F:\model-whisper\faster-whisper-medium"
              spellCheck={false}
              value={whisperModelDir}
            />
            <small>Pilih folder snapshot faster-whisper yang berisi model.bin, config.json, tokenizer.json, dan vocabulary. Folder induk yang berisi subfolder model juga bisa.</small>
          </label>
          <div className="ai-add-row">
            <button className="button button-secondary" disabled={Boolean(whisperBusy)} onClick={() => void chooseWhisperFolder()} type="button">
              <FolderOpen size={14} /> Pilih folder model
            </button>
            <button className="button button-secondary" disabled={!whisperModelDir.trim() || Boolean(whisperBusy)} onClick={() => void validateWhisperFolder()} type="button">
              <Check size={14} /> Validasi folder
            </button>
            {whisperModelDir && (
              <button className="button button-secondary" disabled={Boolean(whisperBusy)} onClick={() => { setWhisperModelDir(''); saveWhisperModelDir(whisperModel, ''); setWhisperMessage(`Folder lokal ${whisperModel} dilepas. Model akan memakai cache/unduhan aplikasi.`) }} type="button">
                Lepas folder
              </button>
            )}
          </div>
          {whisperMessage && <span role="status" className="ai-message">{whisperMessage}</span>}
          <div className="settings-card-note"><ShieldCheck size={15} /> Transkrip jalan di komputermu sendiri, suara tidak dikirim ke mana-mana.</div>
        </section>

        <section className="settings-card render-settings-card">
          <div className="settings-card-heading">
            <span className="settings-icon"><Clapperboard size={18} /></span>
            <div><h2>Cinematic Engine</h2><p>Configure the local renderer and its video encoder.</p></div>
          </div>
          <label className="form-field render-setting-field">
            <span>Lemo-Opuscar repository folder</span>
            <input
              autoCapitalize="off"
              autoCorrect="off"
              onChange={(event) => {
                setEnginePath(event.target.value)
                setRenderSettingsMessage(null)
              }}
              placeholder="C:\path\to\lemo-opuscar"
              spellCheck={false}
              value={enginePath}
            />
            <small>Choose the folder containing core\render\video.mjs and node_modules\playwright-core.</small>
          </label>
          <label className="form-field render-setting-field">
            <span>FFmpeg folder <span className="optional-label">OPTIONAL IF ON PATH</span></span>
            <input
              autoCapitalize="off"
              autoCorrect="off"
              onChange={(event) => {
                setFfmpegDirectory(event.target.value)
                setRenderSettingsMessage(null)
              }}
              placeholder="C:\path\to\ffmpeg\bin"
              spellCheck={false}
              value={ffmpegDirectory}
            />
            <small>Requires FFmpeg 7+ with libx264. Audio rendering also needs an AAC encoder and ffprobe. Node.js 20+ and the matching Playwright Chromium must also be installed.</small>
          </label>
          <div className="render-settings-footer">
            <button className="button button-secondary" onClick={saveRenderSettings} type="button">
              <FolderOpen size={14} /> Save renderer settings
            </button>
            {renderSettingsMessage && <span role="status">{renderSettingsMessage}</span>}
          </div>
          <div className="settings-card-note"><ShieldCheck size={15} /> Paths are stored locally. Renders are written under this app's local project data; the engine repository is read-only.</div>
        </section>

        <section className="settings-card system-card">
          <div className="settings-card-heading">
            <span className="settings-icon muted"><Cpu size={18} /></span>
            <div><h2>Studio status</h2><p>Foundation build · Version 0.1.0</p></div>
          </div>
          <div className="system-status-rows">
            <div><span>Project metadata</span><strong className={projectStatusClass}><span /> {projectStatus}</strong></div>
            <div><span>Affiliate workflow</span><strong className="status-ready"><span /> Available</strong></div>
            <div><span>Local renderer</span><strong className="status-pending"><span /> {rendererPathStatus}</strong></div>
          </div>
        </section>
      </div>
    </div>
  )
}
