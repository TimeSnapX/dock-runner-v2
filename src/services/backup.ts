/** Full backup / restore of on-device data as a JSON file (photos embedded as data URLs). */
import { STORES, type Storage, type StoreName } from './storage'
import { blobToDataUrl } from './photos'
import type { StoredPhoto } from '../domain/types'
import { migratePlaces } from './placeMigration'

interface BackupPhoto extends Omit<StoredPhoto, 'blob'> {
  dataUrl: string
}

export interface BackupFile {
  app: 'dock-runner-v2'
  version: 1
  exportedAt: string
  data: Partial<Record<StoreName, unknown[]>> & { photos?: BackupPhoto[] }
}

export async function exportBackup(storage: Storage, now: string): Promise<BackupFile> {
  const data: BackupFile['data'] = {}
  for (const store of STORES) {
    if (store === 'photos') continue
    data[store] = await storage.getAll(store)
  }
  const photos = await storage.getAll<StoredPhoto>('photos')
  data.photos = await Promise.all(
    photos.map(async ({ blob, ...rest }) => ({ ...rest, dataUrl: await blobToDataUrl(blob) })),
  )
  return { app: 'dock-runner-v2', version: 1, exportedAt: now, data }
}

function dataUrlToBlob(dataUrl: string): Blob {
  const m = dataUrl.match(/^data:([^;,]+)?(;base64)?,(.*)$/s)
  if (!m) throw new Error('Bad photo data in backup')
  const mime = m[1] || 'image/jpeg'
  if (m[2]) {
    const bin = atob(m[3] ?? '')
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    return new Blob([bytes], { type: mime })
  }
  return new Blob([decodeURIComponent(m[3] ?? '')], { type: mime })
}

export function parseBackup(text: string): BackupFile {
  const json: unknown = JSON.parse(text)
  if (!json || typeof json !== 'object') throw new Error('Not a backup file.')
  const b = json as Partial<BackupFile>
  if (b.app !== 'dock-runner-v2' || b.version !== 1 || !b.data || typeof b.data !== 'object') {
    throw new Error('This is not a Dock Runner V2 backup.')
  }
  return b as BackupFile
}

/** Merge a backup into the device (records with the same id are overwritten by the backup). */
export async function importBackup(storage: Storage, backup: BackupFile): Promise<number> {
  const before = await storage.getSettings()
  let count = 0
  for (const store of STORES) {
    const rows = backup.data[store]
    if (!Array.isArray(rows)) continue
    if (store === 'photos') {
      const photos: StoredPhoto[] = (rows as BackupPhoto[]).map(({ dataUrl, ...rest }) => ({
        ...rest,
        blob: dataUrlToBlob(dataUrl),
      }))
      await storage.putMany('photos', photos)
      count += photos.length
    } else {
      await storage.putMany(store, rows)
      count += rows.length
    }
  }
  const after = await storage.getSettings()
  // Restoring an older backup must not undo the current device's migration record,
  // which would bring back imported places the user has since deleted.
  if (before?.placesVersion && (after?.placesVersion ?? 0) < before.placesVersion) {
    await storage.saveSettings({ ...(after ?? before), placesVersion: before.placesVersion })
  }
  await migratePlaces(storage)
  return count
}
