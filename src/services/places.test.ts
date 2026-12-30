import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { describe, expect, it } from 'vitest'
import { createMudMap, emptyMudMapDraft, seedMudMaps } from '../domain/mudMap'
import { bundledPlaces, filterPlaces, movePhoto, nearestPlace, PLACES_VERSION, placeId } from '../domain/places'
import { addRunStop, createRunSheet, createRunStop } from '../domain/runSheet'
import { DEFAULT_SERVICE_AREA, isInServiceArea } from '../domain/serviceArea'
import { REGIONS, type MudMap } from '../domain/types'
import { exportBackup, importBackup, parseBackup } from './backup'
import { updatePlace } from './placeEdits'
import { migratePlaces } from './placeMigration'
import { defaultSettings } from './settings'
import { Storage } from './storage'

const NOW = '2026-12-30T04:00:00.000Z'
const fresh = () => new Storage(new IDBFactory() as unknown as IDBFactory, 'places-test')

async function legacy() {
  const db = fresh()
  const samples = seedMudMaps(NOW)
  const mine = createMudMap({ ...emptyMudMapDraft(), name: 'My own store', dock: 'Back door' }, NOW)
  const edited: MudMap = { ...samples[1]!, dock: 'My edited dock notes', updatedAt: '2026-12-30T05:00:00.000Z' }
  await db.putMany('mudMaps', [samples[0]!, edited, samples[2]!, mine])
  await db.saveSettings({ ...defaultSettings(), seededMudMaps: true, driverName: 'J', defaultTruck: 'ABC123' })
  return { db, samples, mine, edited }
}

describe('bundled places', () => {
  const places = bundledPlaces(NOW)

  it('imports all 151 Liquorland stores and the Eagle Farm depot', () => {
    expect(places).toHaveLength(152)
    expect(places.filter((p) => p.brand === 'Liquorland')).toHaveLength(151)
    expect(new Set(places.map((p) => p.id)).size).toBe(152)
    expect(places.find((p) => p.isDepot)).toMatchObject({
      name: 'Depot - Eagle Farm',
      address: '51 Clyde Gessel Pl, Eagle Farm QLD 4009',
      suburb: 'Eagle Farm',
      region: 'Brisbane metro',
      lat: -27.422364,
      lng: 153.091497,
    })
    expect(places.filter((p) => p.tags.includes('warehouse'))).toHaveLength(12)
  })

  it('carries over store details', () => {
    expect(places.find((x) => x.id === placeId('ll-seq-003'))).toMatchObject({
      name: 'Liquorland Albany Creek Square',
      suburb: 'Albany Creek',
      region: 'Brisbane metro',
      address: '700 Albany Creek Rd, Albany Creek QLD 4035',
      lat: -27.361673,
      lng: 153.013912,
      dock: 'Expect shared centre loading dock / service lane; confirm bay with centre security or liquor receiving.',
      parking: 'Shopping-centre / plaza customer car park. Truck access usually via centre service road, not customer entry.',
      constraints: 'Geo confidence: medium',
      notes: 'Verify dock/park on site — public clues only',
      tags: ['liquorland', 'brisbane'],
    })
    for (const x of places) {
      expect(x.address).not.toBe('')
      expect(isInServiceArea({ lat: x.lat!, lng: x.lng! }, DEFAULT_SERVICE_AREA)).toBe(true)
    }
  })

  it('filters by region and type and searches fields', () => {
    expect(REGIONS.map((region) => filterPlaces(places, { query: '', region }).length)).toEqual([97, 34, 17, 4])
    expect(filterPlaces(places, { query: '', region: '' })[0]!.isDepot).toBe(true)
    expect(filterPlaces(places, { query: 'Pacific Fair', region: 'Gold Coast' }).map((p) => p.name)).toEqual([
      'Liquorland Pacific Fair Broadbeach',
    ])
    expect(filterPlaces(places, { query: 'Pacific Fair', region: 'Sunshine Coast' })).toEqual([])
    expect(filterPlaces(places, { query: '', region: '', kind: 'warehouse' })).toHaveLength(12)
    expect(filterPlaces(places, { query: '700 Albany Creek', region: '' })).toHaveLength(1)
  })

  it('sorts nearest first and puts unpinned places last', () => {
    const unpinned = createMudMap({ ...emptyMudMapDraft(), name: 'AAA unpinned' }, NOW)
    const noosa = places.find((p) => p.suburb === "Noosaville")!
    const from = { lat: noosa.lat!, lng: noosa.lng! }
    expect(filterPlaces(places, { query: '', region: 'Sunshine Coast' }, from)[0]!.suburb).toBe('Noosaville')
    expect(filterPlaces([unpinned, ...places], { query: '', region: '' }, from).at(-1)!.id).toBe(unpinned.id)
  })

  it('matches the nearest place within 150 m, including dock pins', () => {
    const p = places.find((x) => x.id === placeId('ll-seq-003'))!
    expect(nearestPlace(places, { lat: p.lat! + 0.001, lng: p.lng! })?.place.id).toBe(p.id)
    expect(nearestPlace(places, { lat: p.lat! + 0.002, lng: p.lng! })).toBeNull()
    const dock = { ...p, dockLat: p.lat! + 0.002, dockLng: p.lng! }
    expect(nearestPlace([dock], { lat: p.lat! + 0.002, lng: p.lng! })?.distance).toBe(0)
    expect(nearestPlace(places, { lat: -33.8688, lng: 151.2093 })).toBeNull()
  })

  it('reorders photos and sets a cover', () => {
    expect(movePhoto(['a', 'b', 'c'], 'c', 0)).toEqual(['c', 'a', 'b'])
    expect(movePhoto(['a', 'b', 'c'], 'a', 1)).toEqual(['b', 'a', 'c'])
    expect(movePhoto(['a', 'b', 'c'], 'c', 9)).toEqual(['a', 'b', 'c'])
  })
})

