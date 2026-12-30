import { useRef, useState } from 'react'
import { useApp } from '../../app/AppContext'
import { photoStopsCsv, safeFileName } from '../../domain/exporters'
import { isValidShiftEndTime } from '../../domain/checklist'
import { DEFAULT_SERVICE_AREA, validateServiceArea } from '../../domain/serviceArea'
import type { ServiceArea, Settings } from '../../domain/types'
import { exportBackup, importBackup, parseBackup } from '../../services/backup'
import { shareOrDownload } from '../../services/share'
import { storage } from '../../services/storage'
import { Field, PageHeader } from '../../ui/components'
import { InstallButton } from '../../ui/InstallButton'
import { MiniMap } from '../../ui/MiniMap'

export function SettingsPage() {
  const { settings, saveSettings, refresh, photoStops } = useApp()
  const [draft, setDraft] = useState<Settings>(settings)
  const [area, setArea] = useState<Record<'north' | 'south' | 'west' | 'east', string>>({
    north: String(settings.serviceArea.north),
    south: String(settings.serviceArea.south),
    west: String(settings.serviceArea.west),
    east: String(settings.serviceArea.east),
  })
  const [msg, setMsg] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)


  const parsedArea: ServiceArea = {
    name: draft.serviceArea.name,
    north: Number(area.north),
    south: Number(area.south),
    west: Number(area.west),
    east: Number(area.east),
  }

  async function save() {
    if (!isValidShiftEndTime(draft.shiftEndTime)) {
      setMsg('Shift end time must be a time like 17:30.')
      return
    }
    const areaErr = validateServiceArea(parsedArea)
    if (areaErr) {
      setMsg(areaErr)
      return
    }
    await saveSettings({ ...draft, serviceArea: parsedArea })
    setMsg('Settings saved.')
  }

  async function backup() {
    const b = await exportBackup(storage, new Date().toISOString())
    const name = `dock-runner-v2-backup-${new Date().toISOString().slice(0, 10)}.json`
    await shareOrDownload(new Blob([JSON.stringify(b)], { type: 'application/json' }), name, 'Dock Runner V2 backup')
  }

  async function restore(file: File | null) {
    if (!file) return
    try {
      const b = parseBackup(await file.text())
      const n = await importBackup(storage, b)
      await refresh()
      setMsg(`Restored ${n} records from the backup.`)
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Could not read that backup.')
    }
  }

  async function exportStops() {
    const csv = photoStopsCsv(photoStops)
    await shareOrDownload(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `${safeFileName('photo-stops')}.csv`, 'Photo stops')
  }

  return (
    <div className="page">
      <PageHeader title="Settings" back="/" />
      <InstallButton />

      <h2 className="section-title">Driver</h2>
      <Field label="Driver name">
        <input type="text" value={draft.driverName} onChange={(e) => setDraft({ ...draft, driverName: e.target.value })} />
      </Field>
      <Field label="Default truck / rego">
        <input type="text" value={draft.defaultTruck} onChange={(e) => setDraft({ ...draft, defaultTruck: e.target.value })} />
      </Field>

      <h2 className="section-title">End-of-shift reminder</h2>
      <Field label="Shift end time">
        <input type="time" value={draft.shiftEndTime} onChange={(e) => setDraft({ ...draft, shiftEndTime: e.target.value })} />
      </Field>
      <label className="check">
        <input type="checkbox" checked={draft.remindersEnabled} onChange={(e) => setDraft({ ...draft, remindersEnabled: e.target.checked })} />
        <span className="check__text">
          <span className="check__label">Remind me at shift end</span>
        </span>
      </label>
      <p className="fine muted">
        Reminders appear as a notification if allowed, and always as a prompt in the app. A web app can't reliably wake itself when it is
        closed, so if the app was closed at shift end, the prompt appears the next time you open it.
      </p>

      <h2 className="section-title">Service area</h2>
      <Field label="Name">
        <input type="text" value={draft.serviceArea.name} onChange={(e) => setDraft({ ...draft, serviceArea: { ...draft.serviceArea, name: e.target.value } })} />
      </Field>
      <div className="grid2">
        {(['north', 'south', 'west', 'east'] as const).map((k) => (
          <Field key={k} label={`${k[0]!.toUpperCase()}${k.slice(1)} edge`}>
            <input type="number" step="0.01" inputMode="decimal" value={area[k]} onChange={(e) => setArea({ ...area, [k]: e.target.value })} />
          </Field>
        ))}
      </div>
      {!validateServiceArea(parsedArea) && <MiniMap markers={[]} area={parsedArea} height={200} />}
      <button
        type="button"
        className="btn"
        onClick={() => {
          setDraft({ ...draft, serviceArea: { ...DEFAULT_SERVICE_AREA } })
          setArea({
            north: String(DEFAULT_SERVICE_AREA.north),
            south: String(DEFAULT_SERVICE_AREA.south),
            west: String(DEFAULT_SERVICE_AREA.west),
            east: String(DEFAULT_SERVICE_AREA.east),
          })
        }}
      >
        Reset to default area
      </button>

      <h2 className="section-title">Address lookup</h2>
      <label className="check">
        <input type="checkbox" checked={draft.autoGeocode} onChange={(e) => setDraft({ ...draft, autoGeocode: e.target.checked })} />
        <span className="check__text">
          <span className="check__label">Look up addresses automatically</span>
        </span>
      </label>
      <Field label="Contact email for OpenStreetMap (optional)" hint="Sent to Nominatim to identify the app, as its usage policy asks.">
        <input type="email" value={draft.geocodeEmail} onChange={(e) => setDraft({ ...draft, geocodeEmail: e.target.value })} />
      </Field>

      {msg && <p className="notice">{msg}</p>}
      <button type="button" className="btn btn--primary btn--big" onClick={() => void save()}>
        Save settings
      </button>

      <h2 className="section-title">Backup</h2>
      <p className="fine muted">All data is stored only on this device. Back it up before clearing browser data or changing phones.</p>
      <div className="row row--wrap">
        <button type="button" className="btn" onClick={() => void backup()}>
          Download backup
        </button>
        <button type="button" className="btn" onClick={() => fileRef.current?.click()}>
          Restore backup
        </button>
        <button type="button" className="btn" onClick={() => void exportStops()}>
          Photo stops CSV
        </button>
        <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => void restore(e.target.files?.[0] ?? null)} />
      </div>

      <h2 className="section-title">About</h2>
      <p className="fine muted">
        Dock Runner V2 · version 0.1.0 · Map data and address lookups © OpenStreetMap contributors. Not published.
      </p>
    </div>
  )
}
