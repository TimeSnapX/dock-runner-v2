/**
 * Reverse geocoding with OpenStreetMap Nominatim, following its usage policy:
 * - identify the app (browsers send the page Referer; an optional contact email is added),
 * - at most 1 request per second (requests are queued and spaced),
 * - cache results on the device.
 * Works offline: cached results are used, otherwise the driver can type the address.
 */
import type { GeocodeCacheEntry } from '../domain/types'

export const NOMINATIM_REVERSE_URL = 'https://nominatim.openstreetmap.org/reverse'
export const MIN_REQUEST_INTERVAL_MS = 1100

export interface GeocodeStore {
  getGeocode(key: string): Promise<GeocodeCacheEntry | undefined>
  saveGeocode(entry: GeocodeCacheEntry): Promise<void>
}

export type GeocodeResult =
  | { ok: true; address: string; source: 'cache' | 'nominatim' }
  | { ok: false; reason: 'offline' | 'not-found' | 'error'; message: string }

export interface GeocoderOptions {
  store: GeocodeStore
  fetchFn?: typeof fetch
  isOnline?: () => boolean
  now?: () => number
  sleep?: (ms: number) => Promise<void>
  minIntervalMs?: number
  email?: () => string
}

/** Cache key rounded to 5 decimals (~1 m), so repeat lookups of the same spot hit the cache. */
export function geocodeKey(lat: number, lng: number): string {
  return `${lat.toFixed(5)},${lng.toFixed(5)}`
}

interface NominatimAddress {
  house_number?: string
  road?: string
  pedestrian?: string
  industrial?: string
  suburb?: string
  town?: string
  village?: string
  city?: string
  state?: string
  postcode?: string
}

/** Build a short street address from a Nominatim response. */
export function formatNominatimAddress(json: unknown): string | null {
  if (!json || typeof json !== 'object') return null
  const obj = json as { address?: NominatimAddress; display_name?: string; error?: unknown }
  if (obj.error) return null
  const a = obj.address
  if (a) {
    const street = a.road ?? a.pedestrian ?? a.industrial
    const line1 = [a.house_number, street].filter(Boolean).join(' ')
    const locality = a.suburb ?? a.town ?? a.village ?? a.city
    const statePost = [a.state, a.postcode].filter(Boolean).join(' ')
    const parts = [line1, locality, statePost].filter((p) => p && p.length > 0)
    if (parts.length > 0) return parts.join(', ')
  }
  if (typeof obj.display_name === 'string' && obj.display_name.trim()) {
    return obj.display_name
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s && s !== 'Australia')
      .slice(0, 4)
      .join(', ')
  }
  return null
}

export class ReverseGeocoder {
  private queue: Promise<unknown> = Promise.resolve()
  private lastRequestAt = 0
  private readonly opts: GeocoderOptions

  constructor(opts: GeocoderOptions) {
    this.opts = opts
  }

  private get now() {
    return this.opts.now ?? (() => Date.now())
  }

  private get sleep() {
    return this.opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  }

  async reverse(lat: number, lng: number, options: { forceRefresh?: boolean } = {}): Promise<GeocodeResult> {
    const key = geocodeKey(lat, lng)
    if (!options.forceRefresh) {
      const cached = await this.opts.store.getGeocode(key).catch(() => undefined)
      if (cached) return { ok: true, address: cached.address, source: 'cache' }
    }
    const online = this.opts.isOnline ?? (() => (typeof navigator === 'undefined' ? true : navigator.onLine))
    if (!online()) {
      return { ok: false, reason: 'offline', message: 'Offline and no saved address for this spot. Type the address.' }
    }
    // Serialise network requests and keep them at least minIntervalMs apart.
    const run = this.queue.then(() => this.fetchOne(lat, lng, key))
    this.queue = run.catch(() => undefined)
    return run
  }

  private async fetchOne(lat: number, lng: number, key: string): Promise<GeocodeResult> {
    const interval = this.opts.minIntervalMs ?? MIN_REQUEST_INTERVAL_MS
    const wait = this.lastRequestAt + interval - this.now()
    if (this.lastRequestAt > 0 && wait > 0) await this.sleep(wait)
    this.lastRequestAt = this.now()

    const url = new URL(NOMINATIM_REVERSE_URL)
    url.searchParams.set('format', 'jsonv2')
    url.searchParams.set('lat', String(lat))
    url.searchParams.set('lon', String(lng))
    url.searchParams.set('zoom', '18')
    url.searchParams.set('addressdetails', '1')
    url.searchParams.set('accept-language', 'en-AU')
    const email = this.opts.email?.().trim()
    if (email) url.searchParams.set('email', email)

    const fetchFn = this.opts.fetchFn ?? ((...args: Parameters<typeof fetch>) => fetch(...args))
    try {
      const res = await fetchFn(url.toString(), { headers: { Accept: 'application/json' } })
      if (res.status === 429) {
        return { ok: false, reason: 'error', message: 'The address service is busy. Try again in a minute.' }
      }
      if (!res.ok) return { ok: false, reason: 'error', message: `Address lookup failed (${res.status}).` }
      const json: unknown = await res.json()
      const address = formatNominatimAddress(json)
      if (!address) return { ok: false, reason: 'not-found', message: 'No address found for this spot. Type it in.' }
      await this.opts.store
        .saveGeocode({ key, lat, lng, address, fetchedAt: new Date(this.now()).toISOString() })
        .catch(() => undefined)
      return { ok: true, address, source: 'nominatim' }
    } catch {
      return { ok: false, reason: 'error', message: 'Could not reach the address service. Type the address instead.' }
    }
  }
}
