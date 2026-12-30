import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useApp, usePhotoUrl } from '../../app/AppContext'
import { runSheetCsv, runSheetHtml, safeFileName, type PrintablePhoto } from '../../domain/exporters'
import { formatDateTime, formatTime } from '../../domain/format'
import { formatLatLng } from '../../domain/geo'
import { LOCATION_SOURCE_LABEL } from '../../domain/photoStop'
import {
  addRunStop,
  createRunStop,
  linkPhotoStop,
  moveRunStop,
  removeRunStop,
  setStopStatus,
  STATUS_LABEL,
  STOP_STATUSES,
  summariseRun,
  unlinkPhotoStop,
  updateRunStop,
} from '../../domain/runSheet'
import type { PhotoStop, RunSheet, RunStop, StopStatus } from '../../domain/types'
import { blobToDataUrl } from '../../services/photos'
import { openPrintable, shareOrDownload } from '../../services/share'
import { storage } from '../../services/storage'
import { updateRun } from '../../services/runEdits'
import { Badge, ConfirmButton, Empty, Field, PageHeader, Sheet } from '../../ui/components'
import { PlacePicker } from '../mudmaps/PlacePicker'
import { RunPalletTotals, RunWeighbridge, StopPallets } from './RunLoad'
import type { MudMap } from '../../domain/types'

function LinkedPhoto({ stop }: { stop: PhotoStop }) {
  const url = usePhotoUrl(stop.photoId)
  return (
    <Link to={`/stops/${stop.id}`} className="linked-photo">
      {url ? <img src={url} alt="" /> : <span className="thumb thumb--empty">📍</span>}
      <span className="small">
        {formatTime(stop.capturedAt)}
        <br />
        <span className="muted">{LOCATION_SOURCE_LABEL[stop.locationSource]}</span>
        {stop.outsideServiceArea && (
          <>
            <br />
            <span className="warn-text">Outside area</span>
          </>
        )}
      </span>
    </Link>
  )
}

