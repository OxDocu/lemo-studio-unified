import { Layers3, Palette, Sparkles } from 'lucide-react'

export function LibraryPage() {
  return (
    <div className="library-page">
      <section className="development-panel">
        <span className="development-panel-icon"><Palette size={22} /></span>
        <span className="development-tag large"><span /> IN DEVELOPMENT</span>
        <h2>A library for visual ideas.</h2>
        <p>Style references and creative direction tools are being considered for a future release. Nothing here is generating images or film.</p>
        <div className="planned-features">
          <span><Layers3 size={15} /> Personal visual references</span>
          <span><Sparkles size={15} /> Curated creative directions</span>
        </div>
        <span className="not-available-note">Preview only — style tools are not available yet.</span>
      </section>
    </div>
  )
}
