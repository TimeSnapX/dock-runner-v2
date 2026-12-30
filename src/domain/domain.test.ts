import { describe, expect, it } from 'vitest'
import {
  checkedCount,
  emptyShiftDay,
  isPastShiftEnd,
  isShiftComplete,
  isValidShiftEndTime,
  msUntilNextShiftEnd,
  setChecklistItem,
  shouldPromptEndOfShift,
} from './checklist'
import { csvCell, escapeHtml, photoStopsCsv, runSheetCsv, runSheetHtml } from './exporters'
import { distanceMetres, formatLatLng, isUsableFix, parseLatLngText } from './geo'
import { createMudMap, emptyMudMapDraft, searchMudMaps, seedMudMaps, validateMudMap } from './mudMap'
import { buildPhotoStop, reflagStop, resolveStopLocation, sortStopsNewestFirst } from './photoStop'
import {
  addRunStop,
  createRunSheet,
  createRunStop,
  linkPhotoStop,
  localDateKey,
  moveRunStop,
  setStopStatus,
  summariseRun,
} from './runSheet'
import { DEFAULT_SERVICE_AREA, isInServiceArea, outsideAreaHint, validateServiceArea } from './serviceArea'

const NOW = '2026-12-30T04:00:00.000Z'

describe('geo', () => {
  it('rejects null island and out-of-range values', () => {
    expect(isUsableFix(0, 0)).toBe(false)
    expect(isUsableFix(-27.4, 153.1)).toBe(true)
    expect(isUsableFix(91, 10)).toBe(false)
    expect(isUsableFix(NaN, 10)).toBe(false)
  })

  it('parses coordinate text and swaps obvious lng,lat', () => {
    expect(parseLatLngText('-27.422364, 153.091497')).toEqual({ lat: -27.422364, lng: 153.091497 })
    expect(parseLatLngText('153.091497 -27.422364')).toEqual({ lat: -27.422364, lng: 153.091497 })
    expect(parseLatLngText('hello')).toBeNull()
    expect(formatLatLng(-27.4, 153.1)).toBe('-27.400000, 153.100000')
  })

  it('measures distance', () => {
    // Eagle Farm to Toowoomba is roughly 110 km.
    const d = distanceMetres({ lat: -27.422364, lng: 153.091497 }, { lat: -27.5598, lng: 151.9507 })
    expect(d).toBeGreaterThan(100_000)
    expect(d).toBeLessThan(125_000)
  })
})

describe('service area', () => {
  const inside: [string, number, number][] = [
    ['Brisbane CBD', -27.4698, 153.0251],
    ['Sunshine Coast (Maroochydore)', -26.65, 153.09],
    ['Noosa', -26.39, 153.09],
    ['Banora Point NSW', -28.2136, 153.5361],
    ['Toowoomba', -27.5598, 151.9507],
    ['Dalby (west of Toowoomba)', -27.18, 151.26],
    ['Gold Coast', -28.0167, 153.4],
  ]
  it.each(inside)('includes %s', (_n, lat, lng) => {
    expect(isInServiceArea({ lat, lng }, DEFAULT_SERVICE_AREA)).toBe(true)
  })

  it.each([
    ['Sydney', -33.8688, 151.2093],
    ['Rockhampton', -23.38, 150.51],
    ['Roma (far west)', -26.57, 148.79],
    ['positive latitude', 27.47, 153.02],
  ])('flags %s', (_n, lat, lng) => {
    expect(isInServiceArea({ lat, lng }, DEFAULT_SERVICE_AREA)).toBe(false)
  })

  it('validates edges and gives hints', () => {
    expect(validateServiceArea(DEFAULT_SERVICE_AREA)).toBeNull()
    expect(validateServiceArea({ ...DEFAULT_SERVICE_AREA, north: -30 })).toMatch(/north/)
    expect(validateServiceArea({ ...DEFAULT_SERVICE_AREA, east: 150 })).toMatch(/east/)
    expect(outsideAreaHint({ lat: 27.47, lng: 153.02 }, DEFAULT_SERVICE_AREA)).toMatch(/positive/)
    expect(outsideAreaHint({ lat: 153.02, lng: -27.47 }, DEFAULT_SERVICE_AREA)).toMatch(/swapped/)
    expect(outsideAreaHint({ lat: -27.47, lng: 153.02 }, DEFAULT_SERVICE_AREA)).toBeNull()
  })
})

