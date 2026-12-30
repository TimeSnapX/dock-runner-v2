import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useApp, usePhotoUrl } from '../../app/AppContext'
import { formatLatLng } from '../../domain/geo'
import type { MudMap } from '../../domain/types'
import { storage } from '../../services/storage'
import { Badge, ConfirmButton, Empty, PageHeader } from '../../ui/components'
import { MiniMap } from '../../ui/MiniMap'

const SECTIONS: [keyof MudMap, string][] = [
  ['access', 'Access'],
  ['entry', 'Entry'],
  ['dock', 'Dock'],
  ['limits', 'Height / weight limits'],
  ['parking', 'Parking'],
  ['hazards', 'Hazards'],
  ['notes', 'Other notes'],
]

function Photo({ id }: { id: string }) {
  const url = usePhotoUrl(id)
  return url ? <img className="gallery__img" src={url} alt="Mud map photo" /> : null
}

export function MudMapDetailPage() {
  const { id = '' } = useParams()
  const { refresh } = useApp()
  const navigate = useNavigate()
  const [map, setMap] = useState<MudMap | null | undefined>(undefined)

  useEffect(() => {
    storage.getMudMap(id).then((m) => setMap(m ?? null))
  }, [id])

  if (map === undefined) return <div className="page"><p className="muted">Loading…</p></div>
  if (map === null)
    return (
      <div className="page">
        <PageHeader title="Mud map" back="/mudmaps" />
        <Empty>This mud map was not found.</Empty>
      </div>
    )

  const pinned = map.lat !== null && map.lng !== null

  return (
    <div className="page">
      <PageHeader
        title={map.name}
        subtitle={[map.suburb, map.address].filter(Boolean).join(' · ')}
        back="/mudmaps"
        actions={
          <Link to={`/mudmaps/${map.id}/edit`} className="btn">
            Edit
          </Link>
        }
      />
      {map.sample && <p className="notice">Sample mud map. Edit it with your own notes, or delete it.</p>}
      {pinned && (
        <div className="card">
          <MiniMap markers={[{ lat: map.lat!, lng: map.lng!, label: map.name }]} />
          <div className="mono small">{formatLatLng(map.lat!, map.lng!)}</div>
          <a className="btn" href={`https://www.google.com/maps/dir/?api=1&destination=${map.lat},${map.lng}`} target="_blank" rel="noreferrer">
            Get there
          </a>
        </div>
      )}
      {SECTIONS.map(([key, label]) => {
        const v = map[key]
        if (typeof v !== 'string' || !v.trim()) return null
        return (
          <div className="card" key={key}>
            <div className="card__label">{label}</div>
            <div className="prewrap">{v}</div>
          </div>
        )
      })}
      {SECTIONS.every(([key]) => !(typeof map[key] === 'string' && (map[key] as string).trim())) && (
        <Empty>No notes yet. Tap Edit to add access, entry, dock, limits, parking and hazards.</Empty>
      )}
      {map.photoIds.length > 0 && (
        <div className="gallery">
          {map.photoIds.map((p) => (
            <Photo key={p} id={p} />
          ))}
        </div>
      )}
      {map.tags.length > 0 && (
        <div className="badges">
          {map.tags.map((t) => (
            <Badge key={t}>{t}</Badge>
          ))}
        </div>
      )}
      <ConfirmButton
        label="Delete mud map"
        confirmLabel={`Delete "${map.name}" and its photos?`}
        onConfirm={() => {
          void storage.deleteMudMap(map).then(refresh).then(() => navigate('/mudmaps', { replace: true }))
        }}
      />
    </div>
  )
}
