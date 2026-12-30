import { newId } from './photoStop'
import type { RunSheet, RunStop, StopStatus } from './types'

export const STOP_STATUSES: StopStatus[] = ['pending', 'delivered', 'partial', 'failed']

export const STATUS_LABEL: Record<StopStatus, string> = {
  pending: 'Pending',
  delivered: 'Delivered',
  partial: 'Partial',
  failed: 'Failed',
}

export function isStopStatus(v: unknown): v is StopStatus {
  return typeof v === 'string' && (STOP_STATUSES as string[]).includes(v)
}

/** Local calendar date as YYYY-MM-DD. */
export function localDateKey(d: Date = new Date()): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function createRunSheet(
  input: { runName: string; date?: string; truck?: string; driver?: string },
  now: string,
): RunSheet {
  return {
    id: newId('run'),
    runName: input.runName.trim() || 'Run',
    date: input.date || localDateKey(),
    truck: input.truck?.trim() ?? '',
    driver: input.driver?.trim() ?? '',
    notes: '',
    stops: [],
    createdAt: now,
    updatedAt: now,
    closedAt: null,
  }
}

export function createRunStop(
  input: { name: string; address?: string; lat?: number | null; lng?: number | null; mudMapId?: string | null },
  now: string,
): RunStop {
  return {
    id: newId('rstop'),
    name: input.name.trim() || 'Stop',
    address: input.address?.trim() ?? '',
    lat: input.lat ?? null,
    lng: input.lng ?? null,
    status: 'pending',
    notes: '',
    photoStopIds: [],
    mudMapId: input.mudMapId ?? null,
    statusAt: null,
    history: [{ status: 'pending', at: now }],
    createdAt: now,
  }
}

export function addRunStop(sheet: RunSheet, stop: RunStop, now: string): RunSheet {
  return { ...sheet, stops: [...sheet.stops, stop], updatedAt: now }
}

export function updateRunStop(sheet: RunSheet, stopId: string, patch: Partial<RunStop>, now: string): RunSheet {
  return {
    ...sheet,
    stops: sheet.stops.map((s) => (s.id === stopId ? { ...s, ...patch, id: s.id } : s)),
    updatedAt: now,
  }
}

export function setStopStatus(sheet: RunSheet, stopId: string, status: StopStatus, now: string): RunSheet {
  return {
    ...sheet,
    stops: sheet.stops.map((s) => {
      if (s.id !== stopId || s.status === status) return s
      return {
        ...s,
        status,
        statusAt: status === 'pending' ? null : now,
        history: [...s.history, { status, at: now }],
      }
    }),
    updatedAt: now,
  }
}

export function removeRunStop(sheet: RunSheet, stopId: string, now: string): RunSheet {
  return { ...sheet, stops: sheet.stops.filter((s) => s.id !== stopId), updatedAt: now }
}

export function moveRunStop(sheet: RunSheet, stopId: string, direction: -1 | 1, now: string): RunSheet {
  const i = sheet.stops.findIndex((s) => s.id === stopId)
  const j = i + direction
  if (i < 0 || j < 0 || j >= sheet.stops.length) return sheet
  const stops = [...sheet.stops]
  const a = stops[i]!
  stops[i] = stops[j]!
  stops[j] = a
  return { ...sheet, stops, updatedAt: now }
}

/** Link a photo stop to a run stop (no duplicates). */
export function linkPhotoStop(sheet: RunSheet, stopId: string, photoStopId: string, now: string): RunSheet {
  return {
    ...sheet,
    stops: sheet.stops.map((s) =>
      s.id === stopId && !s.photoStopIds.includes(photoStopId)
        ? { ...s, photoStopIds: [...s.photoStopIds, photoStopId] }
        : s,
    ),
    updatedAt: now,
  }
}

export function unlinkPhotoStop(sheet: RunSheet, stopId: string, photoStopId: string, now: string): RunSheet {
  return {
    ...sheet,
    stops: sheet.stops.map((s) =>
      s.id === stopId ? { ...s, photoStopIds: s.photoStopIds.filter((p) => p !== photoStopId) } : s,
    ),
    updatedAt: now,
  }
}

export type RunSummary = Record<StopStatus, number> & { total: number; done: number }

export function summariseRun(sheet: RunSheet): RunSummary {
  const sum: RunSummary = { pending: 0, delivered: 0, partial: 0, failed: 0, total: sheet.stops.length, done: 0 }
  for (const s of sheet.stops) sum[s.status] += 1
  sum.done = sum.total - sum.pending
  return sum
}

export function sortSheetsNewestFirst(sheets: RunSheet[]): RunSheet[] {
  return [...sheets].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
}
