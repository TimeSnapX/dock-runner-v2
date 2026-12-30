import { readFileSync } from 'node:fs'
import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { describe, expect, it, vi } from 'vitest'
import { emptyShiftDay, setChecklistItem } from '../domain/checklist'
import { buildPhotoStop, resolveStopLocation } from '../domain/photoStop'
import { addRunStop, createRunSheet, createRunStop, linkPhotoStop } from '../domain/runSheet'
import { DEFAULT_SERVICE_AREA } from '../domain/serviceArea'
import type { GeocodeCacheEntry } from '../domain/types'
import { exportBackup, importBackup, parseBackup } from './backup'
import { exifDateToIso, readPhotoExif } from './exif'
import { formatNominatimAddress, geocodeKey, ReverseGeocoder, type GeocodeStore } from './geocoding'
import { getDeviceFix } from './geolocation'
import { ReminderService } from './reminders'
import { mergeSettings } from './settings'
import { Storage } from './storage'

const NOW = '2026-12-30T04:00:00.000Z'

function freshStorage() {
  return new Storage(new IDBFactory() as unknown as IDBFactory, 'test-db')
}

function makeStop(photoId: string | null = null) {
  const r = resolveStopLocation({ exif: { readable: true, gps: { lat: -27.4, lng: 153.1, accuracy: null }, takenAt: null }, device: null, now: NOW })
  if (!r.ok) throw new Error('x')
  return buildPhotoStop({ resolved: r, area: DEFAULT_SERVICE_AREA, now: NOW, photoId })
}

describe('storage (IndexedDB)', () => {
  it('saves and reads photo stops, mud maps, run sheets and settings', async () => {
    const db = freshStorage()
    const stop = makeStop()
    await db.savePhotoStop(stop)
    expect(await db.getPhotoStop(stop.id)).toEqual(stop)
    await db.saveSettings({ ...mergeSettings(undefined), driverName: 'J' })
    expect((await db.getSettings())?.driverName).toBe('J')
    expect(mergeSettings({ driverName: 'x' }).serviceArea).toEqual(DEFAULT_SERVICE_AREA)
  })

  it('deleting a photo stop removes its photo and unlinks it from run sheets', async () => {
    const db = freshStorage()
    await db.savePhoto({ id: 'ph1', blob: new Blob(['x']), mimeType: 'image/jpeg', width: 1, height: 1, createdAt: NOW })
    const stop = makeStop('ph1')
    await db.savePhotoStop({ ...stop })
    let sheet = createRunSheet({ runName: 'R' }, NOW)
    const rs = createRunStop({ name: 'S' }, NOW)
    sheet = linkPhotoStop(addRunStop(sheet, rs, NOW), rs.id, stop.id, NOW)
    await db.saveRunSheet(sheet)
    await db.deletePhotoStop(stop.id)
    expect(await db.getPhotoStop(stop.id)).toBeUndefined()
    expect(await db.getPhoto('ph1')).toBeUndefined()
    expect((await db.getRunSheet(sheet.id))?.stops[0]?.photoStopIds).toEqual([])
  })

  it('deleting a run sheet keeps photo stops but unlinks them', async () => {
    const db = freshStorage()
    const sheet = createRunSheet({ runName: 'R' }, NOW)
    await db.saveRunSheet(sheet)
    await db.savePhotoStop({ ...makeStop(), id: 'ps', runSheetId: sheet.id, runStopId: 'x' })
    await db.deleteRunSheet(sheet.id)
    const ps = await db.getPhotoStop('ps')
    expect(ps?.runSheetId).toBeNull()
  })

  it('stores shift days and the completion log', async () => {
    const db = freshStorage()
    let day = emptyShiftDay('2026-12-30', NOW)
    for (const id of ['charge-jacks', 'remove-pallets', 'park-depot'] as const) {
      const r = setChecklistItem(day, id, true, NOW)
      day = r.day
      if (r.logEntry) await db.addShiftLog(r.logEntry)
    }
    await db.saveShiftDay(day)
    expect((await db.getShiftDay('2026-12-30'))?.completedAt).toBe(NOW)
    expect(await db.getShiftLog()).toHaveLength(1)
  })

  it('round-trips a backup including photo blobs', async () => {
    const db = freshStorage()
    await db.savePhoto({ id: 'ph', blob: new Blob(['hello photo'], { type: 'image/jpeg' }), mimeType: 'image/jpeg', width: null, height: null, createdAt: NOW })
    await db.savePhotoStop(makeStop('ph'))
    const backup = await exportBackup(db, NOW)
    const parsed = parseBackup(JSON.stringify(backup))
    const db2 = freshStorage()
    const n = await importBackup(db2, parsed)
    expect(n).toBeGreaterThanOrEqual(2)
    const photo = await db2.getPhoto('ph')
    expect(await photo?.blob.text()).toBe('hello photo')
    expect(() => parseBackup('{"app":"other"}')).toThrow()
  })
})

