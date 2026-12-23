import { Component, type ReactNode } from 'react'

type State = { error: Error | null }

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error) {
    console.error('Lemo Studio crash:', error)
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: '#111', color: '#f5f5f5', fontFamily: 'system-ui, sans-serif', padding: 24 }}>
        <div style={{ maxWidth: 520 }}>
          <h1 style={{ fontSize: 22, margin: '0 0 8px' }}>Lemo Studio berhenti di tengah jalan</h1>
          <p style={{ color: '#bbb', lineHeight: 1.5 }}>
            Ada error saat membuka halaman ini. Klik Muat ulang, kalau masih sama kirim pesan error di bawah ini.
          </p>
          <pre style={{ whiteSpace: 'pre-wrap', background: '#1d1d1d', border: '1px solid #333', borderRadius: 8, padding: 12, fontSize: 12 }}>
            {String(this.state.error.message || this.state.error)}
          </pre>
          <button
            onClick={() => window.location.reload()}
            style={{ marginTop: 12, padding: '10px 18px', borderRadius: 8, border: 0, background: '#f59e0b', color: '#111', fontWeight: 700, cursor: 'pointer' }}
          >
            Muat ulang
          </button>
        </div>
      </div>
    )
  }
}
