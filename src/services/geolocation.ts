/** Device GPS via the browser Geolocation API. */
import type { DeviceFix } from '../domain/photoStop'

export type GeoFailure = 'unsupported' | 'denied' | 'unavailable' | 'timeout'

export type GeoResult = { ok: true; fix: DeviceFix } | { ok: false; reason: GeoFailure; message: string }

export const GEO_FAILURE_MESSAGE: Record<GeoFailure, string> = {
  unsupported: 'This browser does not provide location.',
  denied: 'Location permission was denied. Allow location for this site in Chrome settings.',
  unavailable: 'Location is unavailable right now. Check that Location is on.',
  timeout: 'Timed out waiting for a GPS fix. Try again outdoors or near a window.',
}

export function getDeviceFix(
  geo: Geolocation | undefined = typeof navigator !== 'undefined' ? navigator.geolocation : undefined,
  timeoutMs = 15000,
): Promise<GeoResult> {
  if (!geo) return Promise.resolve({ ok: false, reason: 'unsupported', message: GEO_FAILURE_MESSAGE.unsupported })
  return new Promise((resolve) => {
    geo.getCurrentPosition(
      (pos) =>
        resolve({
          ok: true,
          fix: {
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            accuracy: Number.isFinite(pos.coords.accuracy) ? Math.round(pos.coords.accuracy) : null,
          },
        }),
      (err) => {
        const reason: GeoFailure = err.code === 1 ? 'denied' : err.code === 3 ? 'timeout' : 'unavailable'
        resolve({ ok: false, reason, message: GEO_FAILURE_MESSAGE[reason] })
      },
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 10000 },
    )
  })
}
