import { useCallback, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useApp, usePhotoUrl } from '../../app/AppContext'
import { formatDateTime } from '../../domain/format'
import { formatLatLng, isUsableFix, parseLatLngText } from '../../domain/geo'
import { movePhoto, placePoint } from '../../domain/places'
import { addRunStop, createRunStop, sortSheetsNewestFirst } from '../../domain/runSheet'
import { REGIONS, type LatLng, type MudMap, type StoredPhoto } from '../../domain/types'
import { getDeviceFix } from '../../services/geolocation'
import { updatePlace } from '../../services/placeEdits'
import { preparePhoto } from '../../services/photos'
import { storage } from '../../services/storage'
import { Badge, ConfirmButton, Empty, Field, PageHeader, Sheet } from '../../ui/components'
import { PinMap } from '../../ui/PinMap'
import { PlaceBadges } from './PlaceFilters'

type TextKey =
  | 'name' | 'address' | 'suburb' | 'brand'
  | 'access' | 'entry' | 'dock' | 'limits' | 'parking' | 'hazards' | 'notes'
  | 'deliveryWindow' | 'constraints'

const NOTES: { key: TextKey; label: string; hint: string }[] = [
  { key: 'access', label: 'Access', hint: 'How to get to the site, which street or laneway.' },
  { key: 'entry', label: 'Entry', hint: 'Gate, driveway, roller door.' },
  { key: 'dock', label: 'Dock', hint: 'Where the dock is and how to line up.' },
  { key: 'parking', label: 'Parking', hint: 'Where to park or wait.' },
  { key: 'hazards', label: 'Hazards', hint: 'Tight turns, pedestrians, slopes, low branches.' },
  { key: 'limits', label: 'Height / weight limits', hint: 'Clearances, load limits, truck size limits.' },
  { key: 'deliveryWindow', label: 'Delivery window', hint: 'Allowed delivery times.' },
  { key: 'constraints', label: 'Location confidence / constraints', hint: 'Other site constraints.' },
  { key: 'notes', label: 'Other notes', hint: 'Anything else worth knowing.' },
]

type PinKind = 'main' | 'dock' | 'park'
const PIN_LABEL: Record<PinKind, string> = { main: 'Place pin', dock: 'Dock pin', park: 'Parking pin' }

function getPin(m: MudMap, kind: PinKind): LatLng | null {
  if (kind === 'main') return placePoint(m)
  const lat = kind === 'dock' ? m.dockLat : m.parkLat
  const lng = kind === 'dock' ? m.dockLng : m.parkLng
  return typeof lat === 'number' && typeof lng === 'number' ? { lat, lng } : null
}

function withPin(m: MudMap, kind: PinKind, p: LatLng | null): MudMap {
  const lat = p?.lat ?? null
  const lng = p?.lng ?? null
  if (kind === 'main') return { ...m, lat, lng }
  if (kind === 'dock') return { ...m, dockLat: lat, dockLng: lng }
  return { ...m, parkLat: lat, parkLng: lng }
}

type Editor =
  | { type: 'details' }
  | { type: 'tags' }
  | { type: 'note'; key: TextKey }
  | { type: 'pin'; kind: PinKind }
  | { type: 'run' }
  | { type: 'view'; photo: string }
  | null

function PlacePhoto({ id, cover, index }: { id: string; cover?: boolean; index: number }) {
  const url = usePhotoUrl(id)
  return url ? <img className={cover ? 'place-cover' : 'gallery__img'} src={url} alt={'Place photo ' + (index + 1)} /> : null
}

function Section({
  label,
  testId,
  onEdit,
  editLabel,
  children,
}: {
  label: string
  testId: string
  onEdit: () => void
  editLabel?: string
  children: ReactNode
}) {
  return (
    <section className="card place-section" data-testid={'section-' + testId}>
      <div className="place-section__head">
        <h2 className="card__label">{label}</h2>
        <button type="button" className="btn edit-btn" onClick={onEdit} aria-label={editLabel ?? 'Edit ' + label.toLowerCase()}>
          ✎ Edit
        </button>
      </div>
      {children}
    </section>
  )
}

