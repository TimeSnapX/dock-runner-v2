import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useApp, usePhotoUrl } from '../../app/AppContext'
import { formatLatLng, parseLatLngText } from '../../domain/geo'
import { createMudMap, emptyMudMapDraft, validateMudMap, type MudMapDraft } from '../../domain/mudMap'
import { REGIONS, type MudMap } from '../../domain/types'
import { getDeviceFix } from '../../services/geolocation'
import { preparePhoto } from '../../services/photos'
import { storage } from '../../services/storage'
import { Field, PageHeader } from '../../ui/components'
import { PinMap } from '../../ui/PinMap'

function PhotoThumb({ id, onRemove }: { id: string; onRemove: () => void }) {
  const url = usePhotoUrl(id)
  return (
    <div className="gallery__item">
      {url && <img className="gallery__img" src={url} alt="Mud map photo" />}
      <button type="button" className="btn btn--small" onClick={onRemove}>
        Remove
      </button>
    </div>
  )
}

export function MudMapEditPage() {
  const { id } = useParams()
  const isNew = !id
  const { refresh, geocoder } = useApp()
  const navigate = useNavigate()
  const [existing, setExisting] = useState<MudMap | null>(null)
  const [draft, setDraft] = useState<MudMapDraft>(() => emptyMudMapDraft())
  const [pinText, setPinText] = useState('')
  const [tagsText, setTagsText] = useState('')
  const [removedPhotos, setRemovedPhotos] = useState<string[]>([])
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!id) return
    storage.getMudMap(id).then((m) => {
      if (!m) return
      setExisting(m)
      setDraft({ ...emptyMudMapDraft(), ...m })
      setPinText(m.lat !== null && m.lng !== null ? formatLatLng(m.lat, m.lng) : '')
      setTagsText(m.tags.join(', '))
    })
  }, [id])

  const set = <K extends keyof MudMapDraft>(k: K, v: MudMapDraft[K]) => setDraft((d) => ({ ...d, [k]: v }))

  async function pinMyLocation() {
    setBusy(true)
    const r = await getDeviceFix()
    setBusy(false)
    if (r.ok) {
      setPinText(formatLatLng(r.fix.lat, r.fix.lng))
      setMsg(null)
    } else setMsg(r.message)
  }

  async function fillAddress() {
    const p = parseLatLngText(pinText)
    if (!p) {
      setMsg('Set a pin first.')
      return
    }
    setBusy(true)
    const r = await geocoder.reverse(p.lat, p.lng)
    setBusy(false)
    if (r.ok) {
      set('address', r.address)
      setMsg(null)
    } else setMsg(r.message)
  }

  async function addPhotos(files: FileList | null) {
    if (!files) return
    const now = new Date().toISOString()
    const ids: string[] = []
    for (const f of Array.from(files)) {
      const p = await preparePhoto(f, now)
      await storage.savePhoto(p)
      ids.push(p.id)
    }
    setDraft((d) => ({ ...d, photoIds: [...d.photoIds, ...ids] }))
  }

  async function save() {
    const err = validateMudMap(draft)
    if (err) {
      setMsg(err)
      return
    }
    let lat: number | null = null
    let lng: number | null = null
    if (pinText.trim()) {
      const p = parseLatLngText(pinText)
      if (!p) {
        setMsg('Could not read the pin coordinates.')
        return
      }
      lat = p.lat
      lng = p.lng
    }
    const now = new Date().toISOString()
    const clean: MudMapDraft = {
      ...draft,
      lat,
      lng,
      tags: tagsText
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
    }
    const record: MudMap = existing ? { ...existing, ...clean, name: clean.name.trim(), updatedAt: now } : createMudMap(clean, now)
    await storage.saveMudMap(record)
    for (const p of removedPhotos) await storage.delete('photos', p)
    await refresh()
    navigate(`/mudmaps/${record.id}`, { replace: true })
  }

  return (
    <div className="page">
      <PageHeader title={isNew ? 'New mud map' : 'Edit mud map'} back={isNew ? '/mudmaps' : `/mudmaps/${id}`} />
      <Field label="Name">
        <input type="text" value={draft.name} onChange={(e) => set('name', e.target.value)} placeholder="Store or venue" />
      </Field>
      <Field label="Suburb">
        <input type="text" value={draft.suburb} onChange={(e) => set('suburb', e.target.value)} />
      </Field>
      <Field label="Region">
        <select value={draft.region ?? ''} onChange={(e) => set('region', e.target.value)}>
          <option value="">No region</option>
          {REGIONS.map((r) => <option key={r} value={r}>{r}</option>)}
        </select>
      </Field>
      <Field label="Address">
        <input type="text" value={draft.address} onChange={(e) => set('address', e.target.value)} />
      </Field>
      <Field label="Pin (latitude, longitude)" hint="Optional. Used for the map and Get there.">
        <input type="text" inputMode="decimal" value={pinText} onChange={(e) => setPinText(e.target.value)} placeholder="-27.422364, 153.091497" />
      </Field>
      <PinMap
        value={parseLatLngText(pinText)}
        onChange={(p) => setPinText(formatLatLng(p.lat, p.lng))}
        height={240}
      />
      <p className="fine muted">Optional: tap the map or drag the pin to set this place's location.</p>
      <div className="row row--wrap">
        <button type="button" className="btn" onClick={() => void pinMyLocation()} disabled={busy}>
          📍 Pin my location
        </button>
        <button type="button" className="btn" onClick={() => void fillAddress()} disabled={busy}>
          Address from pin
        </button>
        {pinText && (
          <button type="button" className="btn" onClick={() => setPinText('')}>
            Clear pin
          </button>
        )}
      </div>
      {(
        [
          ['access', 'Access', 'How to get to the site, which street or laneway.'],
          ['entry', 'Entry', 'Gate, driveway, roller door, codes process.'],
          ['dock', 'Dock', 'Where the dock is and how to line up.'],
          ['limits', 'Height / weight limits', 'Clearances, load limits, truck size limits.'],
          ['parking', 'Parking', 'Where to park or wait.'],
          ['hazards', 'Hazards', 'Tight turns, pedestrians, slopes, low branches.'],
          ['notes', 'Other notes', 'Anything else worth knowing.'],
        ] as const
      ).map(([key, label, hint]) => (
        <Field key={key} label={label} hint={hint}>
          <textarea rows={2} value={draft[key]} onChange={(e) => set(key, e.target.value)} />
        </Field>
      ))}
      <Field label="Tags" hint="Comma separated.">
        <input type="text" value={tagsText} onChange={(e) => setTagsText(e.target.value)} />
      </Field>
      <div className="field">
        <span className="field__label">Photos</span>
        <div className="gallery">
          {draft.photoIds.map((p) => (
            <PhotoThumb
              key={p}
              id={p}
              onRemove={() => {
                setDraft((d) => ({ ...d, photoIds: d.photoIds.filter((x) => x !== p) }))
                setRemovedPhotos((r) => [...r, p])
              }}
            />
          ))}
        </div>
        <div className="row row--wrap">
          <label className="btn file-btn">
            📷 Take photo
            <input type="file" accept="image/*" capture="environment" onChange={(e) => void addPhotos(e.target.files)} />
          </label>
          <label className="btn file-btn">
            🖼️ Add photos
            <input type="file" accept="image/*" multiple onChange={(e) => void addPhotos(e.target.files)} />
          </label>
        </div>
      </div>
      {msg && <p className="notice notice--warn">{msg}</p>}
      <button type="button" className="btn btn--primary btn--big" onClick={() => void save()}>
        Save mud map
      </button>
    </div>
  )
}
