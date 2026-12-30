/**
 * End-of-shift reminders.
 *
 * A web app cannot reliably wake itself at a set time when it is closed, so this service:
 * - while the app is open, fires at the shift-end time (timer) and shows a system notification
 *   through the service worker when notification permission is granted;
 * - whenever the app is opened or brought back to the foreground after the shift end, checks again;
 * - always raises an in-app prompt (banner) as the fallback when notifications are unavailable.
 * Where the browser supports the (experimental) Notification Triggers API, the notification is
 * also scheduled ahead of time so it can appear while the app is closed.
 */
import { isShiftComplete, msUntilNextShiftEnd, shouldPromptEndOfShift } from '../domain/checklist'
import { localDateKey } from '../domain/runSheet'
import type { ShiftDay } from '../domain/types'

export type NotificationState = 'unsupported' | 'default' | 'granted' | 'denied'

export interface ReminderSettings {
  remindersEnabled: boolean
  shiftEndTime: string
}

export interface ReminderDeps {
  getSettings: () => ReminderSettings
  getShiftDay: (date: string) => Promise<ShiftDay | undefined>
  onPrompt: (show: boolean) => void
  now?: () => Date
  win?: Window
}

export const REMINDER_TAG = 'drv2-end-of-shift'
export const REMINDER_TITLE = 'End of shift checks'
export const REMINDER_BODY =
  'Charge the electric pallet jacks, remove all pallets from the truck, and park suitably at the depot.'

function notificationApi(win: Window): typeof Notification | null {
  const api = (win as unknown as { Notification?: typeof Notification }).Notification
  return typeof api === 'function' ? api : null
}

export function notificationState(win: Window = window): NotificationState {
  const api = notificationApi(win)
  return api ? api.permission : 'unsupported'
}

export async function requestNotificationPermission(win: Window = window): Promise<NotificationState> {
  const api = notificationApi(win)
  if (!api) return 'unsupported'
  try {
    return await api.requestPermission()
  } catch {
    return api.permission
  }
}

interface TimestampTriggerInit {
  timestamp: number
}
type TimestampTriggerCtor = new (init: TimestampTriggerInit) => unknown

async function showReminderNotification(win: Window, timestamp?: number): Promise<boolean> {
  if (notificationState(win) !== 'granted') return false
  const options: NotificationOptions & { showTrigger?: unknown } = {
    body: REMINDER_BODY,
    tag: REMINDER_TAG,
    icon: `${import.meta.env.BASE_URL}icon-192.png`,
    badge: `${import.meta.env.BASE_URL}icon-192.png`,
  }
  if (timestamp) {
    const Trigger = (win as unknown as { TimestampTrigger?: TimestampTriggerCtor }).TimestampTrigger
    if (!Trigger) return false
    options.showTrigger = new Trigger({ timestamp })
  }
  try {
    if ('serviceWorker' in win.navigator) {
      const reg = await win.navigator.serviceWorker.getRegistration()
      if (reg) {
        await reg.showNotification(REMINDER_TITLE, options)
        return true
      }
    }
    if (timestamp) return false
    const api = notificationApi(win)
    if (!api) return false
    new api(REMINDER_TITLE, options)
    return true
  } catch {
    return false
  }
}

/** Best effort: schedule a notification for the next shift end if Notification Triggers exist. */
export async function scheduleTriggeredReminder(win: Window, at: number): Promise<boolean> {
  if (!('TimestampTrigger' in win)) return false
  return showReminderNotification(win, at)
}

export class ReminderService {
  private timer: ReturnType<typeof setTimeout> | null = null
  private stopped = true
  private lastNotifiedDate: string | null = null
  private readonly deps: ReminderDeps
  private readonly win: Window

  constructor(deps: ReminderDeps) {
    this.deps = deps
    this.win = deps.win ?? window
  }

  private get now() {
    return this.deps.now ?? (() => new Date())
  }

  start(): void {
    if (!this.stopped) return
    this.stopped = false
    this.win.document.addEventListener('visibilitychange', this.onVisible)
    this.win.addEventListener('focus', this.onVisible)
    void this.check()
  }

  stop(): void {
    this.stopped = true
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.win.document.removeEventListener('visibilitychange', this.onVisible)
    this.win.removeEventListener('focus', this.onVisible)
  }

  private onVisible = () => {
    if (this.win.document.visibilityState === 'visible') void this.check()
  }

  /** Re-evaluate the prompt and (re)arm the timer. Call after settings or checklist changes. */
  async check(): Promise<boolean> {
    if (this.stopped) return false
    const now = this.now()
    const settings = this.deps.getSettings()
    const date = localDateKey(now)
    const today = (await this.deps.getShiftDay(date).catch(() => undefined)) ?? null
    const show = shouldPromptEndOfShift(now, settings, today)
    this.deps.onPrompt(show)
    if (show && this.lastNotifiedDate !== date) {
      this.lastNotifiedDate = date
      void showReminderNotification(this.win)
    }
    this.armTimer(now, settings)
    if (settings.remindersEnabled && !(today && isShiftComplete(today))) {
      void scheduleTriggeredReminder(this.win, now.getTime() + msUntilNextShiftEnd(now, settings.shiftEndTime))
    }
    return show
  }

  private armTimer(now: Date, settings: ReminderSettings) {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    if (!settings.remindersEnabled) return
    // Cap at 1 hour so clock changes and sleeping devices are picked up on the next tick.
    const delay = Math.min(msUntilNextShiftEnd(now, settings.shiftEndTime) + 500, 60 * 60 * 1000)
    this.timer = setTimeout(() => void this.check(), delay)
  }
}