function Value({ text }: { text: string | undefined }) {
  return text?.trim() ? <div className="prewrap">{text}</div> : <div className="muted small">Not set</div>
}

export function MudMapDetailPage() {
  const { id = '' } = useParams()
  const { refresh, geocoder, mudMaps, photoStops, runSheets } = useApp()
  const navigate = useNavigate()
  const map = mudMaps.find((m) => m.id === id)
  const [editor, setEditor] = useState<Editor>(null)
  const [draft, setDraft] = useState<MudMap | null>(null)
  const [tagsText, setTagsText] = useState('')
  const [pinText, setPinText] = useState('')
  const [pin, setPin] = useState<LatLng | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [undo, setUndo] = useState<{ before: Partial<MudMap> } | null>(null)

  const close = useCallback(() => {
    setEditor(null)
    setError(null)
  }, [])

  if (!map) {
    return (
      <div className="page">
        <PageHeader title="Mud map" back="/mudmaps" />
        <Empty>This mud map was not found.</Empty>
      </div>
    )
  }
  const place = map

  function open(e: Exclude<Editor, null>) {
    setDraft({ ...place, tags: [...place.tags] })
    setTagsText(place.tags.join(', '))
    if (e.type === 'pin') {
      const p = getPin(place, e.kind)
      setPin(p)
      setPinText(p ? formatLatLng(p.lat, p.lng) : '')
    }
    setError(null)
    setEditor(e)
  }

  async function commit(
    change: (current: MudMap) => MudMap,
    message: string,
    photos: Parameters<typeof updatePlace>[3] = {},
  ): Promise<boolean> {
    setBusy(true)
    setError(null)
    try {
      const before = (await storage.getMudMap(place.id)) ?? place
      const after = await updatePlace(storage, place.id, change, photos)
      const previous: Partial<MudMap> = {}
      if (!photos?.add?.length && !photos?.remove?.length) {
        for (const k of Object.keys({ ...before, ...after }) as (keyof MudMap)[]) {
          if (k === 'updatedAt' || k === 'id') continue
          if (JSON.stringify(before[k]) !== JSON.stringify(after[k])) Object.assign(previous, { [k]: before[k] })
        }
        setUndo({ before: previous })
      } else {
        setUndo(null)
      }
      await refresh()
      setSaved(message)
      return true
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save to this device.')
      return false
    } finally {
      setBusy(false)
    }
  }

  async function saveEditor() {
    if (!editor || !draft) return
    let ok = false
    if (editor.type === 'details') {
      if (!draft.name.trim()) {
        setError('Give the place a name.')
        return
      }
      ok = await commit(
        (c) => ({ ...c, name: draft.name.trim(), address: draft.address.trim(), suburb: draft.suburb.trim(), region: draft.region ?? '', brand: (draft.brand ?? '').trim() }),
        'Name and address saved',
      )
    } else if (editor.type === 'note') {
      const key = editor.key
      const value = draft[key] ?? ''
      const label = NOTES.find((n) => n.key === key)?.label ?? 'Note'
      ok = await commit((c) => ({ ...c, [key]: value.trim() }), label + ' saved')
    } else if (editor.type === 'tags') {
      const tags = [...new Set(tagsText.split(',').map((t) => t.trim()).filter(Boolean))]
      ok = await commit((c) => ({ ...c, tags, isDepot: !!draft.isDepot }), 'Tags saved')
    } else if (editor.type === 'pin') {
      const parsed = pinText.trim() ? parseLatLngText(pinText) : null
      if (pinText.trim() && (!parsed || !isUsableFix(parsed.lat, parsed.lng))) {
        setError('Could not read those coordinates.')
        return
      }
      const kind = editor.kind
      ok = await commit((c) => withPin(c, kind, parsed), PIN_LABEL[kind] + ' saved')
    }
    if (ok) close()
  }

  function choosePin(p: LatLng | null) {
    setPin(p)
    setPinText(p ? formatLatLng(p.lat, p.lng) : '')
    setError(null)
  }

  async function pinGps(kind: PinKind, immediate: boolean) {
    setBusy(true)
    setError(null)
    const r = await getDeviceFix()
    setBusy(false)
    if (!r.ok) {
      setError(r.message)
      return
    }
    const p = { lat: Math.round(r.fix.lat * 1e6) / 1e6, lng: Math.round(r.fix.lng * 1e6) / 1e6 }
    if (immediate) await commit((c) => withPin(c, kind, p), PIN_LABEL[kind] + ' set to your GPS location')
    else choosePin(p)
  }

  async function addPhotos(files: File[]) {
    if (files.length === 0) return
    setBusy(true)
    setError(null)
    try {
      const now = new Date().toISOString()
      const photos: StoredPhoto[] = []
      for (const f of files) photos.push(await preparePhoto(f, now))
      await commit(
        (c) => ({ ...c, photoIds: [...c.photoIds, ...photos.map((p) => p.id)] }),
        photos.length === 1 ? 'Photo saved' : photos.length + ' photos saved',
        { add: photos },
      )
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not add the photo.')
      setBusy(false)
    }
  }

  async function undoLast() {
    if (!undo) return
    const before = undo.before
    try {
      await updatePlace(storage, place.id, (c) => ({ ...c, ...before }))
      await refresh()
      setUndo(null)
      setSaved('Change undone')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not undo.')
    }
  }

  async function lookupAddress() {
    const p = placePoint(draft ?? place)
    if (!p) {
      setError('Set the place pin first.')
      return
    }
    setBusy(true)
    const r = await geocoder.reverse(p.lat, p.lng)
    setBusy(false)
    if (r.ok) setDraft((d) => (d ? { ...d, address: r.address } : d))
    else setError(r.message)
  }

  async function addToRun(runId: string) {
    const run = await storage.getRunSheet(runId)
    if (!run) return
    const now = new Date().toISOString()
    const stop = createRunStop({ name: place.name, address: place.address, lat: place.lat, lng: place.lng, mudMapId: place.id }, now)
    await storage.saveRunSheet(addRunStop(run, stop, now))
    await refresh()
    navigate('/runs/' + runId)
  }

  const linkedStops = photoStops
    .filter((p) => p.mudMapId === place.id)
    .sort((a, b) => b.capturedAt.localeCompare(a.capturedAt))
  const otherPins = (exclude: PinKind | null) => {
    const out: { point: LatLng; label: string }[] = []
    if (exclude !== 'main') {
      const p = getPin(place, 'main')
      if (p && exclude !== null) out.push({ point: p, label: 'S' })
    }
    if (exclude !== 'dock') {
      const p = getPin(place, 'dock')
      if (p) out.push({ point: p, label: 'D' })
    }
    if (exclude !== 'park') {
      const p = getPin(place, 'park')
      if (p) out.push({ point: p, label: 'P' })
    }
    return out
  }
  const main = getPin(place, 'main')
  const editorTitle =
    !editor ? '' :
    editor.type === 'details' ? 'Edit name and address' :
    editor.type === 'tags' ? 'Edit tags' :
    editor.type === 'note' ? 'Edit ' + (NOTES.find((n) => n.key === editor.key)?.label ?? '').toLowerCase() :
    editor.type === 'pin' ? 'Edit ' + PIN_LABEL[editor.kind].toLowerCase() :
    editor.type === 'run' ? 'Add to a run sheet' : 'Photo'

  const setTag = (tag: string, on: boolean) => {
    const tags = tagsText.split(',').map((t) => t.trim()).filter((t) => t && t !== tag)
    if (on) tags.push(tag)
    setTagsText(tags.join(', '))
  }

  return (
    <div className="page place-page">
      <PageHeader title={place.name} back="/mudmaps" />
      <div className="badges"><PlaceBadges place={place} /></div>
      {place.sample && <p className="notice">Sample mud map kept from an earlier version. You can edit or delete it.</p>}

      <div className="grid2">
        {main ? (
          <a className="btn btn--primary btn--big" href={'https://www.google.com/maps/dir/?api=1&destination=' + main.lat + ',' + main.lng} target="_blank" rel="noreferrer">
            Get there
          </a>
        ) : <span />}
        <button type="button" className="btn btn--big" onClick={() => open({ type: 'run' })}>＋ Add to run</button>
      </div>

      {(saved || (error && !editor)) && (
        <div className={'notice save-status ' + (error ? 'notice--warn' : '')} role="status" data-testid="save-status">
          {error ? <span>{error}</span> : <span>✓ {saved} on this device</span>}
          {!error && undo && <button type="button" className="btn btn--small" onClick={() => void undoLast()}>Undo</button>}
        </div>
      )}

      <Section label="Name and address" testId="details" onEdit={() => open({ type: 'details' })}>
        <Value text={place.name} />
        <Value text={place.address} />
        <div className="small muted">
          {[place.suburb || 'No suburb', place.region || 'No region', place.brand].filter(Boolean).join(' · ')}
        </div>
      </Section>

      <section className="card place-section" data-testid="section-photos">
        <div className="place-section__head">
          <h2 className="card__label">Photos ({place.photoIds.length})</h2>
        </div>
        <div className="grid2">
          <label className="btn edit-btn file-btn">
            📷 Take photo
            <input type="file" accept="image/*" capture="environment" aria-label="Take place photo" data-testid="place-camera" disabled={busy}
              onChange={(e) => { const f = Array.from(e.target.files ?? []); e.target.value = ''; void addPhotos(f) }} />
          </label>
          <label className="btn edit-btn file-btn">
            🖼️ From gallery
            <input type="file" accept="image/*" multiple aria-label="Add place photos from gallery" data-testid="place-gallery" disabled={busy}
              onChange={(e) => { const f = Array.from(e.target.files ?? []); e.target.value = ''; void addPhotos(f) }} />
          </label>
        </div>
        {place.photoIds.length === 0 && <div className="muted small">No photos yet.</div>}
        <div className="place-photos">
          {place.photoIds.map((p, i) => {
            const n = i + 1
            return (
              <div key={p} className={'place-photo ' + (i === 0 ? 'place-photo--cover' : '')} data-testid="place-photo">
                <button type="button" className="place-photo__view" onClick={() => open({ type: 'view', photo: p })} aria-label={'View photo ' + n}>
                  <PlacePhoto id={p} cover={i === 0} index={i} />
                </button>
                {i === 0 && <Badge tone="good">Cover photo</Badge>}
                <div className="place-photo__actions">
                  {i !== 0 && (
                    <button type="button" className="btn edit-btn" disabled={busy}
                      onClick={() => void commit((c) => ({ ...c, photoIds: movePhoto(c.photoIds, p, 0) }), 'Cover photo changed')}>
                      Set as cover
                    </button>
                  )}
                  <button type="button" className="btn edit-btn" disabled={busy || i === 0} aria-label={'Move photo ' + n + ' earlier'}
                    onClick={() => void commit((c) => ({ ...c, photoIds: movePhoto(c.photoIds, p, c.photoIds.indexOf(p) - 1) }), 'Photo order saved')}>
                    ← Earlier
                  </button>
                  <button type="button" className="btn edit-btn" disabled={busy || i === place.photoIds.length - 1} aria-label={'Move photo ' + n + ' later'}
                    onClick={() => void commit((c) => ({ ...c, photoIds: movePhoto(c.photoIds, p, c.photoIds.indexOf(p) + 1) }), 'Photo order saved')}>
                    Later →
                  </button>
                  <button type="button" className="btn edit-btn btn--danger" disabled={busy} aria-label={'Delete photo ' + n}
                    onClick={() => {
                      if (window.confirm('Delete photo ' + n + ' from this place?')) {
                        void commit((c) => ({ ...c, photoIds: c.photoIds.filter((x) => x !== p) }), 'Photo deleted', { remove: [p] })
                      }
                    }}>
                    Delete
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      </section>

      <section className="card place-section" data-testid="section-pins">
        <div className="place-section__head">
          <h2 className="card__label">Map and pins</h2>
        </div>
        {(main || place.dockLat != null || place.parkLat != null) && (
          <PinMap value={main} others={otherPins(null)} />
        )}
        {(place.dockLat != null || place.parkLat != null) && (
          <div className="small muted">Yellow ★ place · Blue D dock · Blue P parking</div>
        )}
        {(['main', 'dock', 'park'] as const).map((kind) => {
          const p = getPin(place, kind)
          return (
            <div className="pin-row" key={kind} data-testid={'pin-' + kind}>
              <div>
                <b>{PIN_LABEL[kind]}</b>
                <div className="mono small muted">{p ? formatLatLng(p.lat, p.lng) : 'Not set'}</div>
              </div>
              <div className="grid2">
                <button type="button" className="btn edit-btn" onClick={() => open({ type: 'pin', kind })} aria-label={'Edit ' + PIN_LABEL[kind].toLowerCase() + ' on map'}>
                  🗺️ {p ? 'Move on map' : 'Set on map'}
                </button>
                <button type="button" className="btn edit-btn" disabled={busy} onClick={() => void pinGps(kind, true)} aria-label={'Use my GPS for ' + PIN_LABEL[kind].toLowerCase()}>
                  📍 Use my GPS
                </button>
              </div>
            </div>
          )
        })}
      </section>

      {NOTES.map((n) => (
        <Section key={n.key} label={n.label} testId={n.key} onEdit={() => open({ type: 'note', key: n.key })}>
          <Value text={place[n.key]} />
        </Section>
      ))}

      <Section label="Tags" testId="tags" onEdit={() => open({ type: 'tags' })}>
        <div className="badges">
          {place.isDepot && <span className="badge badge--depot">🏭 Depot</span>}
          {place.tags.map((t) => <Badge key={t}>{t}</Badge>)}
          {!place.isDepot && place.tags.length === 0 && <span className="muted small">No tags</span>}
        </div>
      </Section>

      <section className="card place-section" data-testid="section-photo-stops">
        <div className="place-section__head">
          <h2 className="card__label">Linked photo stops ({linkedStops.length})</h2>
        </div>
        <Link to={'/stops/new?place=' + encodeURIComponent(place.id)} className="btn edit-btn">📷 New photo stop here</Link>
        {linkedStops.map((p) => (
          <Link key={p.id} to={'/stops/' + p.id} className="small">
            {p.label || formatDateTime(p.capturedAt)}{p.label ? ' · ' + formatDateTime(p.capturedAt) : ''}
          </Link>
        ))}
      </section>

      <ConfirmButton
        label="Delete mud map"
        confirmLabel={'Delete "' + place.name + '" and its photos? It will not be added back automatically.'}
        onConfirm={() => {
          void storage.deleteMudMap(place).then(refresh).then(() => navigate('/mudmaps', { replace: true }))
        }}
      />

      {editor && (
        <Sheet title={editorTitle} onClose={close}>
          {editor.type === 'details' && draft && (
            <>
              {([
                ['name', 'Name'],
                ['address', 'Address'],
                ['suburb', 'Suburb'],
                ['brand', 'Brand'],
              ] as const).map(([k, label]) => (
                <Field key={k} label={label}>
                  <input type="text" value={draft[k] ?? ''} onChange={(e) => setDraft({ ...draft, [k]: e.target.value })} />
                </Field>
              ))}
              <button type="button" className="btn edit-btn" disabled={busy} onClick={() => void lookupAddress()}>
                Get address from place pin
              </button>
              <Field label="Region">
                <select value={draft.region ?? ''} onChange={(e) => setDraft({ ...draft, region: e.target.value })}>
                  <option value="">No region</option>
                  {REGIONS.map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
              </Field>
            </>
          )}

          {editor.type === 'note' && draft && (
            <Field label={NOTES.find((n) => n.key === editor.key)?.label ?? 'Note'} hint={NOTES.find((n) => n.key === editor.key)?.hint}>
              <textarea rows={5} autoFocus value={draft[editor.key] ?? ''} onChange={(e) => setDraft({ ...draft, [editor.key]: e.target.value })} />
            </Field>
          )}

          {editor.type === 'tags' && draft && (
            <>
              <div className="grid2">
                <button type="button" className={'btn edit-btn ' + (tagsText.split(',').map((t) => t.trim()).includes('warehouse') ? 'btn--primary' : '')}
                  aria-pressed={tagsText.split(',').map((t) => t.trim()).includes('warehouse')}
                  onClick={() => setTag('warehouse', !tagsText.split(',').map((t) => t.trim()).includes('warehouse'))}>
                  Warehouse
                </button>
                <button type="button" className={'btn edit-btn ' + (draft.isDepot ? 'btn--primary' : '')}
                  aria-pressed={!!draft.isDepot} onClick={() => setDraft({ ...draft, isDepot: !draft.isDepot })}>
                  🏭 Depot badge
                </button>
              </div>
              <Field label="Tags" hint="Comma separated.">
                <input type="text" value={tagsText} onChange={(e) => setTagsText(e.target.value)} />
              </Field>
            </>
          )}

          {editor.type === 'pin' && (
            <>
              <p className="small muted">Drag the yellow pin, tap the map, use your GPS, or type coordinates.</p>
              <PinMap value={pin} fallback={main} others={otherPins(editor.kind)} onChange={choosePin} height={320} />
              <div className="grid2">
                <button type="button" className="btn edit-btn" disabled={busy} onClick={() => void pinGps(editor.kind, false)}>📍 Use my GPS</button>
                <button type="button" className="btn edit-btn" onClick={() => choosePin(null)}>Clear pin</button>
              </div>
              {editor.kind !== 'main' && main && (
                <button type="button" className="btn edit-btn" onClick={() => choosePin(main)}>Use the same spot as the place pin</button>
              )}
              <Field label="Coordinates (latitude, longitude)">
                <input type="text" value={pinText} placeholder="-27.422364, 153.091497"
                  onChange={(e) => {
                    setPinText(e.target.value)
                    const p = parseLatLngText(e.target.value)
                    if (p) setPin(p)
                    else if (!e.target.value.trim()) setPin(null)
                  }} />
              </Field>
            </>
          )}

          {editor.type === 'run' && (
            sortSheetsNewestFirst(runSheets.filter((r) => !r.closedAt)).length === 0 ? (
              <Empty>
                <p>No open run sheets.</p>
                <Link to="/runs" className="btn">Go to run sheets</Link>
              </Empty>
            ) : (
              <ul className="list">
                {sortSheetsNewestFirst(runSheets.filter((r) => !r.closedAt)).map((r) => (
                  <li key={r.id}>
                    <button type="button" className="card card--button" onClick={() => void addToRun(r.id)}>
                      <div className="card__title">{r.runName}</div>
                      <div className="small muted">{r.date}{r.truck ? ' · ' + r.truck : ''}</div>
                    </button>
                  </li>
                ))}
              </ul>
            )
          )}

          {editor.type === 'view' && <LargePhoto id={editor.photo} />}

          {error && <p className="notice notice--warn" role="alert">{error}</p>}

          {editor.type !== 'run' && editor.type !== 'view' && (
            <div className="editor-actions">
              <button type="button" className="btn btn--big" onClick={close}>Cancel</button>
              <button type="button" className="btn btn--primary btn--big" disabled={busy} onClick={() => void saveEditor()}>
                {busy ? 'Saving…' : 'Save'}
              </button>
            </div>
          )}
        </Sheet>
      )}
    </div>
  )
}

function LargePhoto({ id }: { id: string }) {
  const url = usePhotoUrl(id)
  return url ? <img className="place-large" src={url} alt="Place photo full size" /> : null
}
