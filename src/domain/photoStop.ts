import { isUsableFix, round6 } from './geo'
import { isInServiceArea } from './serviceArea'
import type { LatLng, LocationSource, PhotoStop, ServiceArea, TimeSource } from './types'

export interface ExifReading {
  /** false when the file could not be parsed as an image with metadata. */
  readable: boolean
  gps: (LatLng & { accuracy: number | null }) | null
  /** ISO timestamp from EXIF, if present. */
  takenAt: string | null
}

export interface DeviceFix extends LatLng {
  accuracy: number | null
}

export interface ResolveInput {
  exif: ExifReading | null
  device: DeviceFix | null
  /** ISO time the driver captured the stop. */
  now: string
  manual?: LatLng | null
}

export type ResolvedLocation =
  | {
      ok: true
      lat: number
      lng: number
      accuracy: number | null
      locationSource: LocationSource
      fallbackReason: string | null
      capturedAt: string
      timeSource: TimeSource
    }
  | { ok: false; reason: string; capturedAt: string; timeSource: TimeSource }

export const LOCATION_SOURCE_LABEL: Record<LocationSource, string> = {
  exif: 'Photo GPS (EXIF)',
  device: 'Device GPS (fallback)',
  manual: 'Entered manually',
}

export const TIME_SOURCE_LABEL: Record<TimeSource, string> = {
  exif: 'Photo time (EXIF)',
  device: 'Device time',
}

function exifProblem(exif: ExifReading | null): string {
  if (!exif) return 'No photo attached'
  if (!exif.readable) return 'Photo metadata could not be read'
  return 'Photo has no GPS location in its EXIF data'
}

/**
 * Decide where a stop's position and time come from.
 * Priority for position: manual > photo EXIF > device GPS.
 * Priority for time: photo EXIF > capture time.
 */
export function resolveStopLocation(input: ResolveInput): ResolvedLocation {
  const exifTime = input.exif?.takenAt ?? null
  const capturedAt = exifTime ?? input.now
  const timeSource: TimeSource = exifTime ? 'exif' : 'device'

  if (input.manual && isUsableFix(input.manual.lat, input.manual.lng)) {
    return {
      ok: true,
      lat: round6(input.manual.lat),
      lng: round6(input.manual.lng),
      accuracy: null,
      locationSource: 'manual',
      fallbackReason: null,
      capturedAt,
      timeSource,
    }
  }

  const exifGps = input.exif?.gps ?? null
  if (exifGps && isUsableFix(exifGps.lat, exifGps.lng)) {
    return {
      ok: true,
      lat: round6(exifGps.lat),
      lng: round6(exifGps.lng),
      accuracy: exifGps.accuracy,
      locationSource: 'exif',
      fallbackReason: null,
      capturedAt,
      timeSource,
    }
  }

  if (input.device && isUsableFix(input.device.lat, input.device.lng)) {
    return {
      ok: true,
      lat: round6(input.device.lat),
      lng: round6(input.device.lng),
      accuracy: input.device.accuracy,
      locationSource: 'device',
      fallbackReason: exifProblem(input.exif),
      capturedAt,
      timeSource,
    }
  }

  return {
    ok: false,
    reason: `${exifProblem(input.exif)}, and the device GPS is unavailable. Enter coordinates manually.`,
    capturedAt,
    timeSource,
  }
}

export function newId(prefix: string): string {
  const c = globalThis.crypto
  if (c && typeof c.randomUUID === 'function') return `${prefix}-${c.randomUUID()}`
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

export interface BuildStopInput {
  resolved: Extract<ResolvedLocation, { ok: true }>
  area: ServiceArea
  now: string
  photoId: string | null
  label?: string
  notes?: string
}

export function buildPhotoStop(input: BuildStopInput): PhotoStop {
  const r = input.resolved
  return {
    id: newId('stop'),
    createdAt: input.now,
    capturedAt: r.capturedAt,
    timeSource: r.timeSource,
    lat: r.lat,
    lng: r.lng,
    accuracy: r.accuracy,
    locationSource: r.locationSource,
    fallbackReason: r.fallbackReason,
    outsideServiceArea: !isInServiceArea({ lat: r.lat, lng: r.lng }, input.area),
    address: { text: '', source: 'none', resolvedAt: null },
    label: input.label?.trim() ?? '',
    notes: input.notes?.trim() ?? '',
    photoId: input.photoId,
    runSheetId: null,
    runStopId: null,
  }
}

/** Recompute the outside-area flag, e.g. after the service area or coordinates change. */
export function reflagStop(stop: PhotoStop, area: ServiceArea): PhotoStop {
  const outside = !isInServiceArea({ lat: stop.lat, lng: stop.lng }, area)
  return outside === stop.outsideServiceArea ? stop : { ...stop, outsideServiceArea: outside }
}

export function sortStopsNewestFirst(stops: PhotoStop[]): PhotoStop[] {
  return [...stops].sort((a, b) => b.capturedAt.localeCompare(a.capturedAt))
}
