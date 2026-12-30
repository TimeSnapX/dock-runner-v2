import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useApp, usePhotoUrl } from '../../app/AppContext'
import { formatDateTime } from '../../domain/format'
import { formatLatLng, parseLatLngText } from '../../domain/geo'
import { LOCATION_SOURCE_LABEL, reflagStop, TIME_SOURCE_LABEL } from '../../domain/photoStop'
import { outsideAreaHint } from '../../domain/serviceArea'
import { linkPhotoStop, sortSheetsNewestFirst, unlinkPhotoStop } from '../../domain/runSheet'
import type { AddressInfo, PhotoStop } from '../../domain/types'
import { storage } from '../../services/storage'
import { Badge, ConfirmButton, Empty, Field, PageHeader } from '../../ui/components'
import { MiniMap } from '../../ui/MiniMap'
import { AddressEditor } from './AddressEditor'
import { PlacePicker } from '../mudmaps/PlacePicker'
import { nearestPlace } from '../../domain/places'

export function StopDetailPage() {
  const { id = '' } = useParams()
  const { settings, runSheets, refresh, mudMaps } = useApp()
  const navigate = useNavigate()
  const [stop, setStop] = useState<PhotoStop | null | undefined>(undefined)
  const [label, setLabel] = useState('')
  const [notes, setNotes] = useState('')
  const [address, setAddress] = useState<AddressInfo>({ text: '', source: 'none', resolvedAt: null })
  const [coords, setCoords] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const [linkTarget, setLinkTarget] = useState('')
  const [picking, setPicking] = useState(false)
  const url = usePhotoUrl(stop?.photoId)

  useEffect(() => {
    storage.getPhotoStop(id).then((s) => {
      setStop(s ?? null)
      if (s) {
        setLabel(s.label)
        setNotes(s.notes)
        setAddress(s.address)
        setCoords(formatLatLng(s.lat, s.lng))
      }
    })
  }, [id])

  if (stop === undefined) return <div className="page"><p className="muted">Loading…</p></div>
  if (stop === null)
    return (
      <div className="page">
        <PageHeader title="Photo stop" back="/" />
        <Empty>This stop was not found.</Empty>
      </div>
    )

  async function persist(next: PhotoStop) {
    await storage.savePhotoStop(next)
    setStop(next)
    await refresh()
  }

  async function saveEdits() {
    if (!stop) return
    let next: PhotoStop = { ...stop, label: label.trim(), notes: notes.trim(), address }
    const parsed = parseLatLngText(coords)
    if (!parsed) {
      setMsg('Could not read the coordinates.')
      return
    }
    if (parsed.lat !== stop.lat || parsed.lng !== stop.lng) {
      next = reflagStop({ ...next, lat: parsed.lat, lng: parsed.lng, locationSource: 'manual', accuracy: null, fallbackReason: null }, settings.serviceArea)
      if (next.placeMatch === 'auto' || (!next.mudMapId && next.placeMatch !== 'manual')) {
        const match = nearestPlace(mudMaps, parsed)
        next = { ...next, mudMapId: match?.place.id ?? null, placeMatch: match ? 'auto' : null }
      }
    }
    await persist(next)
    setMsg('Saved.')
  }

  async function link() {
    if (!stop || !linkTarget) return
    const [sheetId, runStopId] = linkTarget.split('|')
    const sheet = runSheets.find((r) => r.id === sheetId)
    if (!sheet || !runStopId) return
    const now = new Date().toISOString()
    if (stop.runSheetId && stop.runStopId) {
      const old = await storage.getRunSheet(stop.runSheetId)
      if (old) await storage.saveRunSheet(unlinkPhotoStop(old, stop.runStopId, stop.id, now))
    }
    await storage.saveRunSheet(linkPhotoStop(sheet, runStopId, stop.id, now))
    await persist({ ...stop, runSheetId: sheet.id, runStopId })
    setLinkTarget('')
  }

  async function unlink() {
    if (!stop?.runSheetId || !stop.runStopId) return
    const now = new Date().toISOString()
    const sheet = await storage.getRunSheet(stop.runSheetId)
    if (sheet) await storage.saveRunSheet(unlinkPhotoStop(sheet, stop.runStopId, stop.id, now))
    await persist({ ...stop, runSheetId: null, runStopId: null })
  }

  const linkedPlace = stop.mudMapId ? mudMaps.find((m) => m.id === stop.mudMapId) : undefined
  const linkedSheet = stop.runSheetId ? runSheets.find((r) => r.id === stop.runSheetId) : undefined
  const linkedStop = linkedSheet?.stops.find((s) => s.id === stop.runStopId)
  const sheets = sortSheetsNewestFirst(runSheets)

  return (
    <div className="page">
      <PageHeader title={stop.label || 'Photo stop'} back="/" />
      {url && <img className="preview" src={url} alt="Delivery photo" />}
      <div className="card">
        <div className="badges">
          <Badge tone={stop.locationSource === 'exif' ? 'good' : 'info'}>{LOCATION_SOURCE_LABEL[stop.locationSource]}</Badge>
          {stop.outsideServiceArea && <Badge tone="bad">Outside service area</Badge>}
        </div>
        {stop.locationSource === 'device' && stop.fallbackReason && (
          <p className="notice notice--info">Device GPS fallback: {stop.fallbackReason.toLowerCase()}.</p>
        )}
        <div className="mono">{formatLatLng(stop.lat, stop.lng)}</div>
        {stop.accuracy !== null && <div className="small muted">Accuracy about ±{stop.accuracy} m</div>}
        <div className="small muted">
          {formatDateTime(stop.capturedAt)} · {TIME_SOURCE_LABEL[stop.timeSource]}
        </div>
        {stop.outsideServiceArea && (
          <p className="notice notice--warn">{outsideAreaHint({ lat: stop.lat, lng: stop.lng }, settings.serviceArea)}</p>
        )}
        <MiniMap markers={[{ lat: stop.lat, lng: stop.lng, tone: stop.outsideServiceArea ? 'warn' : 'normal' }]} area={settings.serviceArea} />
        <a className="btn" href={`https://www.google.com/maps/search/?api=1&query=${stop.lat},${stop.lng}`} target="_blank" rel="noreferrer">
          Open in Google Maps
        </a>
      </div>

      <div className="card place-section" data-testid="stop-place">
        <div className="card__title">Place</div>
        {linkedPlace ? (
          <>
            <Link to={'/mudmaps/' + linkedPlace.id}><b>{linkedPlace.name}</b></Link>
            <div className="small muted">{linkedPlace.address}</div>
            <div className="badges">
              <Badge tone={stop.placeMatch === 'auto' ? 'good' : 'info'}>
                {stop.placeMatch === 'auto' ? 'Auto-matched to nearest place' : 'Chosen place'}
              </Badge>
            </div>
          </>
        ) : (
          <div className="small muted">{stop.mudMapId ? 'The linked place was deleted.' : 'Not linked to a place.'}</div>
        )}
        <div className="row row--wrap">
          <button type="button" className="btn edit-btn" onClick={() => setPicking(true)}>
            {linkedPlace ? 'Change place' : 'Choose from places'}
          </button>
          <button type="button" className="btn" onClick={() => {
            const match = nearestPlace(mudMaps, { lat: stop.lat, lng: stop.lng })
            if (match) void persist({ ...stop, mudMapId: match.place.id, placeMatch: 'auto' })
            else setMsg('No saved place within 150 m of this stop.')
          }}>Match nearest</button>
          {stop.mudMapId && (
            <button type="button" className="btn" onClick={() => void persist({ ...stop, mudMapId: null, placeMatch: 'manual' })}>
              Unlink place
            </button>
          )}
        </div>
      </div>
      {picking && (
        <PlacePicker
          onPick={(p) => {
            setPicking(false)
            void persist({ ...stop, mudMapId: p.id, placeMatch: 'manual' })
          }}
          onClose={() => setPicking(false)}
        />
      )}

      <AddressEditor lat={stop.lat} lng={stop.lng} value={address} onChange={setAddress} />
      <Field label="Label">
        <input type="text" value={label} onChange={(e) => setLabel(e.target.value)} />
      </Field>
      <Field label="Coordinates" hint="Changing these marks the location as entered manually.">
        <input type="text" value={coords} onChange={(e) => setCoords(e.target.value)} />
      </Field>
      <Field label="Notes">
        <textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Field>
      {msg && <p className="notice">{msg}</p>}
      <button type="button" className="btn btn--primary" onClick={() => void saveEdits()}>
        Save changes
      </button>

      <div className="card">
        <div className="card__title">Run sheet</div>
        {linkedSheet ? (
          <>
            <p>
              Linked to{' '}
              <Link to={`/runs/${linkedSheet.id}`}>
                {linkedSheet.runName} ({linkedSheet.date})
              </Link>
              {linkedStop ? ` · ${linkedStop.name}` : ''}
            </p>
            <button type="button" className="btn" onClick={() => void unlink()}>
              Unlink
            </button>
          </>
        ) : (
          <p className="muted small">Not linked to a run sheet.</p>
        )}
        {sheets.some((s) => s.stops.length > 0) && (
          <div className="row">
            <select value={linkTarget} onChange={(e) => setLinkTarget(e.target.value)} aria-label="Run sheet stop">
              <option value="">Choose a run sheet stop…</option>
              {sheets.map((sheet) => (
                <optgroup key={sheet.id} label={`${sheet.runName} · ${sheet.date}`}>
                  {sheet.stops.map((s, i) => (
                    <option key={s.id} value={`${sheet.id}|${s.id}`}>
                      {i + 1}. {s.name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            <button type="button" className="btn" disabled={!linkTarget} onClick={() => void link()}>
              Link
            </button>
          </div>
        )}
      </div>

      <ConfirmButton
        label="Delete stop"
        confirmLabel="Delete this photo stop and its photo?"
        onConfirm={() => {
          void storage.deletePhotoStop(stop.id).then(refresh).then(() => navigate('/', { replace: true }))
        }}
      />
    </div>
  )
}
