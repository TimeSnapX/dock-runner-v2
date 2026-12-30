import type { LatLng, ServiceArea } from './types'

/**
 * Default service area: SE Queensland liquor runs, from the Sunshine Coast (north, ~ -26.2)
 * to Banora Point NSW (south, ~ -28.22), out west past Toowoomba (~ 151.95).
 * The box is deliberately a little generous; it is only used to flag stops, never to block them.
 */
export const DEFAULT_SERVICE_AREA: ServiceArea = {
  name: 'SE Queensland (Sunshine Coast to Banora Point, west past Toowoomba)',
  north: -26.0,
  south: -28.45,
  west: 151.0,
  east: 153.65,
}

export function isInServiceArea(point: LatLng, area: ServiceArea): boolean {
  return (
    point.lat <= area.north && point.lat >= area.south && point.lng >= area.west && point.lng <= area.east
  )
}

export function validateServiceArea(area: ServiceArea): string | null {
  const vals = [area.north, area.south, area.west, area.east]
  if (!vals.every((v) => Number.isFinite(v))) return 'All four edges must be numbers.'
  if (area.north > 90 || area.south < -90) return 'Latitude edges must be between -90 and 90.'
  if (area.east > 180 || area.west < -180) return 'Longitude edges must be between -180 and 180.'
  if (area.north <= area.south) return 'The north edge must be above the south edge.'
  if (area.east <= area.west) return 'The east edge must be right of the west edge.'
  return null
}

/** Human hint for a flagged point, e.g. swapped or sign-flipped coordinates. */
export function outsideAreaHint(point: LatLng, area: ServiceArea): string | null {
  if (isInServiceArea(point, area)) return null
  if (isInServiceArea({ lat: -point.lat, lng: point.lng }, area)) {
    return 'Latitude is positive. This area is south of the equator, so the sign may be wrong.'
  }
  if (isInServiceArea({ lat: point.lng, lng: point.lat }, area)) {
    return 'Latitude and longitude look swapped.'
  }
  return 'Outside the service area. Check the location, or adjust the area in Settings.'
}
