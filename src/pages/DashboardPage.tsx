import {
  ArrowRight,
  AudioLines,
  Captions,
  Scissors,
  ArrowUpRight,
  BadgePercent,
  Clapperboard,
  FolderOpen,
  Plus,
  Sparkles,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { ProjectList } from '../components/ProjectList'
import { StatusNotice } from '../components/StatusNotice'
import { useProjects } from '../context/useProjects'
import { useUiMode } from '../lib/uiMode'

export function DashboardPage() {
  const { projects, loading, error, refresh } = useProjects()
  const [uiMode] = useUiMode()

  if (uiMode === 'simple') {
    return (
      <div className="dashboard-page simple-home">
        <section className="simple-welcome">
          <span className="welcome-label"><Sparkles size={14} /> LEMO STUDIO</span>
          <h1>Mau bikin apa hari ini?</h1>
          <p>Pilih satu alur di bawah. Sisanya biar app yang urus, langkahnya berurutan.</p>
        </section>
        <div className="simple-flow-grid">
          <Link className="simple-flow-card" to="/production/affiliate">
            <span className="simple-flow-icon"><BadgePercent size={26} /></span>
            <strong>Bikin Video Afiliasi</strong>
            <span>Dari foto produk jadi video siap posting.</span>
            <span className="simple-flow-cta">Mulai <ArrowRight size={15} /></span>
          </Link>
          <Link className="simple-flow-card" to="/clipper">
            <span className="simple-flow-icon"><Scissors size={26} /></span>
            <strong>Clipper</strong>
            <span>Bahan campaign jadi klip Hook, Isi, dan CTA siap posting.</span>
            <span className="simple-flow-cta">Mulai <ArrowRight size={15} /></span>
          </Link>
          <div className="simple-flow-card simple-flow-card-split">
            <span className="simple-flow-icon"><Captions size={26} /></span>
            <strong>Teks Otomatis &amp; Bersihkan Audio</strong>
            <span>Caption karaoke, animasi teks, dan suara bersih buat videomu.</span>
            <span className="simple-flow-actions">
              <Link className="button button-primary" to="/captions">Teks Otomatis</Link>
              <Link className="button" to="/audio"><AudioLines size={15} /> Bersihkan Audio</Link>
            </span>
          </div>
        </div>
        <div className="simple-flow-actions" style={{ marginTop: 14, flexWrap: 'wrap' }}>
          <Link className="button" to="/cari-momen-viral">Cari Momen Viral</Link>
          <Link className="button" to="/pra-produksi">Pra-Produksi</Link>
          <Link className="button" to="/sambung-klip">Sambung Klip + Transisi</Link>
          <Link className="button" to="/unduh-file">Unduh File</Link>
          <Link className="button" to="/konverter">Konverter</Link>
        </div>
        <section className="dashboard-section recent-section">
          <div className="section-heading">
            <div>
              <span className="eyebrow">PROYEK SAYA</span>
              <h2>Lanjut yang kemarin.</h2>
            </div>
            <Link className="text-link muted-link" to="/projects">
              Lihat semua <ArrowRight size={15} />
            </Link>
          </div>
          <div className="recent-projects-panel">
            {loading ? (
              <div className="loading-state"><span className="loading-spinner" /> Memuat proyek…</div>
            ) : error ? (
              <div className="unavailable-state">Daftar proyek belum bisa dimuat.</div>
            ) : projects.length === 0 ? (
              <div className="unavailable-state">Belum ada proyek. Mulai dari salah satu kartu di atas ya.</div>
            ) : (
              <ProjectList projects={projects.slice(0, 3)} />
            )}
          </div>
        </section>
      </div>
    )
  }

  return (
    <div className="dashboard-page">
      <section className="welcome-strip">
        <div>
          <span className="welcome-label"><Sparkles size={14} /> YOUR CREATIVE WORKSPACE</span>
          <h1>Good ideas deserve<br /><span>a place to begin.</span></h1>
          <p>Bring your next film idea into focus, one project at a time.</p>
          <Link className="button button-primary" to="/projects/new">
            <Plus size={16} /> Start a new project
          </Link>
        </div>
        <div className="hero-art" aria-hidden="true">
          <div className="hero-art-sun" />
          <div className="hero-art-ridge ridge-back" />
          <div className="hero-art-ridge ridge-front" />
          <div className="hero-art-frame">
            <span className="frame-index">FRAME NO. 001</span>
            <span className="frame-caption">A story<br />takes shape.</span>
            <span className="frame-line" />
            <span className="frame-meta">LEMO STUDIO — 2026</span>
          </div>
          <span className="hero-art-orbit orbit-one" />
          <span className="hero-art-orbit orbit-two" />
        </div>
        <span className="hero-index">01 <span>/ 03</span></span>
      </section>

      <div className="dashboard-stats">
        <div className="stat-card">
          <span className="stat-icon"><FolderOpen size={17} /></span>
          <div><span>YOUR PROJECTS</span><strong>{loading || error ? '—' : projects.length.toString().padStart(2, '0')}</strong></div>
          <small>Saved to this device</small>
        </div>
        <div className="stat-card">
          <span className="stat-icon warm"><Clapperboard size={17} /></span>
          <div><span>PRODUCTION MODULES</span><strong>02</strong></div>
          <small>In active development</small>
        </div>
        <div className="stat-card">
          <span className="stat-icon violet"><Sparkles size={17} /></span>
          <div><span>AI PROVIDERS</span><strong>—</strong></div>
          <small>Not connected</small>
        </div>
      </div>

      {error && <StatusNotice message={error} onRetry={() => void refresh()} />}

      <section className="dashboard-section">
        <div className="section-heading">
          <div>
            <span className="eyebrow">YOUR WORKSPACE</span>
            <h2>Production, at your pace.</h2>
          </div>
          <Link className="text-link muted-link" to="/projects">
            View all projects <ArrowRight size={15} />
          </Link>
        </div>
        <div className="production-cards">
          <Link className="production-card documentary-card" to="/production/documentary">
            <span className="production-card-icon"><Clapperboard size={18} /></span>
            <span className="production-card-copy">
              <small>STORY-LED FILMMAKING</small>
              <strong>Documentary<br />production</strong>
              <span>Shape a real-world story into a film.</span>
            </span>
            <span className="production-card-bottom">
              <span className="development-tag"><span /> In development</span>
              <ArrowUpRight size={16} />
            </span>
          </Link>
          <Link className="production-card affiliate-card" to="/production/affiliate">
            <span className="production-card-icon"><BadgePercent size={18} /></span>
            <span className="production-card-copy">
              <small>PRODUCT STORYTELLING</small>
              <strong>Affiliate video<br />production</strong>
              <span>Plan thoughtful, story-first product videos.</span>
            </span>
            <span className="production-card-bottom">
              <span className="development-tag"><span /> In development</span>
              <ArrowUpRight size={16} />
            </span>
          </Link>
        </div>
      </section>

      <section className="dashboard-section recent-section">
        <div className="section-heading">
          <div>
            <span className="eyebrow">RECENT ACTIVITY</span>
            <h2>Pick up where you left off.</h2>
          </div>
          <Link className="text-link muted-link" to="/projects">
            My projects <ArrowRight size={15} />
          </Link>
        </div>
        <div className="recent-projects-panel">
          {loading ? (
            <div className="loading-state"><span className="loading-spinner" /> Loading your projects…</div>
          ) : error ? (
            <div className="unavailable-state">Project list is unavailable until local storage connects.</div>
          ) : (
            <ProjectList projects={projects.slice(0, 3)} />
          )}
        </div>
      </section>
    </div>
  )
}
