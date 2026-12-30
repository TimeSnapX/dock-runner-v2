/**
 * IndexedDB storage. Everything stays on the device.
 * Stores: photoStops, photos, mudMaps, runSheets, shiftDays, shiftLog, geocodeCache, settings.
 */
import type {
  GeocodeCacheEntry,
  MudMap,
  PhotoStop,
  RunSheet,
  Settings,
  ShiftDay,
  ShiftLogEntry,
  StoredPhoto,
} from '../domain/types'

export const DB_NAME = 'dock-runner-v2'
export const DB_VERSION = 1

export const STORES = [
  'photoStops',
  'photos',
  'mudMaps',
  'runSheets',
  'shiftDays',
  'shiftLog',
  'geocodeCache',
  'settings',
] as const
export type StoreName = (typeof STORES)[number]

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error ?? new Error('IndexedDB request failed'))
  })
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'))
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'))
  })
}

export class Storage {
  private dbPromise: Promise<IDBDatabase> | null = null
  private readonly factory: IDBFactory
  private readonly name: string

  constructor(factory: IDBFactory = indexedDB, name: string = DB_NAME) {
    this.factory = factory
    this.name = name
  }

  open(): Promise<IDBDatabase> {
    if (!this.dbPromise) {
      this.dbPromise = new Promise((resolve, reject) => {
        const r = this.factory.open(this.name, DB_VERSION)
        r.onupgradeneeded = () => {
          const db = r.result
          if (!db.objectStoreNames.contains('photoStops')) {
            const s = db.createObjectStore('photoStops', { keyPath: 'id' })
            s.createIndex('capturedAt', 'capturedAt')
            s.createIndex('runSheetId', 'runSheetId')
          }
          if (!db.objectStoreNames.contains('photos')) db.createObjectStore('photos', { keyPath: 'id' })
          if (!db.objectStoreNames.contains('mudMaps')) db.createObjectStore('mudMaps', { keyPath: 'id' })
          if (!db.objectStoreNames.contains('runSheets')) {
            db.createObjectStore('runSheets', { keyPath: 'id' }).createIndex('date', 'date')
          }
          if (!db.objectStoreNames.contains('shiftDays')) db.createObjectStore('shiftDays', { keyPath: 'date' })
          if (!db.objectStoreNames.contains('shiftLog')) db.createObjectStore('shiftLog', { keyPath: 'id' })
          if (!db.objectStoreNames.contains('geocodeCache')) db.createObjectStore('geocodeCache', { keyPath: 'key' })
          if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings', { keyPath: 'id' })
        }
        r.onsuccess = () => {
          const db = r.result
          db.onversionchange = () => {
            db.close()
            this.dbPromise = null
          }
          resolve(db)
        }
        r.onerror = () => reject(r.error ?? new Error('Could not open IndexedDB'))
        r.onblocked = () => reject(new Error('IndexedDB upgrade blocked by another open tab'))
      })
    }
    return this.dbPromise
  }

  async get<T>(store: StoreName, key: IDBValidKey): Promise<T | undefined> {
    const db = await this.open()
    return req<T | undefined>(db.transaction(store, 'readonly').objectStore(store).get(key) as IDBRequest<T | undefined>)
  }

  async getAll<T>(store: StoreName): Promise<T[]> {
    const db = await this.open()
    return req<T[]>(db.transaction(store, 'readonly').objectStore(store).getAll() as IDBRequest<T[]>)
  }

  async put<T>(store: StoreName, value: T): Promise<void> {
    const db = await this.open()
    const tx = db.transaction(store, 'readwrite')
    tx.objectStore(store).put(value)
    await txDone(tx)
  }

  async putMany<T>(store: StoreName, values: T[]): Promise<void> {
    const db = await this.open()
    const tx = db.transaction(store, 'readwrite')
    for (const v of values) tx.objectStore(store).put(v)
    await txDone(tx)
  }

  async delete(store: StoreName, key: IDBValidKey): Promise<void> {
    const db = await this.open()
    const tx = db.transaction(store, 'readwrite')
    tx.objectStore(store).delete(key)
    await txDone(tx)
  }

