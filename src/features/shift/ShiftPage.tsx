import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useApp } from '../../app/AppContext'
import { CHECKLIST_ITEMS, checkedCount, emptyShiftDay, isShiftComplete, setChecklistItem } from '../../domain/checklist'
import { formatDateKey, formatDateTime, formatHhmm, formatTime } from '../../domain/format'
import { localDateKey } from '../../domain/runSheet'
import type { ChecklistItemId, ShiftDay } from '../../domain/types'
import { notificationState, requestNotificationPermission, type NotificationState } from '../../services/reminders'
import { storage } from '../../services/storage'
import { PageHeader } from '../../ui/components'

export function ShiftPage() {
  const { settings, shiftLog, refresh, recheckReminders } = useApp()
  const today = localDateKey()
  const [day, setDay] = useState<ShiftDay>(() => emptyShiftDay(today, new Date().toISOString()))
  const [notif, setNotif] = useState<NotificationState>(() => notificationState())
  const [justCompleted, setJustCompleted] = useState(false)

  useEffect(() => {
    storage.getShiftDay(today).then((d) => {
      if (d) setDay(d)
    })
  }, [today])

  // Serialise toggles: each one reads the latest saved day, so quick successive ticks
  // (before React re-renders) cannot overwrite each other.
  const queue = useRef<Promise<void>>(Promise.resolve())

  function toggle(id: ChecklistItemId, checked: boolean): Promise<void> {
    const run = queue.current.then(() => applyToggle(id, checked))
    queue.current = run.catch(() => undefined)
    return run
  }

  async function applyToggle(id: ChecklistItemId, checked: boolean) {
    const now = new Date().toISOString()
    const current = (await storage.getShiftDay(today)) ?? emptyShiftDay(today, now)
    const result = setChecklistItem(current, id, checked, now)
    await storage.saveShiftDay(result.day)
    if (result.logEntry) {
      await storage.addShiftLog(result.logEntry)
      setJustCompleted(true)
    }
    setDay(result.day)
    await refresh()
    recheckReminders()
  }

  const complete = isShiftComplete(day)
  const log = [...shiftLog].sort((a, b) => b.completedAt.localeCompare(a.completedAt))

  return (
    <div className="page">
      <PageHeader title="End of shift" subtitle={formatDateKey(today)} />
      <div className="card">
        <div className="small muted">
          Reminder at <b>{formatHhmm(settings.shiftEndTime)}</b>
          {settings.remindersEnabled ? '' : ' (reminders off)'} · <Link to="/settings">Change</Link>
        </div>
        <div className="small muted">
          Notifications:{' '}
          {notif === 'granted'
            ? 'on'
            : notif === 'denied'
              ? 'blocked, so reminders show in the app'
              : notif === 'unsupported'
                ? 'not supported, so reminders show in the app'
                : 'not allowed yet'}
        </div>
        {notif === 'default' && (
          <button
            type="button"
            className="btn"
            onClick={() => void requestNotificationPermission().then(setNotif)}
          >
            🔔 Allow notifications
          </button>
        )}
      </div>

      <ul className="checklist">
        {CHECKLIST_ITEMS.map((item) => {
          const at = day.checks[item.id]
          return (
            <li key={item.id}>
              <label className={`check ${at ? 'check--on' : ''}`}>
                <input type="checkbox" checked={!!at} onChange={(e) => void toggle(item.id, e.target.checked)} />
                <span className="check__text">
                  <span className="check__label">{item.label}</span>
                  <span className="small muted">{at ? `Ticked at ${formatTime(at)}` : item.hint}</span>
                </span>
              </label>
            </li>
          )
        })}
      </ul>

      <div className={`card ${complete ? 'card--good' : ''}`} data-testid="shift-status">
        {complete ? (
          <>
            <div className="card__title">✅ Shift complete</div>
            <div className="small">Completed {formatDateTime(day.completedAt)} and logged.</div>
          </>
        ) : (
          <>
            <div className="card__title">
              {checkedCount(day)} of {CHECKLIST_ITEMS.length} done
            </div>
            <div className="small muted">The shift is complete when all three are ticked.</div>
          </>
        )}
        {justCompleted && complete && <div className="small">Nice work. Drive safe.</div>}
      </div>

      <h2 className="section-title">Shift log</h2>
      {log.length === 0 ? (
        <p className="muted">No completed shifts logged yet.</p>
      ) : (
        <ul className="list">
          {log.map((e) => (
            <li key={e.id} className="card">
              <div className="card__title">{formatDateKey(e.date)}</div>
              <div className="small muted">Completed {formatDateTime(e.completedAt)}</div>
              <ul className="small log-items">
                {e.items.map((i) => (
                  <li key={i.id}>
                    ✓ {i.label} · {formatTime(i.checkedAt)}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