describe('photo stop resolution', () => {
  const exifGps = { readable: true, gps: { lat: -27.47, lng: 153.02, accuracy: null }, takenAt: '2026-12-30T01:00:00.000Z' }

  it('prefers photo EXIF GPS and time', () => {
    const r = resolveStopLocation({ exif: exifGps, device: { lat: -27.5, lng: 153.1, accuracy: 5 }, now: NOW })
    expect(r).toMatchObject({ ok: true, lat: -27.47, lng: 153.02, locationSource: 'exif', timeSource: 'exif', capturedAt: exifGps.takenAt })
  })

  it('falls back to device GPS when the photo has no GPS, and says why', () => {
    const r = resolveStopLocation({
      exif: { readable: true, gps: null, takenAt: null },
      device: { lat: -27.5, lng: 153.1, accuracy: 8 },
      now: NOW,
    })
    expect(r).toMatchObject({ ok: true, locationSource: 'device', timeSource: 'device', capturedAt: NOW, accuracy: 8 })
    if (r.ok) expect(r.fallbackReason).toMatch(/no GPS/)
  })

  it('falls back when the photo is unreadable', () => {
    const r = resolveStopLocation({ exif: { readable: false, gps: null, takenAt: null }, device: { lat: -27.5, lng: 153.1, accuracy: null }, now: NOW })
    if (r.ok) expect(r.fallbackReason).toMatch(/could not be read/)
    else throw new Error('expected ok')
  })

  it('keeps the EXIF time even when location falls back to the device', () => {
    const r = resolveStopLocation({
      exif: { readable: true, gps: null, takenAt: '2026-12-29T22:00:00.000Z' },
      device: { lat: -27.5, lng: 153.1, accuracy: null },
      now: NOW,
    })
    expect(r).toMatchObject({ timeSource: 'exif', capturedAt: '2026-12-29T22:00:00.000Z', locationSource: 'device' })
  })

  it('uses manual coordinates over everything else', () => {
    const r = resolveStopLocation({ exif: exifGps, device: null, now: NOW, manual: { lat: -26.65, lng: 153.09 } })
    expect(r).toMatchObject({ ok: true, locationSource: 'manual', lat: -26.65 })
  })

  it('fails clearly when nothing is available, and ignores (0,0) EXIF', () => {
    const r = resolveStopLocation({ exif: { readable: true, gps: { lat: 0, lng: 0, accuracy: null }, takenAt: null }, device: null, now: NOW })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.reason).toMatch(/manually/)
  })

  it('builds a stop and flags it against the service area', () => {
    const r = resolveStopLocation({ exif: { readable: true, gps: { lat: -33.87, lng: 151.21, accuracy: null }, takenAt: null }, device: null, now: NOW })
    if (!r.ok) throw new Error('expected ok')
    const stop = buildPhotoStop({ resolved: r, area: DEFAULT_SERVICE_AREA, now: NOW, photoId: 'p1', label: ' Test ' })
    expect(stop.outsideServiceArea).toBe(true)
    expect(stop.label).toBe('Test')
    expect(stop.photoId).toBe('p1')
    const bigger = { ...DEFAULT_SERVICE_AREA, south: -34 }
    expect(reflagStop(stop, bigger).outsideServiceArea).toBe(false)
  })

  it('sorts newest first', () => {
    const mk = (capturedAt: string) => {
      const r = resolveStopLocation({ exif: exifGps, device: null, now: NOW })
      if (!r.ok) throw new Error('x')
      return { ...buildPhotoStop({ resolved: r, area: DEFAULT_SERVICE_AREA, now: NOW, photoId: null }), capturedAt }
    }
    const sorted = sortStopsNewestFirst([mk('2026-01-01T00:00:00Z'), mk('2026-03-01T00:00:00Z')])
    expect(sorted[0]!.capturedAt).toBe('2026-03-01T00:00:00Z')
  })
})

