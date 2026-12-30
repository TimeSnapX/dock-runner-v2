import { NavLink, Navigate, Route, Routes, Link, useParams } from 'react-router-dom'
import { MudMapDetailPage } from '../features/mudmaps/MudMapDetailPage'
import { MudMapEditPage } from '../features/mudmaps/MudMapEditPage'
import { MudMapsPage } from '../features/mudmaps/MudMapsPage'
import { RunDetailPage } from '../features/runs/RunDetailPage'
import { RunsPage } from '../features/runs/RunsPage'
import { SettingsPage } from '../features/settings/SettingsPage'
import { ShiftPage } from '../features/shift/ShiftPage'
import { NewStopPage } from '../features/stops/NewStopPage'
import { StopDetailPage } from '../features/stops/StopDetailPage'
import { StopsPage } from '../features/stops/StopsPage'
import { AppProvider, useApp } from './AppContext'

const TABS = [
  { to: '/', label: 'Stops', icon: '📷', end: true },
  { to: '/mudmaps', label: 'Mud Maps', icon: '🗺️', end: false },
  { to: '/runs', label: 'Runs', icon: '📋', end: false },
  { to: '/shift', label: 'Shift', icon: '✅', end: false },
]

function RedirectToPlace() {
  const { id = '' } = useParams()
  return <Navigate to={'/mudmaps/' + id} replace />
}

function EndOfShiftBanner() {
  const { endOfShiftPrompt, dismissPrompt } = useApp()
  if (!endOfShiftPrompt) return null
  return (
    <div className="banner" role="alert" data-testid="eos-banner">
      <div>
        <b>End of shift checks</b>
        <div className="small">Charge the electric pallet jacks, remove all pallets from the truck, and park suitably at the depot.</div>
      </div>
      <div className="banner__actions">
        <Link to="/shift" className="btn btn--small btn--primary" onClick={dismissPrompt}>
          Open checklist
        </Link>
        <button type="button" className="btn btn--small" onClick={dismissPrompt}>
          Later
        </button>
      </div>
    </div>
  )
}

function Shell() {
  const { ready, error } = useApp()
  if (!ready) return <div className="page"><p className="muted">Loading…</p></div>
  return (
    <div className="app">
      <div className="topbar">
        <span className="topbar__brand">🚚 Dock Runner V2</span>
        <NavLink to="/settings" className="icon-btn" aria-label="Settings">
          ⚙️
        </NavLink>
      </div>
      {error && <p className="notice notice--warn">Storage problem: {error}</p>}
      <EndOfShiftBanner />
      <main className="main">
        <Routes>
          <Route path="/" element={<StopsPage />} />
          <Route path="/stops/new" element={<NewStopPage />} />
          <Route path="/stops/:id" element={<StopDetailPage />} />
          <Route path="/mudmaps" element={<MudMapsPage />} />
          <Route path="/mudmaps/new" element={<MudMapEditPage />} />
          <Route path="/mudmaps/:id" element={<MudMapDetailPage />} />
          <Route path="/mudmaps/:id/edit" element={<RedirectToPlace />} />
          <Route path="/runs" element={<RunsPage />} />
          <Route path="/runs/:id" element={<RunDetailPage />} />
          <Route path="/shift" element={<ShiftPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      <nav className="tabbar" aria-label="Main">
        {TABS.map((t) => (
          <NavLink key={t.to} to={t.to} end={t.end} className={({ isActive }) => `tab ${isActive ? 'tab--on' : ''}`}>
            <span className="tab__icon" aria-hidden="true">
              {t.icon}
            </span>
            <span>{t.label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  )
}

export function App() {
  return (
    <AppProvider>
      <Shell />
    </AppProvider>
  )
}
