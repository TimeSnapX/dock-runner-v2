import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useApp } from '../../app/AppContext'
import { searchMudMaps } from '../../domain/mudMap'
import { Badge, Empty, PageHeader } from '../../ui/components'

export function MudMapsPage() {
  const { mudMaps } = useApp()
  const [q, setQ] = useState('')
  const results = useMemo(() => searchMudMaps(mudMaps, q), [mudMaps, q])
  return (
    <div className="page">
      <PageHeader title="Mud Maps" subtitle="Driver route notes for each location" />
      <Link to="/mudmaps/new" className="btn btn--primary btn--big">
        ＋ New mud map
      </Link>
      <input
        type="search"
        className="search"
        placeholder="Search name, suburb, dock, hazards…"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        aria-label="Search mud maps"
      />
      {results.length === 0 ? (
        <Empty>{mudMaps.length === 0 ? 'No mud maps yet.' : 'No mud maps match your search.'}</Empty>
      ) : (
        <ul className="list">
          {results.map((m) => (
            <li key={m.id}>
              <Link to={`/mudmaps/${m.id}`} className="card">
                <div className="card__title">
                  {m.name} {m.sample && <Badge>Sample</Badge>}
                </div>
                <div className="muted small">{[m.suburb, m.address].filter(Boolean).join(' · ')}</div>
                {(m.access || m.dock || m.hazards) && (
                  <div className="small clamp">{[m.access, m.dock, m.hazards].filter(Boolean).join(' · ')}</div>
                )}
                <div className="badges">
                  {m.lat !== null && m.lng !== null && <Badge tone="info">📌 Pinned</Badge>}
                  {m.photoIds.length > 0 && <Badge>{m.photoIds.length} photo{m.photoIds.length === 1 ? '' : 's'}</Badge>}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
