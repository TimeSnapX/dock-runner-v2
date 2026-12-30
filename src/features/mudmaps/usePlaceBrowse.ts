import { useMemo, useState } from 'react'
import { useApp } from '../../app/AppContext'
import { filterPlaces } from '../../domain/places'
import { getDeviceFix } from '../../services/geolocation'
import { initialBrowse, type BrowseState } from './PlaceFilters'

let remembered: BrowseState = initialBrowse()

export function usePlaceBrowse(remember = false) {
  const { mudMaps } = useApp()
  const [state, setStateRaw] = useState<BrowseState>(() => (remember ? remembered : initialBrowse()))
  const [locating, setLocating] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function setState(s: BrowseState) {
    if (remember) remembered = s
    setStateRaw(s)
  }

  async function nearest() {
    setLocating(true)
    setError(null)
    try {
      const r = await getDeviceFix()
      if (r.ok) setState({ ...state, origin: { lat: r.fix.lat, lng: r.fix.lng } })
      else setError(r.message)
    } finally {
      setLocating(false)
    }
  }

  const results = useMemo(() => filterPlaces(mudMaps, state, state.origin), [mudMaps, state])
  return { state, setState, results, locating, error, nearest }
}