describe('mud maps', () => {
  it('searches all words across fields and sorts by name', () => {
    const now = NOW
    const a = createMudMap({ ...emptyMudMapDraft(), name: 'Zeta Hotel', hazards: 'Low awning at rear dock' }, now)
    const b = createMudMap({ ...emptyMudMapDraft(), name: 'Alpha Cellars', suburb: 'Toowoomba', dock: 'Rear dock' }, now)
    expect(searchMudMaps([a, b], '').map((m) => m.name)).toEqual(['Alpha Cellars', 'Zeta Hotel'])
    expect(searchMudMaps([a, b], 'rear dock').map((m) => m.name)).toEqual(['Alpha Cellars', 'Zeta Hotel'])
    expect(searchMudMaps([a, b], 'dock toowoomba').map((m) => m.name)).toEqual(['Alpha Cellars'])
    expect(searchMudMaps([a, b], 'nothing')).toEqual([])
  })

  it('validates and seeds a small sample', () => {
    expect(validateMudMap({ name: '  ' })).toMatch(/name/)
    expect(validateMudMap({ name: 'Ok' })).toBeNull()
    const seeds = seedMudMaps(NOW)
    expect(seeds.length).toBe(3)
    expect(seeds.every((s) => s.sample)).toBe(true)
  })
})

describe('run sheets', () => {
  it('tracks status, timestamps and summary', () => {
    let sheet = createRunSheet({ runName: 'Run 7', date: '2026-12-30', truck: 'ABC123' }, NOW)
    const s1 = createRunStop({ name: 'Stop A' }, NOW)
    const s2 = createRunStop({ name: 'Stop B' }, NOW)
    sheet = addRunStop(addRunStop(sheet, s1, NOW), s2, NOW)
    const later = '2026-12-30T05:00:00.000Z'
    sheet = setStopStatus(sheet, s1.id, 'delivered', later)
    sheet = setStopStatus(sheet, s2.id, 'partial', later)
    expect(sheet.stops[0]!.statusAt).toBe(later)
    expect(sheet.stops[0]!.history.map((h) => h.status)).toEqual(['pending', 'delivered'])
    expect(summariseRun(sheet)).toMatchObject({ total: 2, done: 2, delivered: 1, partial: 1, pending: 0 })
    sheet = setStopStatus(sheet, s1.id, 'pending', later)
    expect(sheet.stops[0]!.statusAt).toBeNull()
    sheet = moveRunStop(sheet, s2.id, -1, later)
    expect(sheet.stops[0]!.id).toBe(s2.id)
    sheet = linkPhotoStop(sheet, s2.id, 'photo-stop-1', later)
    sheet = linkPhotoStop(sheet, s2.id, 'photo-stop-1', later)
    expect(sheet.stops[0]!.photoStopIds).toEqual(['photo-stop-1'])
  })

  it('formats local date keys', () => {
    expect(localDateKey(new Date(2026, 0, 5))).toBe('2026-01-05')
  })
})

