import { HashRouter, Route, Routes } from 'react-router-dom'
import { ProjectProvider } from './context/ProjectContext'
import { AppLayout } from './components/AppLayout'
import { DashboardPage } from './pages/DashboardPage'
import { AffiliateWorkflowPage } from './pages/AffiliateWorkflowPage'
import { LibraryPage } from './pages/LibraryPage'
import { MotionGraphicsPage } from './pages/MotionGraphicsPage'
import { ProductionSpecificationPage } from './pages/ProductionSpecificationPage'
import { NewProjectPage } from './pages/NewProjectPage'
import { ProductionPage } from './pages/ProductionPage'
import { ProjectsPage } from './pages/ProjectsPage'
import { SettingsPage } from './pages/SettingsPage'
import { CaptionsPage } from './pages/CaptionsPage'
import { AudioPage } from './pages/AudioPage'
import { ClipperPage, ViralMomentPage } from './pages/ClipperPage'
import { SkillsPage } from './pages/SkillsPage'
import { JoinClipsPage } from './pages/JoinClipsPage'
import { PreProductionPage } from './pages/PreProductionPage'
import { VideoModesPage } from './pages/VideoModesPage'
import { DownloaderPage } from './pages/DownloaderPage'
import { ConverterPage } from './pages/ConverterPage'
import { ProductionLibraryPage } from './pages/ProductionLibraryPage'
import { VideoEditorPage } from './pages/VideoEditorPage'
import { OneSheetPage } from './pages/OneSheetPage'
import './App.css'

function App() {
  return (
    <ProjectProvider>
      <HashRouter>
        <Routes>
          <Route element={<AppLayout />}>
            <Route index element={<DashboardPage />} />
            <Route path="projects/new" element={<NewProjectPage />} />
            <Route path="projects" element={<ProjectsPage />} />
            <Route
              path="projects/:projectId/specification"
              element={<ProductionSpecificationPage />}
            />
            <Route
              path="production/documentary"
              element={<ProductionPage kind="documentary" />}
            />
            <Route
              path="production/affiliate"
              element={<ProductionPage kind="affiliate" />}
            />
            <Route path="production/affiliate/new" element={<AffiliateWorkflowPage key="new-affiliate" />} />
            <Route path="production/affiliate/:projectId" element={<AffiliateWorkflowPage key="affiliate-project" />} />
            <Route path="production/motion-graphics" element={<MotionGraphicsPage />} />
            <Route
              path="production/specification"
              element={<ProductionSpecificationPage />}
            />
            <Route path="captions" element={<CaptionsPage />} />
            <Route path="audio" element={<AudioPage />} />
            <Route path="clipper" element={<ClipperPage />} />
            <Route path="cari-momen-viral" element={<ViralMomentPage />} />
            <Route path="skills" element={<SkillsPage />} />
            <Route path="sambung-klip" element={<JoinClipsPage />} />
            <Route path="pra-produksi" element={<PreProductionPage />} />
            <Route path="pra-produksi/mode-video" element={<VideoModesPage />} />
            <Route path="unduh-file" element={<DownloaderPage />} />
            <Route path="konverter" element={<ConverterPage />} />
            <Route path="hasil-produksi" element={<ProductionLibraryPage />} />
            <Route path="potong-video" element={<VideoEditorPage />} />
            <Route path="kerja-satu-lembar" element={<OneSheetPage />} />
            <Route path="styles" element={<LibraryPage />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="*" element={<DashboardPage />} />
          </Route>
        </Routes>
      </HashRouter>
    </ProjectProvider>
  )
}

export default App
