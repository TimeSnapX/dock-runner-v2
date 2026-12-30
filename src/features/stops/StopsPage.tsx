import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useApp, usePhotoUrl } from '../../app/AppContext'
import { formatDateTime } from '../../domain/format'
import { formatLatLng } from '../../domain/geo'
import { LOCATION_SOURCE_LABEL, sortStopsNewestFirst } from '../../domain/photoStop'
import type { PhotoStop } from '../../domain/types'
import { Badge, Empty, PageHeader } from '../../ui/components'
import { InstallButton } from '../../ui/InstallButton'
import { MiniMap } from '../../ui/MiniMap'

function StopThumb({ stop }: { stop: PhotoStop }) {
  const url = usePhotoUrl(stop.photoId)
  return url ? <img className="thumb" src={url} alt="" /> : <div className="thumb thumb--empty">📍</div>
}

export function StopsPage() {
  const { photoStops, settings, mudMaps } = useApp()
  const [filter, setFilter] = useState<'all' | 'outside' | 'fallback'>('all')
  const [showMap, setShowMap] = useState(false)
  const stops = useMemo(() => {
    const sorted = sortStopsNewestFirst(photoStops)
    if (filter === 'outside') return sorted.filter((s) => s.outsideServiceArea)
    if (filter === 'fallback') return sorted.filter((s) => s.locationSource !== 'exif')
    return sorted
  }, [photoStops, filter])
  const outside = photoStops.filter((s) => s.outsideServiceArea).length
  const markers = useMemo(
    () => stops.map((s) => ({ lat: s.lat, lng: s.lng, label: s.label || s.address.text, tone: s.outsideServiceArea ? ('warn' as const) : ('normal' as const) })),
    [stops],
  )

  return (
    <div className="page">
      <PageHeader title="Dock Runner V2" subtitle="GPS-grounded photo stops" />
      <InstallButton />
      <Link to="/stops/new" className="btn btn--primary btn--big" data-testid="new-stop">
        📷 New photo stop
      </Link>
      <div className="stats">
        <span>
          <b>{photoStops.length}</b> stops
        </span>
        <span className={outside ? 'warn-text' : ''}>
          <b>{outside}</b> outside area
        </span>
        <button type="button" className="link-btn" onClick={() => setShowMap((v) => !v)}>
          {showMap ? 'Hide map' : 'Show map'}
        </button>
      </div>
      {showMap && <MiniMap markers={markers} area={settings.serviceArea} height={260} />}
      <div className="chips" role="tablist" aria-label="Filter stops">
        {(
          [
            ['all', 'All'],
            ['outside', 'Outside area'],
            ['fallback', 'Not photo GPS'],
          ] as const
        ).map(([k, label]) => (
          <button key={k} type="button" className={`chip ${filter === k ? 'chip--on' : ''}`} onClick={() => setFilter(k)}>
            {label}
          </button>
        ))}
      </div>
      {stops.length === 0 ? (
        <Empty>
          <p>No photo stops yet.</p>
          <p className="muted">Take or upload a delivery photo. The app reads the GPS location and time from the photo, or uses your phone's GPS if the photo has none.</p>
        </Empty>
      ) : (
        <ul className="list">
          {stops.map((s) => (
            <li key={s.id}>
              <Link to={`/stops/${s.id}`} className="card card--row">
                <StopThumb stop={s} />
                <div className="card__body">
                  <div className="card__title">{s.label || mudMaps.find((m) => m.id === s.mudMapId)?.name || s.address.text || 'Photo stop'}</div>
                  {s.label && s.address.text && <div className="muted small">{s.address.text}</div>}
                  <div className="muted small">{formatDateTime(s.capturedAt)}</div>
                  <div className="muted small mono">{formatLatLng(s.lat, s.lng)}</div>
                  <div className="badges">
                    <Badge tone={s.locationSource === 'exif' ? 'good' : 'info'}>{LOCATION_SOURCE_LABEL[s.locationSource]}</Badge>
                    {s.outsideServiceArea && <Badge tone="bad">Outside service area</Badge>}
                    {s.runSheetId && <Badge>On run sheet</Badge>}
                  </div>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
