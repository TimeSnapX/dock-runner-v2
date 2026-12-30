import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useApp } from '../../app/AppContext'
import { formatDateTime } from '../../domain/format'
import { formatLatLng, parseLatLngText } from '../../domain/geo'
import {
  buildPhotoStop,
  LOCATION_SOURCE_LABEL,
  resolveStopLocation,
  TIME_SOURCE_LABEL,
  type DeviceFix,
  type ExifReading,
  type ResolvedLocation,
} from '../../domain/photoStop'
import { outsideAreaHint, isInServiceArea } from '../../domain/serviceArea'
import { linkPhotoStop } from '../../domain/runSheet'
import type { AddressInfo, LatLng } from '../../domain/types'
import { readPhotoExif } from '../../services/exif'
import { getDeviceFix } from '../../services/geolocation'
import { preparePhoto } from '../../services/photos'
import { storage } from '../../services/storage'
import { Badge, Field, PageHeader } from '../../ui/components'
import { MiniMap } from '../../ui/MiniMap'
import { AddressEditor } from './AddressEditor'
import { PlacePicker } from '../mudmaps/PlacePicker'
import { PlaceBadges } from '../mudmaps/PlaceFilters'
import { nearestPlace } from '../../domain/places'
import { formatDistance } from '../../domain/geo'