describe('EXIF reading', () => {
  it('reads GPS and time from parsed metadata', async () => {
    const r = await readPhotoExif(new Blob(), async () => ({
      latitude: -27.4698,
      longitude: 153.0251,
      DateTimeOriginal: new Date(2026, 11, 30, 9, 15, 0),
    }))
    expect(r.readable).toBe(true)
    expect(r.gps).toEqual({ lat: -27.4698, lng: 153.0251, accuracy: null })
    expect(r.takenAt).toBe(new Date(2026, 11, 30, 9, 15, 0).toISOString())
  })

  it('reports missing GPS but keeps the time', async () => {
    const r = await readPhotoExif(new Blob(), async () => ({ DateTimeOriginal: '2026:12:30 09:15:00' }))
    expect(r).toMatchObject({ readable: true, gps: null })
    expect(r.takenAt).toBe(new Date(2026, 11, 30, 9, 15, 0).toISOString())
  })

  it('marks unreadable files', async () => {
    const r = await readPhotoExif(new Blob(), async () => {
      throw new Error('bad')
    })
    expect(r.readable).toBe(false)
  })

  it('parses EXIF date strings as local time', () => {
    expect(exifDateToIso('2026:01:02 03:04:05')).toBe(new Date(2026, 0, 2, 3, 4, 5).toISOString())
    expect(exifDateToIso(undefined)).toBeNull()
  })

  it('reads a real JPEG with GPS EXIF through exifr', async () => {
    const jpeg = new Uint8Array(readFileSync(new URL('./fixtures/gps-exif.jpg', import.meta.url)))
    const r = await readPhotoExif(new Blob([jpeg], { type: 'image/jpeg' }))
    expect(r.readable).toBe(true)
    expect(r.gps?.lat).toBeCloseTo(-27.422364, 4)
    expect(r.gps?.lng).toBeCloseTo(153.091497, 4)
    expect(r.takenAt).toBe(new Date(2026, 11, 30, 10, 20, 30).toISOString())
  })

  it('reads a real JPEG without EXIF as no GPS', async () => {
    // Minimal JPEG: SOI + EOI.
    const r = await readPhotoExif(new Blob([new Uint8Array(readFileSync(new URL('./fixtures/no-exif.jpg', import.meta.url)))], { type: 'image/jpeg' }))
    expect(r.gps).toBeNull()
  })
})

describe('device geolocation', () => {
  it('returns a fix', async () => {
    const geo = {
      getCurrentPosition: (ok: PositionCallback) =>
        ok({ coords: { latitude: -27.4, longitude: 153.1, accuracy: 6.4 } } as GeolocationPosition),
    } as unknown as Geolocation
    expect(await getDeviceFix(geo)).toEqual({ ok: true, fix: { lat: -27.4, lng: 153.1, accuracy: 6 } })
  })

  it('maps permission errors', async () => {
    const geo = {
      getCurrentPosition: (_ok: PositionCallback, err: PositionErrorCallback) => err({ code: 1, message: 'denied' } as GeolocationPositionError),
    } as unknown as Geolocation
    const r = await getDeviceFix(geo)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.reason).toBe('denied')
    const none = await getDeviceFix(undefined)
    if (!none.ok) expect(none.reason).toBe('unsupported')
  })
})

