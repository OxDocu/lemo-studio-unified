import {
  BadgePercent,
  AudioLines,
  Captions,
  Scissors,
  BookOpen,
  Clapperboard,
  ClipboardCheck,
  CircleHelp,
  CirclePlus,
  FolderOpen,
  LayoutDashboard,
  Layers,
  ListChecks,
  Film,
  Download,
  RefreshCcw,
  Sparkles,
  Palette,
  Settings2,
  SwatchBook,
} from 'lucide-react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import type { LucideIcon } from 'lucide-react'
import { useUiMode } from '../lib/uiMode'

const navigation: {
  label: string
  items: { label: string; to: string; icon: LucideIcon }[]
}[] = [
  {
    label: 'WORKSPACE',
    items: [
      { label: 'Dashboard', to: '/', icon: LayoutDashboard },
      { label: 'New project', to: '/projects/new', icon: CirclePlus },
    ],
  },
  {
    label: 'PRODUCTION',
    items: [
      { label: 'Documentary', to: '/production/documentary', icon: Clapperboard },
      { label: 'Affiliate video', to: '/production/affiliate', icon: BadgePercent },
      { label: '2D motion graphics', to: '/production/specification', icon: Sparkles },
      { label: 'Motion graphics engine', to: '/production/motion-graphics', icon: ClipboardCheck },
      { label: 'Teks Otomatis', to: '/captions', icon: Captions },
      { label: 'Bersihkan Audio', to: '/audio', icon: AudioLines },
      { label: 'Clipper', to: '/clipper', icon: Scissors },
      { label: 'Cari Momen Viral', to: '/cari-momen-viral', icon: Sparkles },
      { label: 'Skills', to: '/skills', icon: BookOpen },
      { label: 'Sambung Klip', to: '/sambung-klip', icon: Film },
      { label: 'Edit Video', to: '/potong-video', icon: Scissors },
      { label: 'Kerja Satu Lembar', to: '/kerja-satu-lembar', icon: Layers },
      { label: 'Pra-Produksi', to: '/pra-produksi', icon: ListChecks },
      { label: 'Mode Video Saya', to: '/pra-produksi/mode-video', icon: Palette },
      { label: 'Unduh File', to: '/unduh-file', icon: Download },
      { label: 'Konverter', to: '/konverter', icon: RefreshCcw },
      { label: 'Hasil Produksi', to: '/hasil-produksi', icon: Clapperboard },
      { label: 'My projects', to: '/projects', icon: FolderOpen },
    ],
  },
  {
    label: 'LIBRARY',
    items: [{ label: 'Style library', to: '/styles', icon: SwatchBook }],
  },
]

const simpleGroups: {
  label: string
  items: { label: string; to: string; icon: LucideIcon }[]
}[] = [
  {
    label: 'MENU',
    items: [
      { label: 'Beranda', to: '/', icon: LayoutDashboard },
      { label: 'Bikin Video Afiliasi', to: '/production/affiliate', icon: BadgePercent },
      { label: 'Sambung Klip', to: '/sambung-klip', icon: Film },
      { label: 'Kerja Satu Lembar', to: '/kerja-satu-lembar', icon: Layers },
      { label: 'Edit Video', to: '/potong-video', icon: Scissors },
      { label: 'Clipper', to: '/clipper', icon: Scissors },
      { label: 'Cari Momen Viral', to: '/cari-momen-viral', icon: Sparkles },
      { label: 'Teks Otomatis', to: '/captions', icon: Captions },
      { label: 'Bersihkan Audio', to: '/audio', icon: AudioLines },
      { label: 'Hasil Produksi', to: '/hasil-produksi', icon: Clapperboard },
      { label: 'Proyek Saya', to: '/projects', icon: FolderOpen },
    ],
  },
  {
    label: 'PRA-PRODUKSI',
    items: [
      { label: 'Pra-Produksi', to: '/pra-produksi', icon: ListChecks },
      { label: 'Mode Video Saya', to: '/pra-produksi/mode-video', icon: Palette },
      { label: 'Unduh File', to: '/unduh-file', icon: Download },
      { label: 'Konverter', to: '/konverter', icon: RefreshCcw },
    ],
  },
]

