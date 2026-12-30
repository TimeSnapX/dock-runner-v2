import type { RunSheet, StoredPhoto } from '../domain/types'
import type { Storage } from './storage'

/** Atomically change the latest saved run sheet, together with any docket photo changes. */
export async function updateRun(
  storage: Storage,
  id: string,
  change: (run: RunSheet) => RunSheet,
  photos: { add?: StoredPhoto[]; remove?: string[] } = {},
): Promise<RunSheet> {
  const db = await storage.open()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['runSheets', 'photos'], 'readwrite')
    let saved: RunSheet | null = null
    let failure: unknown = null
    tx.oncomplete = () => (saved ? resolve(saved) : reject(new Error('Run sheet was not saved')))
    tx.onabort = () => reject(failure ?? tx.error ?? new Error('Saving run sheet was aborted'))
    const r = tx.objectStore('runSheets').get(id) as IDBRequest<RunSheet | undefined>
    r.onsuccess = () => {
      try {
        if (!r.result) throw new Error('This run sheet no longer exists.')
        saved = { ...change(r.result), updatedAt: new Date().toISOString() }
        tx.objectStore('runSheets').put(saved)
        for (const p of photos.add ?? []) tx.objectStore('photos').put(p)
        for (const p of photos.remove ?? []) tx.objectStore('photos').delete(p)
      } catch (e) {
        failure = e
        tx.abort()
      }
    }
  })
}
