import type { MudMap, StoredPhoto } from '../domain/types'
import type { Storage } from './storage'

/**
 * Apply a change to the latest saved copy of a place and write it, with any photo changes,
 * in one transaction. Concurrent edits cannot overwrite each other's fields.
 */
export async function updatePlace(
  storage: Storage,
  id: string,
  change: (current: MudMap) => MudMap,
  photos: { add?: StoredPhoto[]; remove?: string[] } = {},
): Promise<MudMap> {
  const db = await storage.open()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['mudMaps', 'photos'], 'readwrite')
    let saved: MudMap | null = null
    let failure: unknown = null
    tx.oncomplete = () => {
      if (saved) resolve(saved)
      else reject(new Error('Place was not saved'))
    }
    tx.onerror = () => reject(failure ?? tx.error ?? new Error('Could not save place'))
    tx.onabort = () => reject(failure ?? tx.error ?? new Error('Saving place was aborted'))
    const r = tx.objectStore('mudMaps').get(id) as IDBRequest<MudMap | undefined>
    r.onsuccess = () => {
      try {
        const current = r.result
        if (!current) throw new Error('This place no longer exists.')
        const next = change(current)
        saved = { ...next, id: current.id, name: next.name.trim(), updatedAt: new Date().toISOString() }
        if (!saved.name) throw new Error('Give the place a name.')
        tx.objectStore('mudMaps').put(saved)
        for (const p of photos.add ?? []) tx.objectStore('photos').put(p)
        for (const p of photos.remove ?? []) tx.objectStore('photos').delete(p)
      } catch (e) {
        failure = e
        tx.abort()
      }
    }
  })
}