describe('end-of-shift checklist', () => {
  it('completes only when all three are ticked, and logs once', () => {
    let day = emptyShiftDay('2026-12-30', NOW)
    let r = setChecklistItem(day, 'charge-jacks', true, '2026-12-30T07:00:00Z')
    expect(r.logEntry).toBeNull()
    day = r.day
    r = setChecklistItem(day, 'remove-pallets', true, '2026-12-30T07:01:00Z')
    day = r.day
    expect(checkedCount(day)).toBe(2)
    expect(isShiftComplete(day)).toBe(false)
    r = setChecklistItem(day, 'park-depot', true, '2026-12-30T07:02:00Z')
    day = r.day
    expect(isShiftComplete(day)).toBe(true)
    expect(day.completedAt).toBe('2026-12-30T07:02:00Z')
    expect(r.logEntry?.items).toHaveLength(3)
    // Re-ticking does not log again.
    r = setChecklistItem(day, 'park-depot', true, '2026-12-30T07:03:00Z')
    expect(r.logEntry).toBeNull()
    // Unticking reopens the shift.
    r = setChecklistItem(r.day, 'park-depot', false, '2026-12-30T07:04:00Z')
    expect(r.day.completedAt).toBeNull()
    expect(isShiftComplete(r.day)).toBe(false)
  })

  it('handles shift end times', () => {
    expect(isValidShiftEndTime('17:30')).toBe(true)
    expect(isValidShiftEndTime('24:00')).toBe(false)
    expect(isValidShiftEndTime('5:30')).toBe(false)
    const before = new Date(2026, 11, 30, 16, 0)
    const after = new Date(2026, 11, 30, 17, 45)
    expect(isPastShiftEnd(before, '17:30')).toBe(false)
    expect(isPastShiftEnd(after, '17:30')).toBe(true)
    expect(msUntilNextShiftEnd(before, '17:30')).toBe(90 * 60 * 1000)
    expect(msUntilNextShiftEnd(after, '17:30')).toBe((23 * 60 + 45) * 60 * 1000)
    const settings = { remindersEnabled: true, shiftEndTime: '17:30' }
    expect(shouldPromptEndOfShift(after, settings, null)).toBe(true)
    expect(shouldPromptEndOfShift(before, settings, null)).toBe(false)
    expect(shouldPromptEndOfShift(after, { ...settings, remindersEnabled: false }, null)).toBe(false)
    let day = emptyShiftDay('2026-12-30', NOW)
    for (const id of ['charge-jacks', 'remove-pallets', 'park-depot'] as const) day = setChecklistItem(day, id, true, NOW).day
    expect(shouldPromptEndOfShift(after, settings, day)).toBe(false)
  })
})

describe('exports', () => {
  it('escapes CSV and HTML', () => {
    expect(csvCell('a,b')).toBe('"a,b"')
    expect(csvCell('say "hi"')).toBe('"say ""hi"""')
    expect(csvCell(null)).toBe('')
    expect(escapeHtml('<b>"x" & \'y\'</b>')).toBe('&lt;b&gt;&quot;x&quot; &amp; &#39;y&#39;&lt;/b&gt;')
  })

  it('exports a run sheet as CSV and printable HTML with linked photo stops', () => {
    let sheet = createRunSheet({ runName: 'Run <1>', date: '2026-12-30', truck: 'ABC,123', driver: 'J' }, NOW)
    const s1 = createRunStop({ name: 'Bottle-O, Test' }, NOW)
    sheet = addRunStop(sheet, s1, NOW)
    sheet = setStopStatus(sheet, s1.id, 'failed', '2026-12-30T05:00:00.000Z')
    sheet = linkPhotoStop(sheet, s1.id, 'ps1', NOW)
    const r = resolveStopLocation({ exif: { readable: true, gps: null, takenAt: null }, device: { lat: -27.4, lng: 153.1, accuracy: 4 }, now: NOW })
    if (!r.ok) throw new Error('x')
    const ps = { ...buildPhotoStop({ resolved: r, area: DEFAULT_SERVICE_AREA, now: NOW, photoId: null }), id: 'ps1' }
    const map = new Map([[ps.id, ps]])
    const csv = runSheetCsv(sheet, map)
    expect(csv.split('\r\n')[0]).toContain('Truck / rego')
    expect(csv).toContain('"ABC,123"')
    expect(csv).toContain('"Bottle-O, Test"')
    expect(csv).toContain('Failed')
    expect(csv).toContain('Device GPS (fallback)')
    const html = runSheetHtml(sheet, new Map([[ps.id, { stop: ps, dataUrl: null }]]), { generatedAt: NOW })
    expect(html).toContain('Run &lt;1&gt;')
    expect(html).toContain('-27.400000, 153.100000')
    expect(html).toContain('Device GPS (fallback)')
    expect(photoStopsCsv([ps])).toContain('Location source')
  })
})
