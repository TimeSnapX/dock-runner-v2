import { formatDistance } from '../../domain/geo'
import { placeDistance } from '../../domain/places'
import type { MudMap } from '../../domain/types'
import { Empty, Sheet } from '../../ui/components'
import { PlaceBadges, PlaceFilters } from './PlaceFilters'
import { usePlaceBrowse } from './usePlaceBrowse'

export function PlacePicker({
  title = 'Choose a place',
  onPick,
  onClose,
}: {
  title?: string
  onPick: (place: MudMap) => void
  onClose: () => void
}) {
  const b = usePlaceBrowse(false)
  return (
    <Sheet title={title} onClose={onClose}>
      <PlaceFilters
        picker
        state={b.state}
        onChange={b.setState}
        onNearest={() => void b.nearest()}
        locating={b.locating}
        error={b.error}
      />
      <div className="small muted" data-testid="picker-count">{b.results.length} places</div>
      {b.results.length === 0 ? (
        <Empty>No places match.</Empty>
      ) : (
        <ul className="list picker-list">
          {b.results.map((m) => {
            const d = b.state.origin ? placeDistance(m, b.state.origin) : null
            return (
              <li key={m.id}>
                <button type="button" className="card card--button" onClick={() => onPick(m)} data-testid={'pick-' + m.id}>
                  <div className="card__title">{m.name}</div>
                  <div className="small muted">{[m.suburb, m.address].filter(Boolean).join(' · ')}</div>
                  <div className="badges">
                    {d !== null && <span className="badge badge--good">{formatDistance(d)}</span>}
                    <PlaceBadges place={m} />
                  </div>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </Sheet>
  )
}
