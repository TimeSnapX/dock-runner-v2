/* eslint-disable react-refresh/only-export-components */
import { useApp } from '../../app/AppContext'
import { REGIONS, type MudMap } from '../../domain/types'
import { Badge } from '../../ui/components'

export interface BrowseState {
  query: string
  region: string
  kind: 'all' | 'warehouse' | 'mine'
  origin: { lat: number; lng: number } | null
}

export const initialBrowse = (): BrowseState => ({ query: '', region: '', kind: 'all', origin: null })

export function PlaceBadges({ place }: { place: MudMap }) {
  return (
    <>
      {place.isDepot && <span className="badge badge--depot">🏭 Depot</span>}
      {place.tags.includes('warehouse') && <Badge tone="warn">Warehouse</Badge>}
      {place.region && <Badge>{place.region}</Badge>}
      {place.sample && <Badge>Sample</Badge>}
    </>
  )
}

export function PlaceFilters({
  state,
  onChange,
  onNearest,
  locating,
  error,
  picker = false,
}: {
  state: BrowseState
  onChange: (s: BrowseState) => void
  onNearest: () => void
  locating: boolean
  error: string | null
  picker?: boolean
}) {
  const { mudMaps } = useApp()
  const noRegion = mudMaps.some((m) => !m.region)
  return (
    <div className="place-filters">
      <input
        type="search"
        className="search"
        placeholder="Search store, suburb, address, dock…"
        value={state.query}
        onChange={(e) => onChange({ ...state, query: e.target.value })}
        aria-label={picker ? 'Search places' : 'Search mud maps'}
      />
      <div className="chips chips--wrap" role="group" aria-label="Filter by region">
        {['', ...REGIONS, ...(noRegion ? ['__none'] : [])].map((r) => {
          const count = r === '' ? mudMaps.length : mudMaps.filter((m) => (r === '__none' ? !m.region : m.region === r)).length
          return (
            <button
              key={r || 'all'}
              type="button"
              className={'chip ' + (state.region === r ? 'chip--on' : '')}
              aria-pressed={state.region === r}
              onClick={() => onChange({ ...state, region: r })}
            >
              {r === '' ? 'All regions' : r === '__none' ? 'No region' : r} ({count})
            </button>
          )
        })}
      </div>
      <div className="place-filters__row">
        <button
          type="button"
          className={'btn ' + (state.origin ? 'btn--primary' : '')}
          aria-pressed={!!state.origin}
          disabled={locating}
          onClick={() => (state.origin ? onChange({ ...state, origin: null }) : onNearest())}
        >
          {locating ? 'Locating…' : state.origin ? '📍 Nearest first · A–Z' : '📍 Nearest'}
        </button>
        <select
          aria-label="Filter by type"
          value={state.kind}
          onChange={(e) => onChange({ ...state, kind: e.target.value as BrowseState['kind'] })}
        >
          <option value="all">All places</option>
          <option value="warehouse">Warehouses only</option>
          <option value="mine">My added places</option>
        </select>
      </div>
      {error && <p className="notice notice--warn">{error}</p>}
    </div>
  )
}
