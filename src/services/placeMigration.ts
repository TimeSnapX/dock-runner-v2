import { bundledPlaces, isUntouchedSample, PLACES_VERSION } from '../domain/places'
import type { PhotoStop, RunSheet, Settings } from '../domain/types'
import type { MudMap } from '../domain/types'
import { mergeSettings } from './settings'
import type { Storage } from './storage'

export interface MigrationResult {
  ran: boolean
  added: number
  removedSamples: number
}

/**
 * First run and upgrade: add bundled places once, atomically.
 * Existing records with the same id are never overwritten. Only untouched sample mud maps
 * are removed. Once the version is recorded, later runs do nothing, so places the user
 * deleted stay deleted.
 */
export async function migratePlaces(storage: Storage, now = new Date().toISOString()): Promise<MigrationResult> {
  const db = await storage.open()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['mudMaps', 'settings', 'runSheets', 'photoStops'], 'readwrite')
    const mapsStore = tx.objectStore('mudMaps')
    const settingsStore = tx.objectStore('settings')
    const runsStore = tx.objectStore('runSheets')
    const photosStore = tx.objectStore('photoStops')
    const result: MigrationResult = { ran: false, added: 0, removedSamples: 0 }

    tx.oncomplete = () => resolve(result)
    tx.onerror = () => reject(tx.error ?? new Error('Could not update places'))
    tx.onabort = () => reject(tx.error ?? new Error('Updating places was aborted'))

    const settingsReq = settingsStore.get('app') as IDBRequest<Settings | undefined>
    settingsReq.onsuccess = () => {
      const settings = mergeSettings(settingsReq.result)
      if ((settings.placesVersion ?? 0) >= PLACES_VERSION) return
      const mapsReq = mapsStore.getAll() as IDBRequest<MudMap[]>
      const runsReq = runsStore.getAll() as IDBRequest<RunSheet[]>
      const stopsReq = photosStore.getAll() as IDBRequest<PhotoStop[]>
      let pending = 3
      const ready = () => {
        pending -= 1
        if (pending > 0) return
        const existing = new Set(mapsReq.result.map((m) => m.id))
        for (const place of bundledPlaces(now)) {
          if (!existing.has(place.id)) {
            mapsStore.add(place)
            existing.add(place.id)
            result.added += 1
          }
        }

        const depotId = 'mud-depot-eagle-farm'
        const remove = new Set<string>()
        for (const m of mapsReq.result) {
          if (isUntouchedSample(m)) remove.add(m.id)
        }
        // The untouched sample depot is redundant next to the real depot: move its links over.
        // Any other sample still referenced by a stop is kept so nothing loses its link.
        const depotSample = new Set(
          mapsReq.result.filter((m) => remove.has(m.id) && m.name === 'Depot - Eagle Farm (sample)').map((m) => m.id),
        )
        for (const run of runsReq.result) {
          for (const s of run.stops) {
            if (s.mudMapId && remove.has(s.mudMapId) && !depotSample.has(s.mudMapId)) remove.delete(s.mudMapId)
          }
        }
        for (const p of stopsReq.result) {
          if (p.mudMapId && remove.has(p.mudMapId) && !depotSample.has(p.mudMapId)) remove.delete(p.mudMapId)
        }
        if (depotSample.size > 0 && !existing.has(depotId)) {
          for (const id of depotSample) remove.delete(id)
        }
        for (const run of runsReq.result) {
          if (run.stops.some((s) => s.mudMapId && depotSample.has(s.mudMapId) && remove.has(s.mudMapId))) {
            runsStore.put({
              ...run,
              stops: run.stops.map((s) =>
                s.mudMapId && depotSample.has(s.mudMapId) && remove.has(s.mudMapId) ? { ...s, mudMapId: depotId } : s,
              ),
            })
          }
        }
        for (const p of stopsReq.result) {
          if (p.mudMapId && depotSample.has(p.mudMapId) && remove.has(p.mudMapId)) {
            photosStore.put({ ...p, mudMapId: depotId })
          }
        }
        for (const id of remove) {
          mapsStore.delete(id)
          result.removedSamples += 1
        }
        settingsStore.put({ ...settings, seededMudMaps: true, placesVersion: PLACES_VERSION })
        result.ran = true
      }
      mapsReq.onsuccess = ready
      runsReq.onsuccess = ready
      stopsReq.onsuccess = ready
    }
  })
}
