/* eslint-disable react-refresh/only-export-components */
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { seedMudMaps } from '../domain/mudMap'
import { reflagStop } from '../domain/photoStop'
import type {
  MudMap,
  PhotoStop,
  RunSheet,
  Settings,
  ShiftDay,
  ShiftLogEntry,
  StoredPhoto,
} from '../domain/types'
import { ReverseGeocoder } from '../services/geocoding'
import { ReminderService } from '../services/reminders'
import { mergeSettings } from '../services/settings'
import { storage } from '../services/storage'

export interface AppData {
  ready: boolean
  error: string | null
  settings: Settings
  photoStops: PhotoStop[]
  mudMaps: MudMap[]
  runSheets: RunSheet[]
  shiftDays: ShiftDay[]
  shiftLog: ShiftLogEntry[]
  endOfShiftPrompt: boolean
  geocoder: ReverseGeocoder
  refresh: () => Promise<void>
  saveSettings: (s: Settings) => Promise<void>
  dismissPrompt: () => void
  recheckReminders: () => void
}

// One geocoder for the app so the 1 request/second queue is shared by every screen.
const geocoder = new ReverseGeocoder({
  store: storage,
  email: () => settingsEmail,
})
let settingsEmail = ''

const Ctx = createContext<AppData | null>(null)

export function AppProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [settings, setSettings] = useState<Settings>(() => mergeSettings(undefined))
  const [photoStops, setPhotoStops] = useState<PhotoStop[]>([])
  const [mudMaps, setMudMaps] = useState<MudMap[]>([])
  const [runSheets, setRunSheets] = useState<RunSheet[]>([])
  const [shiftDays, setShiftDays] = useState<ShiftDay[]>([])
  const [shiftLog, setShiftLog] = useState<ShiftLogEntry[]>([])
  const [endOfShiftPrompt, setEndOfShiftPrompt] = useState(false)
  const [promptDismissed, setPromptDismissed] = useState(false)
  const settingsRef = useRef(settings)
  const reminderRef = useRef<ReminderService | null>(null)


  const refresh = useCallback(async () => {
    const [stops, maps, sheets, days, log] = await Promise.all([
      storage.getPhotoStops(),
      storage.getMudMaps(),
      storage.getRunSheets(),
      storage.getShiftDays(),
      storage.getShiftLog(),
    ])
    setPhotoStops(stops)
    setMudMaps(maps)
    setRunSheets(sheets)
    setShiftDays(days)
    setShiftLog(log)
  }, [])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        let s = mergeSettings(await storage.getSettings())
        if (!s.seededMudMaps) {
          const existing = await storage.getMudMaps()
          if (existing.length === 0) await storage.putMany('mudMaps', seedMudMaps(new Date().toISOString()))
          s = { ...s, seededMudMaps: true }
          await storage.saveSettings(s)
        }
        if (cancelled) return
        settingsRef.current = s
        settingsEmail = s.geocodeEmail
        setSettings(s)
        await refresh()
        if (!cancelled) setReady(true)
      } catch (e) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : 'Could not open on-device storage.')
          setReady(true)
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [refresh])

  useEffect(() => {
    if (!ready) return
    const svc = new ReminderService({
      getSettings: () => settingsRef.current,
      getShiftDay: (date) => storage.getShiftDay(date),
      onPrompt: (show) => setEndOfShiftPrompt(show),
    })
    reminderRef.current = svc
    svc.start()
    return () => {
      svc.stop()
      reminderRef.current = null
    }
  }, [ready])

  const saveSettings = useCallback(
    async (next: Settings) => {
      const areaChanged = JSON.stringify(next.serviceArea) !== JSON.stringify(settingsRef.current.serviceArea)
      await storage.saveSettings(next)
      settingsRef.current = next
      settingsEmail = next.geocodeEmail
      setSettings(next)
      if (areaChanged) {
        const stops = await storage.getPhotoStops()
        await storage.putMany(
          'photoStops',
          stops.map((s) => reflagStop(s, next.serviceArea)),
        )
        await refresh()
      }
      void reminderRef.current?.check()
    },
    [refresh],
  )

  const value: AppData = {
    ready,
    error,
    settings,
    photoStops,
    mudMaps,
    runSheets,
    shiftDays,
    shiftLog,
    endOfShiftPrompt: endOfShiftPrompt && !promptDismissed,
    geocoder,
    refresh,
    saveSettings,
    dismissPrompt: () => setPromptDismissed(true),
    recheckReminders: () => void reminderRef.current?.check(),
  }

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useApp(): AppData {
  const v = useContext(Ctx)
  if (!v) throw new Error('useApp must be used inside AppProvider')
  return v
}

/** Object URL for a stored photo, revoked on unmount. */
export function usePhotoUrl(photoId: string | null | undefined): string | null {
  const [entry, setEntry] = useState<{ id: string; url: string } | null>(null)
  useEffect(() => {
    if (!photoId) return
    let alive = true
    let created: string | null = null
    storage
      .getPhoto(photoId)
      .then((p: StoredPhoto | undefined) => {
        if (!alive || !p) return
        created = URL.createObjectURL(p.blob)
        setEntry({ id: photoId, url: created })
      })
      .catch(() => undefined)
    return () => {
      alive = false
      if (created) URL.revokeObjectURL(created)
    }
  }, [photoId])
  return entry && photoId && entry.id === photoId ? entry.url : null
}