  async clear(store: StoreName): Promise<void> {
    const db = await this.open()
    const tx = db.transaction(store, 'readwrite')
    tx.objectStore(store).clear()
    await txDone(tx)
  }

  /** Run writes across several stores atomically. */
  async write(stores: StoreName[], fn: (tx: IDBTransaction) => void): Promise<void> {
    const db = await this.open()
    const tx = db.transaction(stores, 'readwrite')
    fn(tx)
    await txDone(tx)
  }

  // Typed helpers -----------------------------------------------------------

  getPhotoStops = () => this.getAll<PhotoStop>('photoStops')
  getPhotoStop = (id: string) => this.get<PhotoStop>('photoStops', id)
  savePhotoStop = (s: PhotoStop) => this.put('photoStops', s)
  getPhoto = (id: string) => this.get<StoredPhoto>('photos', id)
  savePhoto = (p: StoredPhoto) => this.put('photos', p)

  /** Delete a stop and its photo, and unlink it from any run sheet. */
  async deletePhotoStop(id: string): Promise<void> {
    const stop = await this.getPhotoStop(id)
    const sheets = await this.getAll<RunSheet>('runSheets')
    await this.write(['photoStops', 'photos', 'runSheets'], (tx) => {
      tx.objectStore('photoStops').delete(id)
      if (stop?.photoId) tx.objectStore('photos').delete(stop.photoId)
      for (const sheet of sheets) {
        if (!sheet.stops.some((s) => s.photoStopIds.includes(id))) continue
        tx.objectStore('runSheets').put({
          ...sheet,
          stops: sheet.stops.map((s) => ({ ...s, photoStopIds: s.photoStopIds.filter((p) => p !== id) })),
        })
      }
    })
  }

  getMudMaps = () => this.getAll<MudMap>('mudMaps')
  getMudMap = (id: string) => this.get<MudMap>('mudMaps', id)
  saveMudMap = (m: MudMap) => this.put('mudMaps', m)

  async deleteMudMap(m: MudMap): Promise<void> {
    await this.write(['mudMaps', 'photos'], (tx) => {
      const r = tx.objectStore('mudMaps').get(m.id) as IDBRequest<MudMap | undefined>
      r.onsuccess = () => {
        tx.objectStore('mudMaps').delete(m.id)
        for (const p of (r.result ?? m).photoIds) tx.objectStore('photos').delete(p)
      }
    })
  }

  getRunSheets = () => this.getAll<RunSheet>('runSheets')
  getRunSheet = (id: string) => this.get<RunSheet>('runSheets', id)
  saveRunSheet = (s: RunSheet) => this.put('runSheets', s)

  /** Delete a run sheet and unlink its photo stops. */
  async deleteRunSheet(id: string): Promise<void> {
    const stops = await this.getPhotoStops()
    await this.write(['runSheets', 'photoStops', 'photos'], (tx) => {
      const sheetReq = tx.objectStore('runSheets').get(id) as IDBRequest<RunSheet | undefined>
      sheetReq.onsuccess = () => {
        for (const w of sheetReq.result?.weighings ?? []) {
          if (w.docketPhotoId) tx.objectStore('photos').delete(w.docketPhotoId)
        }
      }
      tx.objectStore('runSheets').delete(id)
      for (const s of stops) {
        if (s.runSheetId === id) tx.objectStore('photoStops').put({ ...s, runSheetId: null, runStopId: null })
      }
    })
  }

  getShiftDay = (date: string) => this.get<ShiftDay>('shiftDays', date)
  getShiftDays = () => this.getAll<ShiftDay>('shiftDays')
  saveShiftDay = (d: ShiftDay) => this.put('shiftDays', d)
  getShiftLog = () => this.getAll<ShiftLogEntry>('shiftLog')
  addShiftLog = (e: ShiftLogEntry) => this.put('shiftLog', e)

  getGeocode = (key: string) => this.get<GeocodeCacheEntry>('geocodeCache', key)
  saveGeocode = (e: GeocodeCacheEntry) => this.put('geocodeCache', e)

  getSettings = () => this.get<Settings>('settings', 'app')
  saveSettings = (s: Settings) => this.put('settings', s)
}

export const storage = new Storage()
