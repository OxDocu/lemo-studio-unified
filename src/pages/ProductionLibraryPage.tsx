import { useCallback, useEffect, useMemo, useState } from 'react'
import { convertFileSrc } from '@tauri-apps/api/core'
import {
  Check,
  Clapperboard,
  Copy,
  Eraser,
  FolderOpen,
  Pencil,
  Play,
  Trash2,
} from 'lucide-react'
import type { AffiliateRenderResult } from '../lib/cinematicRenderer'
import { pickFolder } from '../lib/filePicker'
import {
  cleanupProductionRender,
  deleteProductionVideo,
  descriptionCopyText,
  formatBytes,
  formatCreatedAt,
  fullCopyText,
  getProductionLibrary,
  groupProductionItems,
  hashtagCopyText,
  inDesktopApp,
  openProductionFolder,
  parseHashtags,
  setProductionOutputFolder,
  updateProductionItem,
  type ProductionLibrary,
} from '../lib/productionLibrary'
import './productionLibrary.css'

type Filter = 'semua' | 'belum' | 'sudah' | 'shopee' | 'sosmed'

const filters: { id: Filter; label: string }[] = [
  { id: 'semua', label: 'Semua' },
  { id: 'belum', label: 'Belum diposting' },
  { id: 'sudah', label: 'Sudah diposting' },
  { id: 'shopee', label: 'Shopee' },
  { id: 'sosmed', label: 'Sosmed' },
]

function matchesFilter(item: AffiliateRenderResult, filter: Filter) {
  if (filter === 'belum') return !item.posted
  if (filter === 'sudah') return Boolean(item.posted)
  if (filter === 'shopee') return (item.profileId ?? '').startsWith('shopee')
  if (filter === 'sosmed') return !(item.profileId ?? '').startsWith('shopee')
  return true
}