const pageNames: Record<string, string> = {
  '/': 'Dashboard',
  '/projects/new': 'New project',
  '/projects': 'My projects',
  '/production/documentary': 'Documentary production',
  '/production/affiliate': 'Affiliate video production',
  '/production/motion-graphics': 'Motion graphics engine',
  '/production/specification': 'Production specification',
  '/captions': 'Teks Otomatis',
  '/audio': 'Bersihkan Audio',
  '/clipper': 'Clipper',
  '/cari-momen-viral': 'Cari Momen Viral',
  '/skills': 'Skills',
  '/styles': 'Style library',
  '/sambung-klip': 'Sambung Klip',
  '/pra-produksi': 'Pra-Produksi',
  '/pra-produksi/mode-video': 'Mode Video Saya',
  '/unduh-file': 'Unduh File',
  '/konverter': 'Konverter',
  '/hasil-produksi': 'Hasil Produksi',
  '/potong-video': 'Edit Video',
  '/kerja-satu-lembar': 'Kerja Satu Lembar',
  '/settings': 'Settings & AI providers',
}

export function AppLayout() {
  const [uiMode, setUiMode] = useUiMode()
  const { pathname } = useLocation()
  const pageName = pathname.startsWith('/projects/') && pathname.endsWith('/specification')
    ? 'Production specification'
    : pageNames[pathname] ?? 'Dashboard'

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <NavLink className="brand" to="/" aria-label="Lemo Studio dashboard">
          <span className="brand-mark" aria-hidden="true">
            <span />
            <span />
            <span />
            <span />
          </span>
          <span className="brand-wordmark">
            <strong>lemo</strong>
            <span>STUDIO</span>
          </span>
        </NavLink>

        <div className="workspace-switcher">
          <span className="workspace-avatar">L</span>
          <span className="workspace-copy">
            <span>Workspace</span>
            <strong>Personal studio</strong>
          </span>
          <span className="workspace-chevron" aria-hidden="true">⌄</span>
        </div>

        <nav className="sidebar-navigation" aria-label="Main navigation">
          {uiMode === 'simple' ? (
            simpleGroups.map((group) => (
              <div className="nav-group" key={group.label}>
                <span className="nav-group-label">{group.label}</span>
                {group.items.map(({ label, to, icon: Icon }) => (
                  <NavLink
                    className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}
                    end={to === '/' || to === '/projects' || to === '/pra-produksi'}
                    key={to}
                    to={to}
                  >
                    <Icon size={17} strokeWidth={1.8} aria-hidden="true" />
                    <span>{label}</span>
                  </NavLink>
                ))}
              </div>
            ))
          ) : (
            navigation.map((group) => (
              <div className="nav-group" key={group.label}>
                <span className="nav-group-label">{group.label}</span>
                {group.items.map(({ label, to, icon: Icon }) => (
                  <NavLink
                    className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}
                    end={to === '/' || to === '/projects' || to === '/pra-produksi'}
                    key={to}
                    to={to}
                  >
                    <Icon size={17} strokeWidth={1.8} aria-hidden="true" />
                    <span>{label}</span>
                    {to === '/projects/new' && (
                      <span className="nav-shortcut" aria-hidden="true">N</span>
                    )}
                  </NavLink>
                ))}
              </div>
            ))
          )}
        </nav>

        <div className="sidebar-spacer" />
        <div className="sidebar-note">
          <span className="sidebar-note-icon"><CircleHelp size={17} /></span>
          <span>
            <strong>Made for your next story</strong>
            <small>A calm space to create.</small>
          </span>
        </div>
        <div className="ui-mode-toggle" role="group" aria-label="Mode tampilan">
          <button
            type="button"
            className={uiMode === 'simple' ? 'active' : ''}
            onClick={() => setUiMode('simple')}
          >
            Mode sederhana
          </button>
          <button
            type="button"
            className={uiMode === 'advanced' ? 'active' : ''}
            onClick={() => setUiMode('advanced')}
          >
            Mode lanjutan
          </button>
        </div>
        <NavLink className={({ isActive }) => `nav-link settings-link${isActive ? ' active' : ''}`} to="/settings">
          <Settings2 size={17} strokeWidth={1.8} aria-hidden="true" />
          <span>{uiMode === 'simple' ? 'Pengaturan' : 'Settings & AI providers'}</span>
        </NavLink>
        <div className="sidebar-footer">
          <span className="connection-dot" />
          <span>Local workspace</span>
          <span className="version-label">v0.1.0</span>
        </div>
      </aside>

      <main className="main-panel">
        <header className="topbar">
          <div className="breadcrumb">
            <span>LEMO STUDIO</span>
            <span className="breadcrumb-divider">/</span>
            <strong>{pageName}</strong>
          </div>
          <div className="topbar-right">
            <span className="foundation-status">
              <span className="status-dot" />
              Foundation build
            </span>
            <span className="user-avatar" aria-label="Personal workspace">L</span>
          </div>
        </header>
        <div className="page-content">
          <Outlet />
        </div>
      </main>
    </div>
  )
}