class MemoryGeocodeStore implements GeocodeStore {
  map = new Map<string, GeocodeCacheEntry>()
  async getGeocode(key: string) {
    return this.map.get(key)
  }
  async saveGeocode(e: GeocodeCacheEntry) {
    this.map.set(e.key, e)
  }
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

describe('reverse geocoding', () => {
  const nominatim = {
    display_name: '51, Clyde Gessel Place, Eagle Farm, Brisbane City, Queensland, 4009, Australia',
    address: { house_number: '51', road: 'Clyde Gessel Place', suburb: 'Eagle Farm', state: 'Queensland', postcode: '4009' },
  }

  it('formats addresses', () => {
    expect(formatNominatimAddress(nominatim)).toBe('51 Clyde Gessel Place, Eagle Farm, Queensland 4009')
    expect(formatNominatimAddress({ display_name: 'Some Road, Town, Queensland, Australia' })).toBe('Some Road, Town, Queensland')
    expect(formatNominatimAddress({ error: 'Unable to geocode' })).toBeNull()
    expect(geocodeKey(-27.4223641, 153.0914971)).toBe('-27.42236,153.09150')
  })

  it('fetches, caches, and serves repeats from the cache without network', async () => {
    const store = new MemoryGeocodeStore()
    const fetchFn = vi.fn(async () => jsonResponse(nominatim))
    const g = new ReverseGeocoder({ store, fetchFn: fetchFn as unknown as typeof fetch, isOnline: () => true })
    const first = await g.reverse(-27.422364, 153.091497)
    expect(first).toEqual({ ok: true, address: '51 Clyde Gessel Place, Eagle Farm, Queensland 4009', source: 'nominatim' })
    const second = await g.reverse(-27.4223641, 153.0914972)
    expect(second).toMatchObject({ ok: true, source: 'cache' })
    expect(fetchFn).toHaveBeenCalledTimes(1)
    const url = new URL(String((fetchFn.mock.calls[0] as unknown as [string])[0]))
    expect(url.hostname).toBe('nominatim.openstreetmap.org')
    expect(url.searchParams.get('format')).toBe('jsonv2')
  })

  it('adds the contact email when configured', async () => {
    const fetchFn = vi.fn(async () => jsonResponse(nominatim))
    const g = new ReverseGeocoder({ store: new MemoryGeocodeStore(), fetchFn: fetchFn as unknown as typeof fetch, isOnline: () => true, email: () => 'driver@example.com' })
    await g.reverse(-27.4, 153.1)
    expect(new URL(String((fetchFn.mock.calls[0] as unknown as [string])[0])).searchParams.get('email')).toBe('driver@example.com')
  })

  it('spaces network requests at least 1.1 s apart', async () => {
    let clock = 10_000
    const times: number[] = []
    const fetchFn = vi.fn(async () => {
      times.push(clock)
      return jsonResponse(nominatim)
    })
    const sleep = vi.fn(async (ms: number) => {
      clock += ms
    })
    const g = new ReverseGeocoder({
      store: new MemoryGeocodeStore(),
      fetchFn: fetchFn as unknown as typeof fetch,
      isOnline: () => true,
      now: () => clock,
      sleep,
    })
    await Promise.all([g.reverse(-27.1, 153.1), g.reverse(-27.2, 153.2), g.reverse(-27.3, 153.3)])
    expect(times).toHaveLength(3)
    expect(times[1]! - times[0]!).toBeGreaterThanOrEqual(1100)
    expect(times[2]! - times[1]!).toBeGreaterThanOrEqual(1100)
  })

  it('works offline from the cache and asks for a manual address otherwise', async () => {
    const store = new MemoryGeocodeStore()
    await store.saveGeocode({ key: geocodeKey(-27.4, 153.1), lat: -27.4, lng: 153.1, address: 'Cached St', fetchedAt: NOW })
    const fetchFn = vi.fn()
    const g = new ReverseGeocoder({ store, fetchFn: fetchFn as unknown as typeof fetch, isOnline: () => false })
    expect(await g.reverse(-27.4, 153.1)).toMatchObject({ ok: true, address: 'Cached St', source: 'cache' })
    expect(await g.reverse(-26.6, 153.0)).toMatchObject({ ok: false, reason: 'offline' })
    expect(fetchFn).not.toHaveBeenCalled()
  })

  it('reports not found and server errors', async () => {
    const g1 = new ReverseGeocoder({ store: new MemoryGeocodeStore(), fetchFn: (async () => jsonResponse({ error: 'Unable to geocode' })) as typeof fetch, isOnline: () => true })
    expect(await g1.reverse(-27.4, 153.1)).toMatchObject({ ok: false, reason: 'not-found' })
    const g2 = new ReverseGeocoder({ store: new MemoryGeocodeStore(), fetchFn: (async () => jsonResponse({}, 503)) as typeof fetch, isOnline: () => true })
    expect(await g2.reverse(-27.4, 153.1)).toMatchObject({ ok: false, reason: 'error' })
  })
})

describe('reminders', () => {
  it('prompts in-app after shift end when today is incomplete', async () => {
    const listeners = new Map<string, () => void>()
    const win = {
      document: { visibilityState: 'visible', addEventListener: (t: string, f: () => void) => listeners.set(t, f), removeEventListener: () => undefined },
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    } as unknown as Window
    const prompts: boolean[] = []
    let day = emptyShiftDay('2026-12-30', NOW)
    const svc = new ReminderService({
      win,
      getSettings: () => ({ remindersEnabled: true, shiftEndTime: '17:30' }),
      getShiftDay: async () => day,
      onPrompt: (s) => prompts.push(s),
      now: () => new Date(2026, 11, 30, 18, 0),
    })
    svc.start()
    await new Promise((r) => setTimeout(r, 0))
    expect(prompts.at(-1)).toBe(true)
    for (const id of ['charge-jacks', 'remove-pallets', 'park-depot'] as const) day = setChecklistItem(day, id, true, NOW).day
    await svc.check()
    expect(prompts.at(-1)).toBe(false)
    svc.stop()
  })
})

