import { Link } from 'react-router-dom'
import { useApp, usePhotoUrl } from '../../app/AppContext'
import { formatDistance } from '../../domain/geo'
import { placeDistance } from '../../domain/places'
import { Badge, Empty, PageHeader } from '../../ui/components'
import { PlaceBadges, PlaceFilters } from './PlaceFilters'
import { usePlaceBrowse } from './usePlaceBrowse'

function Cover({ id }: { id: string }) {
  const url = usePhotoUrl(id)
  return url ? <img className="thumb" src={url} alt="" /> : null
}

export function MudMapsPage() {
  const { mudMaps } = useApp()
  const b = usePlaceBrowse(true)
  const results = b.results
  return (
    <div className="page">
      <PageHeader title="Mud Maps" subtitle={mudMaps.length + ' places · driver route notes for each location'} />
      <Link to="/mudmaps/new" className="btn btn--primary btn--big">
        ＋ New mud map
      </Link>
      <PlaceFilters state={b.state} onChange={b.setState} onNearest={() => void b.nearest()} locating={b.locating} error={b.error} />
      <div className="small muted" data-testid="place-count">
        {results.length} {results.length === 1 ? 'place' : 'places'}
        {b.state.origin ? ' · nearest first' : ''}
      </div>
      {results.length === 0 ? (
        <Empty>{mudMaps.length === 0 ? 'No mud maps yet.' : 'No mud maps match your search.'}</Empty>
      ) : (
        <ul className="list">
          {results.map((m) => {
            const d = b.state.origin ? placeDistance(m, b.state.origin) : null
            return (
              <li key={m.id} className="place-list-item">
                <Link to={'/mudmaps/' + m.id} className="card card--row" data-testid={'place-' + m.id}>
                  {m.photoIds[0] && <Cover id={m.photoIds[0]} />}
                  <div className="card__body place-list-item__body">
                    <div className="card__title">{m.name}</div>
                    <div className="muted small">{[m.suburb, m.address].filter(Boolean).join(' · ')}</div>
                    {(m.access || m.dock || m.hazards) && (
                      <div className="small clamp">{[m.access, m.dock, m.hazards].filter(Boolean).join(' · ')}</div>
                    )}
                    <div className="badges">
                      {d !== null && <Badge tone="good">{formatDistance(d)}</Badge>}
                      <PlaceBadges place={m} />
                      {m.photoIds.length > 0 && <Badge>{m.photoIds.length} photo{m.photoIds.length === 1 ? '' : 's'}</Badge>}
                    </div>
                  </div>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
