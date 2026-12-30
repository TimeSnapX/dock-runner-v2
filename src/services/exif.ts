/** Read GPS + capture time from a photo's EXIF metadata, entirely on the device. */
import type { ExifReading } from '../domain/photoStop'
import { isUsableFix } from '../domain/geo'

export type ExifParser = (file: Blob) => Promise<Record<string, unknown> | undefined>

const defaultParser: ExifParser = async (file) => {
  const exifr = (await import('exifr')).default
  // exifr reads Blobs through FileReader, which only exists in browsers.
  const input = typeof FileReader === 'undefined' ? await file.arrayBuffer() : file
  return (await exifr.parse(input, {
    tiff: true,
    exif: true,
    gps: true,
    ifd1: false,
    xmp: false,
    icc: false,
    iptc: false,
    jfif: false,
    ihdr: false,
    translateValues: true,
    reviveValues: true,
  })) as Record<string, unknown> | undefined
}

/**
 * EXIF DateTimeOriginal has no time zone. exifr revives it as a Date in the device's local zone,
 * which is right when the photo was taken in the same zone the phone is in.
 * Some files store it as "YYYY:MM:DD HH:MM:SS" text; parse that as local time too.
 */
export function exifDateToIso(v: unknown): string | null {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString()
  if (typeof v === 'string') {
    const m = v.trim().match(/^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/)
    if (m) {
      const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6]))
      return Number.isNaN(d.getTime()) ? null : d.toISOString()
    }
    const d = new Date(v)
    return Number.isNaN(d.getTime()) ? null : d.toISOString()
  }
  return null
}

export async function readPhotoExif(file: Blob, parser: ExifParser = defaultParser): Promise<ExifReading> {
  let data: Record<string, unknown> | undefined
  try {
    data = await parser(file)
  } catch {
    return { readable: false, gps: null, takenAt: null }
  }
  if (!data) return { readable: true, gps: null, takenAt: null }
  const takenAt =
    exifDateToIso(data.DateTimeOriginal) ?? exifDateToIso(data.CreateDate) ?? exifDateToIso(data.ModifyDate)
  const lat = typeof data.latitude === 'number' ? data.latitude : Number(data.latitude ?? NaN)
  const lng = typeof data.longitude === 'number' ? data.longitude : Number(data.longitude ?? NaN)
  if (!isUsableFix(lat, lng)) return { readable: true, gps: null, takenAt }
  const acc = Number(data.GPSHPositioningError)
  return {
    readable: true,
    gps: { lat, lng, accuracy: Number.isFinite(acc) && acc > 0 ? acc : null },
    takenAt,
  }
}