export function NewStopPage() {
  const { settings, refresh, geocoder, mudMaps, runSheets } = useApp()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const linkRun = params.get('run')
  const linkStop = params.get('stop')
  const initialPlace =
    params.get('place') ??
    runSheets.find((r) => r.id === linkRun)?.stops.find((s) => s.id === linkStop)?.mudMapId ??
    null
  // 'auto' matches the nearest place; null means the driver chose no place.
  const [placeChoice, setPlaceChoice] = useState<string | null>(() => initialPlace ?? 'auto')
  const [picking, setPicking] = useState(false)

  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [exif, setExif] = useState<ExifReading | null>(null)
  const [device, setDevice] = useState<DeviceFix | null>(null)
  const [deviceMsg, setDeviceMsg] = useState<string | null>(null)
  const [locating, setLocating] = useState(false)
  const [manualText, setManualText] = useState('')
  const [label, setLabel] = useState('')
  const [notes, setNotes] = useState('')
  const [address, setAddress] = useState<AddressInfo>({ text: '', source: 'none', resolvedAt: null })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [capturedAt, setCapturedAt] = useState(() => new Date().toISOString())

  useEffect(() => {
    return () => {
      if (preview) URL.revokeObjectURL(preview)
    }
  }, [preview])

  async function locate() {
    setLocating(true)
    setDeviceMsg(null)
    const r = await getDeviceFix()
    setLocating(false)
    if (r.ok) setDevice(r.fix)
    else setDeviceMsg(r.message)
  }

  async function onFile(f: File | null) {
    if (!f) return
    setFile(f)
    setPreview((old) => {
      if (old) URL.revokeObjectURL(old)
      return URL.createObjectURL(f)
    })
    setCapturedAt(new Date().toISOString())
    setAddress({ text: '', source: 'none', resolvedAt: null })
    const reading = await readPhotoExif(f)
    setExif(reading)
    if (!reading.gps) void locate()
  }

  const manual: LatLng | null = manualText.trim() ? parseLatLngText(manualText) : null
  const manualInvalid = manualText.trim().length > 0 && !manual
  const resolved: ResolvedLocation = resolveStopLocation({ exif, device, now: capturedAt, manual })
  const hasInput = !!file || !!device || !!manual
  const outside = resolved.ok && !isInServiceArea({ lat: resolved.lat, lng: resolved.lng }, settings.serviceArea)
  const autoMatch = resolved.ok ? nearestPlace(mudMaps, { lat: resolved.lat, lng: resolved.lng }) : null
  const chosenPlace =
    placeChoice === 'auto' ? (autoMatch?.place ?? null) : (mudMaps.find((m) => m.id === placeChoice) ?? null)

  async function save() {
    if (!resolved.ok) return
    setSaving(true)
    setError(null)
    try {
      const now = new Date().toISOString()
      let photoId: string | null = null
      if (file) {
        const photo = await preparePhoto(file, now)
        await storage.savePhoto(photo)
        photoId = photo.id
      }
      const stop = buildPhotoStop({ resolved, area: settings.serviceArea, now, photoId, label, notes })
      stop.mudMapId = chosenPlace?.id ?? null
      stop.placeMatch = chosenPlace ? (placeChoice === 'auto' ? 'auto' : 'manual') : placeChoice === null ? 'manual' : null
      stop.address = address.text.trim() ? address : stop.address
      if (!stop.address.text && settings.autoGeocode) {
        // Address pinning: look the spot up automatically (cached, rate limited, skipped when offline).
        const found = await geocoder.reverse(stop.lat, stop.lng)
        if (found.ok) stop.address = { text: found.address, source: found.source, resolvedAt: now }
      }
      if (!stop.address.text && chosenPlace?.address) {
        stop.address = { text: chosenPlace.address, source: 'manual', resolvedAt: now }
      }
      if (linkRun && linkStop) {
        const sheet = await storage.getRunSheet(linkRun)
        if (sheet && sheet.stops.some((s) => s.id === linkStop)) {
          stop.runSheetId = linkRun
          stop.runStopId = linkStop
          await storage.saveRunSheet(linkPhotoStop(sheet, linkStop, stop.id, now))
        }
      }
      await storage.savePhotoStop(stop)
      await refresh()
      navigate(linkRun ? `/runs/${linkRun}` : `/stops/${stop.id}`, { replace: true })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save the stop.')
      setSaving(false)
    }
  }

  return (
    <div className="page">
      <PageHeader title="New photo stop" back={linkRun ? `/runs/${linkRun}` : '/'} />
      {linkRun && <p className="notice">This stop will be linked to the run sheet stop.</p>}
      <div className="row row--wrap">
        <label className="btn btn--primary file-btn">
          📷 Take photo
          <input type="file" accept="image/*" capture="environment" onChange={(e) => void onFile(e.target.files?.[0] ?? null)} data-testid="take-photo" />
        </label>
        <label className="btn file-btn">
          🖼️ Upload photo
          <input type="file" accept="image/*" onChange={(e) => void onFile(e.target.files?.[0] ?? null)} data-testid="upload-photo" />
        </label>
        <button type="button" className="btn" onClick={() => void locate()} disabled={locating}>
          {locating ? 'Locating…' : '📍 Use my location'}
        </button>
      </div>
      {preview && <img className="preview" src={preview} alt="Selected delivery photo" />}

      {file && exif && (
        <div className="card">
          <div className="card__title">Photo metadata</div>
          <div className="small">
            GPS in photo: {exif.gps ? <span className="mono">{formatLatLng(exif.gps.lat, exif.gps.lng)}</span> : <span className="warn-text">none</span>}
          </div>
          <div className="small">
            Time in photo: {exif.takenAt ? formatDateTime(exif.takenAt) : <span className="warn-text">none</span>}
          </div>
          {!exif.readable && <div className="small warn-text">The photo's metadata could not be read.</div>}
        </div>
      )}

      {hasInput && (
        <div className={`card ${resolved.ok && resolved.locationSource === 'device' ? 'card--info' : ''}`} data-testid="resolved">
          <div className="card__title">Location for this stop</div>
          {resolved.ok ? (
            <>
              <div className="badges">
                <Badge tone={resolved.locationSource === 'exif' ? 'good' : 'info'}>{LOCATION_SOURCE_LABEL[resolved.locationSource]}</Badge>
                {outside && <Badge tone="bad">Outside service area</Badge>}
              </div>
              {resolved.locationSource === 'device' && (
                <p className="notice notice--info">
                  Using the phone's current GPS because: {resolved.fallbackReason?.toLowerCase()}.
                </p>
              )}
              <div className="mono">{formatLatLng(resolved.lat, resolved.lng)}</div>
              {resolved.accuracy !== null && <div className="small muted">Accuracy about ±{resolved.accuracy} m</div>}
              <div className="small muted">
                Time: {formatDateTime(resolved.capturedAt)} · {TIME_SOURCE_LABEL[resolved.timeSource]}
              </div>
              {outside && <p className="notice notice--warn">{outsideAreaHint({ lat: resolved.lat, lng: resolved.lng }, settings.serviceArea)}</p>}
              <MiniMap
                markers={[{ lat: resolved.lat, lng: resolved.lng, tone: outside ? 'warn' : 'normal' }]}
                area={settings.serviceArea}
              />
            </>
          ) : (
            <p className="notice notice--warn">{resolved.reason}</p>
          )}
          {deviceMsg && <p className="notice notice--warn">{deviceMsg}</p>}
          {locating && <p className="small muted">Getting the phone's GPS…</p>}
        </div>
      )}

      <Field label="Or enter coordinates manually" hint="Format: latitude, longitude (e.g. -27.422364, 153.091497)">
        <input type="text" inputMode="decimal" value={manualText} onChange={(e) => setManualText(e.target.value)} placeholder="-27.422364, 153.091497" />
      </Field>
      {manualInvalid && <p className="notice notice--warn">Could not read those coordinates.</p>}

      <div className="card place-section" data-testid="stop-place">
        <div className="card__title">Place</div>
        {chosenPlace ? (
          <>
            <div><b>{chosenPlace.name}</b></div>
            {chosenPlace.address && <div className="small muted">{chosenPlace.address}</div>}
            <div className="badges">
              <Badge tone={placeChoice === 'auto' ? 'good' : 'info'}>
                {placeChoice === 'auto' && autoMatch ? 'Auto-matched · ' + formatDistance(autoMatch.distance) + ' away' : 'Chosen place'}
              </Badge>
              <PlaceBadges place={chosenPlace} />
            </div>
            {(chosenPlace.dock || chosenPlace.hazards) && (
              <div className="small">
                {chosenPlace.dock && <div>Dock: {chosenPlace.dock}</div>}
                {chosenPlace.hazards && <div>Hazards: {chosenPlace.hazards}</div>}
              </div>
            )}
          </>
        ) : (
          <div className="small muted">
            {placeChoice === null ? 'No place linked.' : resolved.ok ? 'No saved place within 150 m.' : 'The nearest place is matched automatically, or choose one now.'}
          </div>
        )}
        <div className="row row--wrap">
          <button type="button" className="btn edit-btn" onClick={() => setPicking(true)}>
            {chosenPlace ? 'Change place' : 'Choose from places'}
          </button>
          {chosenPlace && <button type="button" className="btn" onClick={() => setPlaceChoice(null)}>No place</button>}
          {placeChoice !== 'auto' && (
            <button type="button" className="btn" onClick={() => setPlaceChoice('auto')}>Match nearest</button>
          )}
        </div>
      </div>
      {picking && (
        <PlacePicker
          onPick={(p) => { setPlaceChoice(p.id); setPicking(false) }}
          onClose={() => setPicking(false)}
        />
      )}

      {resolved.ok && <AddressEditor lat={resolved.lat} lng={resolved.lng} value={address} onChange={setAddress} />}

      <Field label="Label (optional)">
        <input type="text" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Store name or delivery" />
      </Field>
      <Field label="Notes (optional)">
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} />
      </Field>
      {error && <p className="notice notice--warn">{error}</p>}
      <button type="button" className="btn btn--primary btn--big" disabled={!resolved.ok || saving} onClick={() => void save()} data-testid="save-stop">
        {saving ? 'Saving…' : 'Save verified stop'}
      </button>
    </div>
  )
}
