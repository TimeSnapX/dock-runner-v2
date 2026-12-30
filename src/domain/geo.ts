import type { LatLng } from './types'

export function round6(n: number): number {
  return Math.round(n * 1e6) / 1e6
}

export function isValidLatLng(lat: unknown, lng: unknown): lat is number {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  )
}

/** (0, 0) is "null island" and almost always means a missing GPS fix. */
export function isUsableFix(lat: unknown, lng: unknown): boolean {
  return isValidLatLng(lat, lng) && !(lat === 0 && lng === 0)
}

export function formatLatLng(lat: number, lng: number, digits = 6): string {
  return `${lat.toFixed(digits)}, ${lng.toFixed(digits)}`
}

const NUM = '[-+]?\\d+(?:\\.\\d+)?'

/** Parse "lat, lng" text (also accepts whitespace separators). Swaps obvious lng,lat input. */
export function parseLatLngText(text: string): LatLng | null {
  const m = text.trim().match(new RegExp(`^\\(?\\s*(${NUM})\\s*[,\\s]\\s*(${NUM})\\s*\\)?$`))
  if (!m) return null
  let lat = Number(m[1])
  let lng = Number(m[2])
  if (Math.abs(lat) > 90 && Math.abs(lng) <= 90) [lat, lng] = [lng, lat]
  if (!isValidLatLng(lat, lng)) return null
  return { lat: round6(lat), lng: round6(lng) }
}

const R = 6371000

/** Great-circle distance in metres. */
export function distanceMetres(a: LatLng, b: LatLng): number {
  const toRad = (d: number) => (d * Math.PI) / 180
  const dLat = toRad(b.lat - a.lat)
  const dLng = toRad(b.lng - a.lng)
  const s =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)))
}

export function formatDistance(m: number): string {
  if (m < 1000) return `${Math.round(m)} m`
  return `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} km`
}