export function ProductionLibraryPage() {
  const [library, setLibrary] = useState<ProductionLibrary | null>(null)
  const [folderInput, setFolderInput] = useState('')
  const [moveExisting, setMoveExisting] = useState(true)
  const [filter, setFilter] = useState<Filter>('semua')
  const [search, setSearch] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const [editDescription, setEditDescription] = useState('')
  const [editHashtags, setEditHashtags] = useState('')
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
  const [confirmName, setConfirmName] = useState('')
  const [copied, setCopied] = useState('')

  const reload = useCallback(async () => {
    if (!inDesktopApp()) {
      setError('Halaman ini membaca folder hasil produksi dari aplikasi desktop Lemo Studio.')
      return
    }
    try {
      const data = await getProductionLibrary()
      setLibrary(data)
      setFolderInput(data.usingCustomFolder ? data.outputRoot : '')
      if (data.notice) setMessage(data.notice)
    } catch (cause) {
      setError(String(cause))
    }
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  const visibleItems = useMemo(() => {
    const query = search.trim().toLowerCase()
    return (library?.items ?? []).filter(
      (item) =>
        matchesFilter(item, filter) &&
        (!query ||
          (item.productName ?? '').toLowerCase().includes(query) ||
          (item.fileName ?? '').toLowerCase().includes(query)),
    )
  }, [library, filter, search])
  const groups = useMemo(() => groupProductionItems(visibleItems), [visibleItems])

  async function run(key: string, action: () => Promise<void>) {
    setBusy(key)
    setError('')
    try {
      await action()
    } catch (cause) {
      setError(String(cause))
    } finally {
      setBusy('')
    }
  }

  async function saveFolder() {
    await run('folder', async () => {
      const data = await setProductionOutputFolder(folderInput.trim(), moveExisting)
      setLibrary(data)
      setFolderInput(data.usingCustomFolder ? data.outputRoot : '')
      setMessage(
        data.notice ||
          (data.usingCustomFolder
            ? `Hasil produksi berikutnya disimpan ke ${data.outputRoot}.`
            : 'Hasil produksi kembali disimpan ke folder bawaan.'),
      )
    })
  }

  async function chooseFolder() {
    const picked = await pickFolder({
      title: 'Pilih folder hasil produksi',
      defaultPath: folderInput || library?.outputRoot,
    })
    if (picked) setFolderInput(picked)
  }

  async function copyText(key: string, text: string, label: string) {
    if (!text) {
      setError(`${label} masih kosong, edit dulu deskripsinya.`)
      return
    }
    try {
      await navigator.clipboard.writeText(text)
      setCopied(key)
      setMessage(`${label} tersalin, tinggal tempel pas posting.`)
      window.setTimeout(() => setCopied(''), 2000)
    } catch {
      setError('Clipboard tidak bisa diakses, salin manual dari teksnya ya.')
    }
  }

  function replaceItem(updated: AffiliateRenderResult) {
    setLibrary((current) =>
      current
        ? {
            ...current,
            items: current.items.map((item) =>
              item.outputDirectory === updated.outputDirectory ? updated : item,
            ),
          }
        : current,
    )
  }

  async function togglePosted(item: AffiliateRenderResult) {
    await run(`posted-${item.outputDirectory}`, async () => {
      const updated = await updateProductionItem(
        item.outputDirectory,
        item.description ?? '',
        item.hashtags ?? [],
        !item.posted,
      )
      replaceItem(updated)
    })
  }

  async function saveEdit(item: AffiliateRenderResult) {
    await run(`edit-${item.outputDirectory}`, async () => {
      const updated = await updateProductionItem(
        item.outputDirectory,
        editDescription,
        parseHashtags(editHashtags),
        Boolean(item.posted),
      )
      replaceItem(updated)
      setEditing(null)
      setMessage('Deskripsi dan hashtag tersimpan untuk video ini.')
    })
  }

  async function cleanup(item: AffiliateRenderResult) {
    await run(`cleanup-${item.outputDirectory}`, async () => {
      const result = await cleanupProductionRender(item.outputDirectory)
      setMessage(
        result.removedItems
          ? `Sisa render dibersihkan, ${formatBytes(result.freedBytes)} terbebas. Video dan deskripsi tetap aman.`
          : 'Sudah bersih, tidak ada sisa render. Video tetap aman.',
      )
      await reload()
    })
  }

  async function removeVideo(item: AffiliateRenderResult) {
    await run(`delete-${item.outputDirectory}`, async () => {
      await deleteProductionVideo(item.outputDirectory, confirmName)
      setConfirmDelete(null)
      setConfirmName('')
      setMessage(`Video ${item.fileName} terhapus.`)
      await reload()
    })
  }

  return (
    <div className="production-library">
      <header className="production-library-heading">
        <div>
          <h1>Hasil Produksi</h1>
          <p>
            Semua MP4 jadi terkumpul di sini, namanya sesuai produk dan platform,
            deskripsi serta hashtag-nya nempel per video.
          </p>
        </div>
        <button
          type="button"
          className="production-secondary"
          onClick={() => void run('open-root', () => openProductionFolder())}
        >
          <FolderOpen size={16} /> Buka folder hasil
        </button>
      </header>

      <section className="production-folder-card" aria-label="Pengaturan folder hasil produksi">
        <div className="production-folder-copy">
          <strong>Folder hasil produksi</strong>
          <span>
            Sekarang: <code>{library?.outputRoot ?? 'memuat…'}</code>
            {library && !library.usingCustomFolder ? ' (bawaan)' : ''}
          </span>
          <span>
            Pola nama otomatis:{' '}
            <code>produk-platform-durasi-tanggal-jam.mp4</code> contoh{' '}
            <code>habotest-ht123-facebook-reels-27dtk-20261221-1802.mp4</code>
          </span>
          {library && library.legacyCount > 0 && (
            <span className="production-legacy">
              {library.legacyCount} video ({formatBytes(library.legacyBytes)}) masih di
              folder lama, centang pindahkan lalu simpan untuk memindahkannya.
            </span>
          )}
        </div>
        <div className="production-folder-form">
          <input
            value={folderInput}
            onChange={(event) => setFolderInput(event.target.value)}
            placeholder={'F:\\Lemo Hasil Produksi'}
            aria-label="Folder hasil produksi"
          />
          <button type="button" className="production-secondary" onClick={() => void chooseFolder()}>
            Pilih folder…
          </button>
          <button
            type="button"
            className="production-primary"
            disabled={busy === 'folder'}
            onClick={() => void saveFolder()}
          >
            Simpan
          </button>
          <label className="production-move-check">
            <input
              type="checkbox"
              checked={moveExisting}
              onChange={(event) => setMoveExisting(event.target.checked)}
            />
            Pindahkan hasil lama ke folder ini
          </label>
          <small>Kosongkan lalu Simpan untuk kembali ke folder bawaan.</small>
        </div>
      </section>

      <div className="production-toolbar">
        <div className="production-filters" role="group" aria-label="Filter hasil produksi">
          {filters.map((entry) => (
            <button
              key={entry.id}
              type="button"
              className={filter === entry.id ? 'active' : ''}
              onClick={() => setFilter(entry.id)}
            >
              {entry.label}
            </button>
          ))}
        </div>
        <input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Cari nama produk / file…"
          aria-label="Cari hasil produksi"
        />
      </div>

      {message && <p className="production-message">{message}</p>}
      {error && <p className="production-error">{error}</p>}

      {!library && !error && <p className="production-empty">Memuat hasil produksi…</p>}
      {library && groups.length === 0 && (
        <div className="production-empty">
          <Clapperboard size={28} />
          <strong>Belum ada video di sini</strong>
          <span>Render video afiliasi dulu, hasilnya muncul di halaman ini.</span>
        </div>
      )}

      {groups.map((group) => (
        <section className="production-group" key={group.projectId}>
          <h2>{group.productName}</h2>
          <div className="production-cards">
            {group.items.map((item) => {
              const isEditing = editing === item.outputDirectory
              const isConfirming = confirmDelete === item.outputDirectory
              return (
                <article className="production-card" key={item.outputDirectory}>
                  <div className="production-thumb">
                    {item.thumbnailPath && inDesktopApp() ? (
                      <img src={convertFileSrc(item.thumbnailPath)} alt="" />
                    ) : (
                      <span className="production-thumb-fallback">
                        <Play size={26} />
                      </span>
                    )}
                    <span className="production-platform">
                      {item.profileLabel || item.profileId || 'Video'}
                    </span>
                    <span className="production-duration">
                      {Math.round(item.durationSeconds)} dtk
                    </span>
                  </div>
                  <div className="production-card-body">
                    <code className="production-file-name">{item.fileName}</code>
                    <span className="production-meta">
                      Dibuat {formatCreatedAt(item.createdAt)} · {item.width}×{item.height} ·{' '}
                      {formatBytes(item.sizeBytes ?? 0)}
                    </span>
                    <button
                      type="button"
                      className={`production-status ${item.posted ? 'posted' : 'pending'}`}
                      disabled={busy === `posted-${item.outputDirectory}`}
                      onClick={() => void togglePosted(item)}
                      title="Klik untuk ganti status posting"
                    >
                      {item.posted ? 'SUDAH DIPOSTING' : 'BELUM DIPOSTING'}
                    </button>

                    <div className="production-copy">
                      <span className="production-copy-label">
                        Deskripsi &amp; hashtag
                        {item.descriptionSource === 'brief-script-ai'
                          ? ' · dari brief & script AI awal'
                          : item.descriptionSource === 'edit-sendiri'
                            ? ' · edit sendiri'
                            : item.description
                              ? ' · dari brief awal'
                              : ''}
                      </span>
                      {isEditing ? (
                        <>
                          <textarea
                            value={editDescription}
                            onChange={(event) => setEditDescription(event.target.value)}
                            rows={4}
                            aria-label="Edit deskripsi"
                          />
                          <input
                            value={editHashtags}
                            onChange={(event) => setEditHashtags(event.target.value)}
                            placeholder="#hashtag #produk"
                            aria-label="Edit hashtag"
                          />
                          <div className="production-actions">
                            <button
                              type="button"
                              className="production-primary"
                              onClick={() => void saveEdit(item)}
                            >
                              Simpan
                            </button>
                            <button
                              type="button"
                              className="production-secondary"
                              onClick={() => setEditing(null)}
                            >
                              Batal
                            </button>
                          </div>
                        </>
                      ) : (
                        <>
                          <p>{item.description || 'Deskripsi belum ada, klik Edit deskripsi.'}</p>
                          {(item.hashtags ?? []).length > 0 && (
                            <p className="production-hashtags">
                              {(item.hashtags ?? []).join(' ')}
                            </p>
                          )}
                          <div className="production-actions">
                            <button
                              type="button"
                              onClick={() =>
                                void copyText(
                                  `desc-${item.outputDirectory}`,
                                  descriptionCopyText(item),
                                  'Deskripsi',
                                )
                              }
                            >
                              {copied === `desc-${item.outputDirectory}` ? (
                                <Check size={14} />
                              ) : (
                                <Copy size={14} />
                              )}{' '}
                              Salin deskripsi
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void copyText(
                                  `tag-${item.outputDirectory}`,
                                  hashtagCopyText(item),
                                  'Hashtag',
                                )
                              }
                            >
                              <Copy size={14} /> Salin hashtag
                            </button>
                            <button
                              type="button"
                              className="production-copy-all"
                              onClick={() =>
                                void copyText(
                                  `all-${item.outputDirectory}`,
                                  fullCopyText(item),
                                  'Deskripsi + hashtag',
                                )
                              }
                            >
                              Salin semua
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditing(item.outputDirectory)
                                setEditDescription(item.description ?? '')
                                setEditHashtags((item.hashtags ?? []).join(' '))
                              }}
                            >
                              <Pencil size={14} /> Edit deskripsi
                            </button>
                          </div>
                        </>
                      )}
                    </div>

                    <div className="production-actions production-file-actions">
                      <button
                        type="button"
                        onClick={() =>
                          void run(`open-${item.outputDirectory}`, () =>
                            openProductionFolder(item.outputDirectory),
                          )
                        }
                      >
                        <FolderOpen size={14} /> Buka folder
                      </button>
                      <button
                        type="button"
                        className="production-cleanup"
                        disabled={busy === `cleanup-${item.outputDirectory}`}
                        onClick={() => void cleanup(item)}
                        title="Hapus assets, index.html, render.json. Video tetap aman."
                      >
                        <Eraser size={14} /> Bersihkan sisa render
                      </button>
                      <button
                        type="button"
                        className="production-delete"
                        onClick={() => {
                          setConfirmDelete(item.outputDirectory)
                          setConfirmName('')
                        }}
                      >
                        <Trash2 size={14} /> Hapus video…
                      </button>
                    </div>

                    {isConfirming && (
                      <div className="production-confirm">
                        <span>
                          Ini menghapus MP4-nya juga. Ketik nama file persis untuk
                          konfirmasi: <code>{item.fileName}</code>
                        </span>
                        <input
                          value={confirmName}
                          onChange={(event) => setConfirmName(event.target.value)}
                          aria-label="Ketik nama file untuk konfirmasi hapus"
                        />
                        <div className="production-actions">
                          <button
                            type="button"
                            className="production-delete-solid"
                            disabled={confirmName.trim() !== item.fileName}
                            onClick={() => void removeVideo(item)}
                          >
                            Hapus video ini
                          </button>
                          <button
                            type="button"
                            className="production-secondary"
                            onClick={() => setConfirmDelete(null)}
                          >
                            Batal
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </article>
              )
            })}
          </div>
        </section>
      ))}

      <p className="production-note">
        <strong>Bersihkan sisa render</strong> hanya menghapus salinan foto/audio,
        index.html, dan render.json — video dan deskripsi tetap aman.{' '}
        <strong>Hapus video</strong> menghapus MP4-nya juga dan wajib konfirmasi
        nama file.
      </p>
    </div>
  )
}
