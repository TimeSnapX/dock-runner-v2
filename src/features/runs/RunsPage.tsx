import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useApp } from '../../app/AppContext'
import { formatDateKey } from '../../domain/format'
import { createRunSheet, localDateKey, sortSheetsNewestFirst, summariseRun } from '../../domain/runSheet'
import { storage } from '../../services/storage'
import { Empty, Field, PageHeader, Sheet } from '../../ui/components'

export function RunsPage() {
  const { runSheets, settings, refresh } = useApp()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [runName, setRunName] = useState('')
  const [date, setDate] = useState(localDateKey())
  const [truck, setTruck] = useState(settings.defaultTruck)
  const sheets = useMemo(() => sortSheetsNewestFirst(runSheets), [runSheets])

  async function create() {
    const sheet = createRunSheet({ runName, date, truck, driver: settings.driverName }, new Date().toISOString())
    await storage.saveRunSheet(sheet)
    await refresh()
    setOpen(false)
    navigate(`/runs/${sheet.id}`)
  }

  return (
    <div className="page">
      <PageHeader title="E-run sheets" subtitle="Digital run sheets for each day" />
      <button
        type="button"
        className="btn btn--primary btn--big"
        onClick={() => {
          setTruck(settings.defaultTruck)
          setDate(localDateKey())
          setOpen(true)
        }}
      >
        ＋ New run sheet
      </button>
      {sheets.length === 0 ? (
        <Empty>No run sheets yet. Create one for today's run.</Empty>
      ) : (
        <ul className="list">
          {sheets.map((s) => {
            const sum = summariseRun(s)
            return (
              <li key={s.id}>
                <Link to={`/runs/${s.id}`} className="card">
                  <div className="card__title">
                    {s.runName} {s.closedAt && <span className="badge">Closed</span>}
                  </div>
                  <div className="muted small">
                    {formatDateKey(s.date)}
                    {s.truck ? ` · ${s.truck}` : ''}
                  </div>
                  <div className="small">
                    {sum.done}/{sum.total} done · ✅ {sum.delivered} · ◐ {sum.partial} · ✖ {sum.failed}
                  </div>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
      {open && (
        <Sheet title="New run sheet" onClose={() => setOpen(false)}>
          <Field label="Run name / number">
            <input type="text" value={runName} onChange={(e) => setRunName(e.target.value)} placeholder="e.g. Run 12" autoFocus />
          </Field>
          <Field label="Date">
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label="Truck / rego">
            <input type="text" value={truck} onChange={(e) => setTruck(e.target.value)} />
          </Field>
          <button type="button" className="btn btn--primary btn--big" onClick={() => void create()}>
            Create run sheet
          </button>
        </Sheet>
      )}
    </div>
  )
}