describe('places migration', () => {
  it('seeds a first run and is idempotent', async () => {
    const db = fresh()
    expect(await migratePlaces(db, NOW)).toEqual({ ran: true, added: 152, removedSamples: 0 })
    const before = await db.getMudMaps()
    expect(before).toHaveLength(152)
    expect((await db.getSettings())?.placesVersion).toBe(PLACES_VERSION)
    expect(await migratePlaces(db, '2027-01-01T00:00:00.000Z')).toEqual({ ran: false, added: 0, removedSamples: 0 })
    expect(await db.getMudMaps()).toEqual(before)
  })

  it('handles simultaneous starts without duplicating places', async () => {
    const db = fresh()
    const results = await Promise.all([migratePlaces(db, NOW), migratePlaces(db, NOW)])
    expect(results.filter((r) => r.ran)).toHaveLength(1)
    expect(await db.getMudMaps()).toHaveLength(152)
  })

  it('upgrades an existing install, keeping user places, edits and settings', async () => {
    const { db, samples, mine, edited } = await legacy()
    const withPhoto: MudMap = { ...samples[2]!, photoIds: ['photo-1'] }
    await db.saveMudMap(withPhoto)
    expect(await migratePlaces(db, NOW)).toEqual({ ran: true, added: 152, removedSamples: 1 })
    expect(await db.getMudMap(samples[0]!.id)).toBeUndefined()
    expect(await db.getMudMap(mine.id)).toEqual(mine)
    expect(await db.getMudMap(edited.id)).toEqual(edited)
    expect(await db.getMudMap(withPhoto.id)).toEqual(withPhoto)
    expect(await db.getMudMaps()).toHaveLength(155)
    expect(await db.getSettings()).toMatchObject({ driverName: 'J', defaultTruck: 'ABC123', placesVersion: PLACES_VERSION })
  })

  it('removes only untouched samples and never a user place that looks like one', async () => {
    const { db, samples } = await legacy()
    const lookalike: MudMap = { ...samples[2]!, id: 'user-lookalike', sample: false }
    await db.saveMudMap(lookalike)
    await migratePlaces(db, NOW)
    expect(await db.getMudMap(samples[2]!.id)).toBeUndefined()
    expect(await db.getMudMap('user-lookalike')).toEqual(lookalike)
  })

  it('moves links from the old sample depot and keeps other referenced samples', async () => {
    const { db, samples } = await legacy()
    let run = createRunSheet({ runName: 'R' }, NOW)
    run = addRunStop(run, createRunStop({ name: 'Depot', mudMapId: samples[0]!.id }, NOW), NOW)
    run = addRunStop(run, createRunStop({ name: 'Toowoomba', mudMapId: samples[2]!.id }, NOW), NOW)
    await db.saveRunSheet(run)
    await migratePlaces(db, NOW)
    expect((await db.getRunSheet(run.id))!.stops.map((s) => s.mudMapId)).toEqual([
      placeId('depot-eagle-farm'),
      samples[2]!.id,
    ])
    expect(await db.getMudMap(samples[2]!.id)).toEqual(samples[2])
  })

  it('never overwrites an existing record with the same id', async () => {
    const db = fresh()
    const existing = { ...bundledPlaces(NOW)[1]!, name: 'Existing edited record', dock: 'Custom' }
    await db.saveMudMap(existing)
    expect((await migratePlaces(db, NOW)).added).toBe(151)
    expect(await db.getMudMap(existing.id)).toEqual(existing)
  })

  it('keeps later edits and does not restore deleted places', async () => {
    const db = fresh()
    await migratePlaces(db, NOW)
    const id = placeId('ll-seq-003')
    await updatePlace(db, id, (p) => ({ ...p, name: 'Renamed', hazards: 'Forklifts', lat: -27.36, lng: 153.01 }))
    await db.deleteMudMap((await db.getMudMap(placeId('ll-seq-004')))!)
    await migratePlaces(db, NOW)
    expect(await db.getMudMap(id)).toMatchObject({ name: 'Renamed', hazards: 'Forklifts', lat: -27.36 })
    expect(await db.getMudMap(placeId('ll-seq-004'))).toBeUndefined()
    expect(await db.getMudMaps()).toHaveLength(151)
  })

  it('preserves edits when an older backup is restored', async () => {
    const db = fresh()
    await migratePlaces(db, NOW)
    const id = placeId('ll-seq-003')
    await updatePlace(db, id, (p) => ({ ...p, parking: 'My parking' }))
    const backup = await exportBackup(db, NOW)
    backup.data.settings = [{ ...defaultSettings(), seededMudMaps: true }]
    await importBackup(db, parseBackup(JSON.stringify(backup)))
    expect((await db.getMudMap(id))?.parking).toBe('My parking')
    expect((await db.getSettings())?.placesVersion).toBe(PLACES_VERSION)
  })
})

describe('place edits', () => {
  it('saves concurrent field and photo changes without losing either', async () => {
    const db = fresh()
    await migratePlaces(db, NOW)
    const id = placeId('ll-seq-013')
    const photo = { id: 'ph', blob: new Blob(['x']), mimeType: 'image/jpeg', width: 1, height: 1, createdAt: NOW }
    await Promise.all([
      updatePlace(db, id, (p) => ({ ...p, access: 'Use rear lane' })),
      updatePlace(db, id, (p) => ({ ...p, photoIds: [...p.photoIds, photo.id] }), { add: [photo] }),
    ])
    expect(await db.getMudMap(id)).toMatchObject({ access: 'Use rear lane', photoIds: ['ph'] })
    expect(await db.getPhoto('ph')).toBeDefined()
    await updatePlace(db, id, (p) => ({ ...p, photoIds: [] }), { remove: ['ph'] })
    expect((await db.getMudMap(id))?.photoIds).toEqual([])
    expect(await db.getPhoto('ph')).toBeUndefined()
    await expect(updatePlace(db, id, (p) => ({ ...p, name: ' ' }))).rejects.toThrow('name')
    expect((await db.getMudMap(id))?.name).toBe('Liquorland Browns Plains (Warehouse)')
  })
})
