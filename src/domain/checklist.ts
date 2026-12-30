import { newId } from './photoStop'
import type { ChecklistItem, ChecklistItemId, ShiftDay, ShiftLogEntry } from './types'

export const CHECKLIST_ITEMS: ChecklistItem[] = [
  { id: 'charge-jacks', label: 'Charge the electric pallet jacks', hint: 'Plug in every electric pallet jack used today.' },
  { id: 'remove-pallets', label: 'Remove all pallets from the truck', hint: 'Check the back and sides of the truck for pallets.' },
  { id: 'park-depot', label: 'Park suitably at the depot', hint: 'Park in the right spot at the depot, ready for the next shift.' },
]

export function emptyShiftDay(date: string, now: string): ShiftDay {
  return { date, checks: {}, completedAt: null, updatedAt: now }
}

export function isShiftComplete(day: ShiftDay): boolean {
  return CHECKLIST_ITEMS.every((item) => typeof day.checks[item.id] === 'string')
}

export function checkedCount(day: ShiftDay): number {
  return CHECKLIST_ITEMS.filter((item) => typeof day.checks[item.id] === 'string').length
}

export interface ToggleResult {
  day: ShiftDay
  /** Set when this toggle completed the shift (so it can be logged once). */
  logEntry: ShiftLogEntry | null
}

export function setChecklistItem(day: ShiftDay, id: ChecklistItemId, checked: boolean, now: string): ToggleResult {
  const checks = { ...day.checks }
  if (checked) checks[id] = checks[id] ?? now
  else delete checks[id]
  const next: ShiftDay = { ...day, checks, updatedAt: now }
  const complete = isShiftComplete(next)
  if (complete && !day.completedAt) {
    next.completedAt = now
    return {
      day: next,
      logEntry: {
        id: newId('shift'),
        date: day.date,
        completedAt: now,
        items: CHECKLIST_ITEMS.map((item) => ({ id: item.id, label: item.label, checkedAt: checks[item.id] ?? now })),
      },
    }
  }
  if (!complete) next.completedAt = null
  return { day: next, logEntry: null }
}

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/

export function isValidShiftEndTime(v: string): boolean {
  return HHMM.test(v)
}

/** The shift-end moment on the same local day as `now`. */
export function shiftEndOn(now: Date, hhmm: string): Date {
  const m = hhmm.match(HHMM)
  const h = m ? Number(m[1]) : 17
  const min = m ? Number(m[2]) : 0
  const d = new Date(now)
  d.setHours(h, min, 0, 0)
  return d
}

export function isPastShiftEnd(now: Date, hhmm: string): boolean {
  return now.getTime() >= shiftEndOn(now, hhmm).getTime()
}

/** Milliseconds until the next shift end (today if still ahead, otherwise tomorrow). */
export function msUntilNextShiftEnd(now: Date, hhmm: string): number {
  const today = shiftEndOn(now, hhmm)
  if (today.getTime() > now.getTime()) return today.getTime() - now.getTime()
  const tomorrow = new Date(today)
  tomorrow.setDate(tomorrow.getDate() + 1)
  return tomorrow.getTime() - now.getTime()
}

/** Show the in-app prompt when reminders are on, the shift end has passed and today is not complete. */
export function shouldPromptEndOfShift(
  now: Date,
  settings: { remindersEnabled: boolean; shiftEndTime: string },
  today: ShiftDay | null,
): boolean {
  if (!settings.remindersEnabled) return false
  if (!isPastShiftEnd(now, settings.shiftEndTime)) return false
  return !(today && isShiftComplete(today))
}