export function RunDetailPage() {
  const { id = '' } = useParams()
  const { runSheets, photoStops, mudMaps, refresh } = useApp()
  const navigate = useNavigate()
  const sheet = runSheets.find((r) => r.id === id)
  const [adding, setAdding] = useState(false)
  const [stopName, setStopName] = useState('')
  const [stopAddress, setStopAddress] = useState('')
  const [mudMapId, setMudMapId] = useState('')
  const [linkFor, setLinkFor] = useState<RunStop | null>(null)
  const [picker, setPicker] = useState<{ runStopId: string | null } | null>(null)
  const [editing, setEditing] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)

  const stopsById = useMemo(() => new Map(photoStops.map((p) => [p.id, p])), [photoStops])

  if (!sheet) {
    return (
      <div className="page">
        <PageHeader title="Run sheet" back="/runs" />
        {<Empty>This run sheet was not found.</Empty>}
      </div>
    )
  }
  const current: RunSheet = sheet

  async function save(next: RunSheet) {
    // Ordinary stop and run edits must not replace saved pallet or weighbridge records.
    await updateRun(storage, next.id, (latest) => ({
      ...next,
      ...(latest.weighings ? { weighings: latest.weighings } : {}),
      stops: next.stops.map((st) => {
        const pallets = latest.stops.find((x) => x.id === st.id)?.pallets;
        return pallets ? { ...st, pallets } : st;
      }),
    }));
    await refresh();
  }

  async function addStop() {
    const mm = mudMaps.find((m) => m.id === mudMapId)
    const name = stopName.trim() || mm?.name || ''
    if (!name) {
      setMsg('Enter a stop name or pick a mud map.')
      return
    }
    const stop = createRunStop(
      { name, address: stopAddress.trim() || mm?.address || '', lat: mm?.lat ?? null, lng: mm?.lng ?? null, mudMapId: mm?.id ?? null },
      new Date().toISOString(),
    )
    await save(addRunStop(current, stop, new Date().toISOString()))
    setStopName('')
    setStopAddress('')
    setMudMapId('')
    setMsg(null)
    setAdding(false)
  }

  async function pickPlace(place: MudMap) {
    if (!picker) return
    if (picker.runStopId === null) {
      setMudMapId(place.id)
    } else {
      const fresh = await storage.getRunSheet(current.id)
      if (fresh) {
        await save(updateRunStop(fresh, picker.runStopId, {
          mudMapId: place.id,
          name: place.name,
          address: place.address,
          lat: place.lat,
          lng: place.lng,
        }, new Date().toISOString()))
      }
    }
    setPicker(null)
  }

  async function removeStop(stop: RunStop) {
    const now = new Date().toISOString()
    for (const pid of stop.photoStopIds) {
      const p = stopsById.get(pid)
      if (p) await storage.savePhotoStop({ ...p, runSheetId: null, runStopId: null })
    }
    await save(removeRunStop(current, stop.id, now))
  }

  async function linkExisting(runStop: RunStop, photo: PhotoStop) {
    const now = new Date().toISOString()
    if (photo.runSheetId && photo.runStopId && photo.runSheetId !== current.id) {
      const other = await storage.getRunSheet(photo.runSheetId)
      if (other) await storage.saveRunSheet(unlinkPhotoStop(other, photo.runStopId, photo.id, now))
    } else if (photo.runSheetId === current.id && photo.runStopId && photo.runStopId !== runStop.id) {
      await storage.saveRunSheet(unlinkPhotoStop(current, photo.runStopId, photo.id, now))
    }
    const fresh = (await storage.getRunSheet(current.id)) ?? current
    await storage.saveRunSheet(linkPhotoStop(fresh, runStop.id, photo.id, now))
    await storage.savePhotoStop({ ...photo, runSheetId: current.id, runStopId: runStop.id })
    await refresh()
    setLinkFor(null)
  }

  async function unlink(runStop: RunStop, photoId: string) {
    const now = new Date().toISOString()
    await storage.saveRunSheet(unlinkPhotoStop(current, runStop.id, photoId, now))
    const p = stopsById.get(photoId)
    if (p) await storage.savePhotoStop({ ...p, runSheetId: null, runStopId: null })
    await refresh()
  }

  const base = `${safeFileName(current.runName)}-${current.date}`

  async function exportCsv() {
    const latest = (await storage.getRunSheet(current.id)) ?? current
    const csv = runSheetCsv(latest, stopsById)
    const r = await shareOrDownload(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `${base}.csv`, 'Run sheet CSV')
    setMsg(r === 'failed' ? 'Could not export the CSV.' : null)
  }

  async function buildHtml(): Promise<string> {
    const photos = new Map<string, PrintablePhoto>()
    for (const s of current.stops) {
      for (const pid of s.photoStopIds) {
        const p = stopsById.get(pid)
        if (!p) continue
        let dataUrl: string | null = null
        if (p.photoId) {
          const stored = await storage.getPhoto(p.photoId)
          if (stored) dataUrl = await blobToDataUrl(stored.blob).catch(() => null)
        }
        photos.set(pid, { stop: p, dataUrl })
      }
    }
    const latest = (await storage.getRunSheet(current.id)) ?? current
    const docketPhotos = new Map<string, string>()
    for (const w of latest.weighings ?? []) {
      if (!w.docketPhotoId) continue
      const stored = await storage.getPhoto(w.docketPhotoId)
      const data = stored ? await blobToDataUrl(stored.blob).catch(() => null) : null
      if (data) docketPhotos.set(w.docketPhotoId, data)
    }
    return runSheetHtml(latest, photos, { generatedAt: new Date().toISOString(), docketPhotos })
  }

  async function printSheet() {
    const html = await buildHtml()
    if (!openPrintable(html)) {
      // Pop-ups blocked: download the printable file instead.
      await shareOrDownload(new Blob([html], { type: 'text/html' }), `${base}.html`, 'Run sheet')
      setMsg('Pop-ups are blocked, so the printable run sheet was saved as a file instead.')
    }
  }

  async function shareHtml() {
    const html = await buildHtml()
    await shareOrDownload(new Blob([html], { type: 'text/html' }), `${base}.html`, `Run sheet ${current.runName}`)
  }

  const sum = summariseRun(sheet)
  const unlinked = photoStops.filter((p) => !p.runSheetId)

  return (
    <div className="page">
      <PageHeader
        title={sheet.runName}
        subtitle={`${sheet.date}${sheet.truck ? ` · ${sheet.truck}` : ''}`}
        back="/runs"
        actions={
          <button type="button" className="btn" onClick={() => setEditing((v) => !v)}>
            {editing ? 'Done' : 'Edit'}
          </button>
        }
      />
      {editing && (
        <div className="card">
          <Field label="Run name">
            <input type="text" value={sheet.runName} onChange={(e) => void save({ ...sheet, runName: e.target.value, updatedAt: new Date().toISOString() })} />
          </Field>
          <Field label="Date">
            <input type="date" value={sheet.date} onChange={(e) => void save({ ...sheet, date: e.target.value, updatedAt: new Date().toISOString() })} />
          </Field>
          <Field label="Truck / rego">
            <input type="text" value={sheet.truck} onChange={(e) => void save({ ...sheet, truck: e.target.value, updatedAt: new Date().toISOString() })} />
          </Field>
          <Field label="Driver">
            <input type="text" value={sheet.driver} onChange={(e) => void save({ ...sheet, driver: e.target.value, updatedAt: new Date().toISOString() })} />
          </Field>
          <Field label="Run notes">
            <textarea rows={2} value={sheet.notes} onChange={(e) => void save({ ...sheet, notes: e.target.value, updatedAt: new Date().toISOString() })} />
          </Field>
        </div>
      )}
      <div className="stats">
        <span>
          <b>{sum.done}</b>/{sum.total} done
        </span>
        <span>✅ {sum.delivered}</span>
        <span>◐ {sum.partial}</span>
        <span>✖ {sum.failed}</span>
        <span>Updated {formatTime(sheet.updatedAt)}</span>
      </div>

      <button type="button" className="btn btn--primary btn--big" onClick={() => setAdding(true)}>
        ＋ Add stop
      </button>

      {sheet.stops.length === 0 ? (
        <Empty>No stops on this run yet.</Empty>
      ) : (
        <ol className="list stops">
          {sheet.stops.map((s, i) => (
            <li key={s.id} className={`card run-stop run-stop--${s.status}`}>
              <div className="run-stop__head">
                <span className="run-stop__num">{i + 1}</span>
                <div className="card__body">
                  <div className="card__title">{s.name}</div>
                  {s.address && <div className="muted small">{s.address}</div>}
                  <div className="run-place">
                    {s.mudMapId && mudMaps.some((m) => m.id === s.mudMapId) && (
                      <Link to={'/mudmaps/' + s.mudMapId} className="btn btn--small">
                        View mud map
                      </Link>
                    )}
                    <button type="button" className="btn btn--small" onClick={() => setPicker({ runStopId: s.id })}>
                      {s.mudMapId ? 'Change place' : 'Link place'}
                    </button>
                  </div>
                </div>
                <div className="run-stop__move">
                  <button type="button" className="icon-btn" aria-label="Move up" disabled={i === 0} onClick={() => void save(moveRunStop(sheet, s.id, -1, new Date().toISOString()))}>
                    ↑
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label="Move down"
                    disabled={i === sheet.stops.length - 1}
                    onClick={() => void save(moveRunStop(sheet, s.id, 1, new Date().toISOString()))}
                  >
                    ↓
                  </button>
                </div>
              </div>
              <div className="status-group" role="group" aria-label={`Status for ${s.name}`}>
                {STOP_STATUSES.map((st: StopStatus) => (
                  <button
                    key={st}
                    type="button"
                    className={`status status--${st} ${s.status === st ? 'status--on' : ''}`}
                    aria-pressed={s.status === st}
                    onClick={() => void save(setStopStatus(sheet, s.id, st, new Date().toISOString()))}
                  >
                    {STATUS_LABEL[st]}
                  </button>
                ))}
              </div>
              {s.statusAt && (
                <div className="small muted">
                  {STATUS_LABEL[s.status]} at {formatDateTime(s.statusAt)}
                </div>
              )}
              <StopPallets runId={sheet.id} stop={s} />
              <textarea
                rows={2}
                placeholder="Stop notes"
                defaultValue={s.notes}
                onBlur={(e) => {
                  if (e.target.value !== s.notes) void save(updateRunStop(sheet, s.id, { notes: e.target.value }, new Date().toISOString()))
                }}
              />
              {s.photoStopIds.length > 0 && (
                <div className="linked-photos">
                  {s.photoStopIds.map((pid) => {
                    const p = stopsById.get(pid)
                    if (!p) return null
                    return (
                      <div key={pid} className="linked-photos__item">
                        <LinkedPhoto stop={p} />
                        <button type="button" className="link-btn small" onClick={() => void unlink(s, pid)}>
                          Unlink
                        </button>
                      </div>
                    )
                  })}
                </div>
              )}
              <div className="row row--wrap">
                <Link to={`/stops/new?run=${sheet.id}&stop=${s.id}`} className="btn btn--small">
                  📷 Photo stop
                </Link>
                <button type="button" className="btn btn--small" onClick={() => setLinkFor(s)}>
                  Link existing photo stop
                </button>
                <ConfirmButton
                  label="Remove"
                  confirmLabel={`Remove "${s.name}" from this run sheet?`}
                  className="btn btn--small btn--danger"
                  onConfirm={() => void removeStop(s)}
                />
              </div>
            </li>
          ))}
        </ol>
      )}

      <RunPalletTotals run={sheet} />
      <RunWeighbridge run={sheet} />

      <div className="card">
        <div className="card__title">Export / share</div>
        <div className="row row--wrap">
          <button type="button" className="btn" onClick={() => void printSheet()}>
            🖨️ Print / Save as PDF
          </button>
          <button type="button" className="btn" onClick={() => void shareHtml()}>
            Share printable HTML
          </button>
          <button type="button" className="btn" onClick={() => void exportCsv()}>
            Export CSV
          </button>
        </div>
        <p className="fine muted">Print opens a clean copy of the run sheet; choose "Save as PDF" in the print dialog.</p>
      </div>
      {msg && <p className="notice">{msg}</p>}

      <div className="row row--wrap">
        <button
          type="button"
          className="btn"
          onClick={() => void save({ ...sheet, closedAt: sheet.closedAt ? null : new Date().toISOString(), updatedAt: new Date().toISOString() })}
        >
          {sheet.closedAt ? 'Reopen run sheet' : 'Close run sheet'}
        </button>
        {sheet.closedAt && <Badge>Closed {formatDateTime(sheet.closedAt)}</Badge>}
      </div>
      <ConfirmButton
        label="Delete run sheet"
        confirmLabel="Delete this run sheet and its weighbridge records? Linked photo stops are kept."
        onConfirm={() => {
          void storage.deleteRunSheet(sheet.id).then(refresh).then(() => navigate('/runs', { replace: true }))
        }}
      />

      {adding && (
        <Sheet title="Add stop" onClose={() => setAdding(false)}>
          <button type="button" className="btn btn--primary btn--big" onClick={() => setPicker({ runStopId: null })}>
            📍 Choose from places
          </button>
          {mudMapId && mudMaps.find((m) => m.id === mudMapId) && (
            <div className="notice" data-testid="chosen-place">
              <b>{mudMaps.find((m) => m.id === mudMapId)!.name}</b>
              <div className="small">{mudMaps.find((m) => m.id === mudMapId)!.address}</div>
              <button type="button" className="btn btn--small" onClick={() => setMudMapId('')}>Clear selection</button>
            </div>
          )}
          <Field label="Stop name">
            <input type="text" value={stopName} onChange={(e) => setStopName(e.target.value)} />
          </Field>
          <Field label="Address (optional)">
            <input type="text" value={stopAddress} onChange={(e) => setStopAddress(e.target.value)} />
          </Field>
          {msg && <p className="notice notice--warn">{msg}</p>}
          <button type="button" className="btn btn--primary btn--big" onClick={() => void addStop()}>
            Add stop
          </button>
        </Sheet>
      )}

      {linkFor && (
        <Sheet title={`Link photo stop to ${linkFor.name}`} onClose={() => setLinkFor(null)}>
          {unlinked.length === 0 ? (
            <Empty>No unlinked photo stops. Use "Photo stop" on the run stop to take a new one.</Empty>
          ) : (
            <ul className="list">
              {unlinked.map((p) => (
                <li key={p.id}>
                  <button type="button" className="card card--button" onClick={() => void linkExisting(linkFor, p)}>
                    <div className="card__title">{p.label || p.address.text || 'Photo stop'}</div>
                    <div className="small muted">{formatDateTime(p.capturedAt)}</div>
                    <div className="small mono">{formatLatLng(p.lat, p.lng)}</div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Sheet>
      )}
      {picker && (
        <PlacePicker
          title={picker.runStopId ? 'Link this stop to a place' : 'Choose a place'}
          onPick={(place) => void pickPlace(place)}
          onClose={() => setPicker(null)}
        />
      )}
    </div>
  )
}
