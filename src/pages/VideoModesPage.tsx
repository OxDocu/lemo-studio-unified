import { useState } from 'react'
import { PageHeading } from '../components/PageHeading'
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
      <PageHeading
        eyebrow="PRA-PRODUKSI"
        title="Mode Video Saya"
        description="Siapkan gaya visual videomu sebelum produksi: 21 mode bawaan plus mode custom buatanmu sendiri, semua komponennya bisa diedit. Di storyboard tinggal pilih, tanpa editor panjang."
      />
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
