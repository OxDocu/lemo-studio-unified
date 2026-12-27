import { useState } from 'react'
import VideoModeGallery from '../components/VideoModeGallery'
import type { CustomMotionModeDef } from '../lib/customVideoModes'

/**
 * Mode Video Saya — halaman pengelolaan mode video di grup Pra-Produksi,
 * terpisah dari alur produksi storyboard. Di storyboard galerinya ringkas
 * (pilih saja); bikin/edit/duplikat/hapus mode custom dilakukan di sini.
 * Pustaka mode custom tetap localStorage yang sama, jadi mode lama tidak
 * hilang dan snapshot di proyek tetap jalan.
 */
export function VideoModesPage() {
  const [selectedMode, setSelectedMode] = useState('classic')
  const [, setSelectedCustom] = useState<CustomMotionModeDef | null>(null)

  return (
    <div className="video-modes-page">
      <VideoModeGallery
        onChange={(modeId, customDef) => {
          setSelectedMode(modeId)
          setSelectedCustom(customDef ?? null)
        }}
        value={selectedMode}
        variant="manage"
      />
    </div>
  )
}
