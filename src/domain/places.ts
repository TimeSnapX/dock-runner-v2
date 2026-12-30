import seedData from '../data/places.json'
import { distanceMetres, isUsableFix } from './geo'
import { emptyMudMapDraft, searchMudMaps, seedMudMaps } from './mudMap'
import type { LatLng, MudMap } from './types'

export const PLACES_VERSION = 2
export const AUTO_MATCH_METRES = 150

export function placeId(sourceId: string): string {
  return 'mud-' + sourceId
}

export function bundledPlaces(now: string): MudMap[] {
  return seedData.map((p) => ({
    ...emptyMudMapDraft(),
    id: placeId(p.id),
    sourceId: p.id,
    name: p.name,
    suburb: p.suburb,
    address: p.address,
    region: p.region,
    brand: p.brand,
    isDepot: p.depot,
    lat: p.lat,
    lng: p.lng,
    dockLat: p.dockLat as number | null,
    dockLng: p.dockLng as number | null,
    parkLat: p.parkLat as number | null,
    parkLng: p.parkLng as number | null,
    dock: p.dockNotes,
    parking: p.parkNotes,
    deliveryWindow: p.window,
    constraints: p.constraints,
    notes: p.tips.join('\n'),
    tags: [...p.tags],
    sample: false,
    createdAt: now,
    updatedAt: now,
  }))
}

export function placePoint(p: MudMap): LatLng | null {
  return p.lat !== null && p.lng !== null && isUsableFix(p.lat, p.lng) ? { lat: p.lat, lng: p.lng } : null
}

/** Distance to the closest of the place, dock and parking pins. */
export function placeDistance(p: MudMap, from: LatLng): number | null {
  const points: LatLng[] = []
  const main = placePoint(p)
  if (main) points.push(main)
  for (const [lat, lng] of [
    [p.dockLat, p.dockLng],
    [p.parkLat, p.parkLng],
  ]) {
    if (typeof lat === 'number' && typeof lng === 'number' && isUsableFix(lat, lng)) points.push({ lat, lng })
  }
  if (points.length === 0) return null
  return Math.min(...points.map((pt) => distanceMetres(from, pt)))
}

export function nearestPlace(
  places: MudMap[],
  from: LatLng,
  maxMetres = AUTO_MATCH_METRES,
): { place: MudMap; distance: number } | null {
  let best: { place: MudMap; distance: number } | null = null
  for (const place of places) {
    if (place.sample) continue
    const distance = placeDistance(place, from)
    if (distance === null || distance > maxMetres) continue
    if (!best || distance < best.distance) best = { place, distance }
  }
  return best
}

export interface PlaceFilter {
  query: string
  region: string
  kind?: 'all' | 'warehouse' | 'mine'
}

export function filterPlaces(places: MudMap[], f: PlaceFilter, nearestFrom: LatLng | null = null): MudMap[] {
  const found = searchMudMaps(places, f.query).filter((p) => {
    if (f.region === '__none') {
      if (p.region) return false
    } else if (f.region && p.region !== f.region) {
      return false
    }
    if (f.kind === 'warehouse' && !p.tags.includes('warehouse')) return false
    if (f.kind === 'mine' && (p.sourceId || p.sample)) return false
    return true
  })
  if (nearestFrom) {
    return [...found].sort((a, b) => {
      const da = placeDistance(a, nearestFrom) ?? Infinity
      const db = placeDistance(b, nearestFrom) ?? Infinity
      if (da === db) return a.name.localeCompare(b.name, 'en-AU')
      return da < db ? -1 : 1
    })
  }
  return [...found].sort((a, b) => Number(!!b.isDepot) - Number(!!a.isDepot) || a.name.localeCompare(b.name, 'en-AU'))
}

const SAMPLE_FIELDS = ['name', 'suburb', 'address', 'lat', 'lng', 'access', 'entry', 'dock', 'limits', 'parking', 'hazards', 'notes'] as const

/** True only for an original sample that the user never changed. */
export function isUntouchedSample(m: MudMap): boolean {
  if (!m.sample || m.photoIds.length > 0 || m.createdAt !== m.updatedAt) return false
  return seedMudMaps(m.createdAt).some(
    (s) => SAMPLE_FIELDS.every((k) => s[k] === m[k]) && JSON.stringify(s.tags) === JSON.stringify(m.tags),
  )
}

/** Move a photo within the list. Index 0 is the cover. */
export function movePhoto(ids: string[], id: string, to: number): string[] {
  const from = ids.indexOf(id)
  if (from < 0) return ids
  const target = Math.max(0, Math.min(ids.length - 1, to))
  const next = ids.filter((x) => x !== id)
  next.splice(target, 0, id)
  return next
}
