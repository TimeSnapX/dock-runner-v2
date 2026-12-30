import { useCallback, useEffect, useState } from 'react'
import { useApp, usePhotoUrl } from '../../app/AppContext'
import {
  axleGroupsFor,
  formatKg,
  formatLoadValue,
  formatNet,
  fromLocalInput,
  grossWeight,
  hasPalletRecord,
  orderedWeighings,
  PALLET_EXTRA_FIELDS,
  PALLET_NET_LABEL,
  PALLET_TYPES,
  palletCountFields,
  parseLoadNumber,
  runPallets,
  stageLabel,
  stopPallets,
  toLocalInput,
  validateLoadFields,
  WEIGHBRIDGE_FIELDS,
  WEIGHING_STAGES,
  type AxleGroupDef,
  type LoadFieldDef,
  type WeighingStage,
} from '../../domain/load'
import { newId } from '../../domain/photoStop'
import type { FieldValues, RunSheet, RunStop, StoredPhoto, Weighing } from '../../domain/types'
import { preparePhoto } from '../../services/photos'
import { updateRun } from '../../services/runEdits'
import { storage } from '../../services/storage'
import { Field, Sheet } from '../../ui/components'

function LoadInput({ field, value, onChange }: { field: LoadFieldDef; value: string; onChange: (v: string) => void }) {
  const numeric = field.kind === 'count' || field.kind === 'number'
  return (
    <Field label={field.label + (field.optional ? ' (optional)' : '')}>
      {field.kind === 'datetime' ? (
        <input type="datetime-local" value={toLocalInput(value)} onChange={(e) => onChange(fromLocalInput(e.target.value))} />
      ) : (
        <input
          type="text"
          inputMode={field.kind === 'count' ? 'numeric' : field.kind === 'number' ? 'decimal' : undefined}
          pattern={numeric ? (field.kind === 'count' ? '[0-9]*' : '[0-9]*[.]?[0-9]*') : undefined}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </Field>
  )
}

const show = (n: number | null) => (n === null ? '—' : String(n))

function PalletTable({ rows }: { rows: { key: string; label: string; delivered: number | null; returned: number | null; net: number | null }[] }) {
  return (
    <div className="load-table-wrap">
      <table className="load-table">
        <thead>
          <tr><th>Pallets</th><th>Delivered</th><th>Returned</th><th>Net</th></tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}>
              <th scope="row">{r.label}</th>
              <td>{show(r.delivered)}</td>
              <td>{show(r.returned)}</td>
              <td><b>{formatNet(r.net)}</b></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function SaveActions({ busy, onCancel, label = 'Save' }: { busy: boolean; onCancel: () => void; label?: string }) {
  return (
    <div className="editor-actions">
      <button type="button" className="btn btn--big" onClick={onCancel}>Cancel</button>
      <button type="submit" className="btn btn--primary btn--big" disabled={busy}>{busy ? 'Saving…' : label}</button>
    </div>
  )
}

const message = (e: unknown) => (e instanceof Error ? e.message : 'Could not save to this device.')

export function StopPallets({ runId, stop }: { runId: string; stop: RunStop }) {
  const { refresh } = useApp()
  const [draft, setDraft] = useState<FieldValues | null>(null)
  const [shown, setShown] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const close = useCallback(() => { setDraft(null); setError(null) }, [])

  function open() {
    const values = { ...(stop.pallets ?? {}) }
    setDraft(values)
    setShown(PALLET_TYPES.filter((t) => !t.optional || palletCountFields(t.id).some((f) => (values[f.key] ?? '') !== '')).map((t) => t.id))
  }

  async function save() {
    if (!draft) return
    const fields = [...PALLET_TYPES.flatMap((t) => palletCountFields(t.id)), ...PALLET_EXTRA_FIELDS]
    const err = validateLoadFields(fields, draft)
    if (err) { setError(err); return }
    const clean: FieldValues = {}
    for (const [k, v] of Object.entries(draft)) if (v.trim() !== '') clean[k] = v.trim()
    setBusy(true)
    try {
      await updateRun(storage, runId, (r) => ({
        ...r,
        stops: r.stops.map((s) => (s.id === stop.id ? { ...s, pallets: clean } : s)),
      }))
      await refresh()
      close()
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }

  const recorded = hasPalletRecord(stop)
  const types = PALLET_TYPES.filter((t) => !t.optional || palletCountFields(t.id).some((f) => (stop.pallets?.[f.key] ?? '') !== ''))

  return (
    <div className="stop-pallets" data-testid={'pallets-' + stop.id}>
      <div className="place-section__head">
        <b>Pallets</b>
        <button type="button" className="btn edit-btn" onClick={open} aria-label={(recorded ? 'Edit pallets for ' : 'Record pallets for ') + stop.name}>
          {recorded ? '✎ Edit' : '＋ Record pallets'}
        </button>
      </div>
      {recorded && (
        <>
          <PalletTable rows={types.map((t) => ({ key: t.id, label: t.label, ...stopPallets(stop, t.id) }))} />
          {PALLET_EXTRA_FIELDS.map((f) => stop.pallets?.[f.key] ? (
            <div key={f.key} className="small muted">{f.label}: {formatLoadValue(f, stop.pallets[f.key])}</div>
          ) : null)}
          <div className="fine muted">{PALLET_NET_LABEL}</div>
        </>
      )}
      {draft && (
        <Sheet title={'Pallets · ' + stop.name} onClose={close}>
          <form className="load-form" onSubmit={(e) => { e.preventDefault(); void save() }}>
            {PALLET_TYPES.filter((t) => shown.includes(t.id)).map((t) => {
              const fields = palletCountFields(t.id)
              const preview = stopPallets({ ...stop, pallets: draft }, t.id)
              return (
                <fieldset key={t.id} className="load-fieldset">
                  <legend>{t.label} pallets</legend>
                  <div className="grid2">
                    {fields.map((f) => (
                      <LoadInput key={f.key} field={{ ...f, optional: false }} value={draft[f.key] ?? ''}
                        onChange={(v) => setDraft((d) => ({ ...(d ?? {}), [f.key]: v }))} />
                    ))}
                  </div>
                  <div className="small muted">{PALLET_NET_LABEL}: <b>{formatNet(preview.net)}</b></div>
                  {t.optional && (
                    <button type="button" className="btn btn--small" onClick={() => {
                      setShown(shown.filter((x) => x !== t.id))
                      setDraft((d) => {
                        const next = { ...(d ?? {}) }
                        for (const f of fields) delete next[f.key]
                        return next
                      })
                    }}>Remove {t.label}</button>
                  )}
                </fieldset>
              )
            })}
            <div className="row row--wrap">
              {PALLET_TYPES.filter((t) => !shown.includes(t.id)).map((t) => (
                <button key={t.id} type="button" className="btn edit-btn" onClick={() => setShown([...shown, t.id])}>
                  ＋ Add {t.label} pallets
                </button>
              ))}
            </div>
            {PALLET_EXTRA_FIELDS.map((f) => (
              <LoadInput key={f.key} field={f} value={draft[f.key] ?? ''} onChange={(v) => setDraft((d) => ({ ...(d ?? {}), [f.key]: v }))} />
            ))}
            {error && <p className="notice notice--warn" role="alert">{error}</p>}
            <SaveActions busy={busy} onCancel={close} />
          </form>
        </Sheet>
      )}
    </div>
  )
}

function DocketPhoto({ id }: { id: string }) {
  const url = usePhotoUrl(id)
  return url ? <img className="docket-photo" src={url} alt="Weighbridge docket" /> : null
}

export function RunWeighbridge({ run }: { run: RunSheet }) {
  const { settings, refresh } = useApp()
  const [draft, setDraft] = useState<Weighing | null>(null)
  const [newPhoto, setNewPhoto] = useState<StoredPhoto | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [configuring, setConfiguring] = useState(false)
  const [preview, setPreview] = useState<{ id: string; url: string } | null>(null)
  const newPhotoUrl = newPhoto && preview?.id === newPhoto.id ? preview.url : null

  useEffect(() => {
    if (!newPhoto) return
    const url = URL.createObjectURL(newPhoto.blob)
    // The URL is an external resource created for this effect.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPreview({ id: newPhoto.id, url })
    return () => URL.revokeObjectURL(url)
  }, [newPhoto])

  const close = useCallback(() => {
    setDraft(null)
    setNewPhoto(null)
    setError(null)
  }, [])

  function open(stage: WeighingStage) {
    const existing = run.weighings?.find((w) => w.stage === stage)
    setDraft(existing
      ? structuredClone(existing)
      : {
          stage,
          fields: { time: new Date().toISOString() },
          axles: axleGroupsFor(settings).map((a) => ({ ...a, weightKg: '' })),
          docketPhotoId: null,
        })
    setNewPhoto(null)
    setError(null)
  }

  async function choosePhoto(file: File | null) {
    if (!file) return
    try {
      const p = await preparePhoto(file, new Date().toISOString())
      setNewPhoto(p)
      setDraft((d) => (d ? { ...d, docketPhotoId: p.id } : d))
    } catch (e) {
      setError(message(e))
    }
  }

  async function save() {
    if (!draft) return
    const err = validateLoadFields(WEIGHBRIDGE_FIELDS, draft.fields)
    if (err) { setError(err); return }
    for (const a of draft.axles) {
      if (!parseLoadNumber(a.weightKg, 'number').ok) {
        setError(a.label + ' weight must be a number of kg, 0 or more.')
        return
      }
    }
    setBusy(true)
    try {
      const latest = await storage.getRunSheet(run.id)
      const oldPhoto = latest?.weighings?.find((w) => w.stage === draft.stage)?.docketPhotoId ?? null
      await updateRun(
        storage,
        run.id,
        (r) => ({ ...r, weighings: [...(r.weighings ?? []).filter((w) => w.stage !== draft.stage), draft] }),
        {
          add: newPhoto && draft.docketPhotoId === newPhoto.id ? [newPhoto] : [],
          remove: oldPhoto && oldPhoto !== draft.docketPhotoId ? [oldPhoto] : [],
        },
      )
      await refresh()
      close()
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }

  async function remove(w: Weighing) {
    if (!window.confirm('Delete the ' + stageLabel(w.stage).toLowerCase() + ' weighbridge record?')) return
    try {
      await updateRun(
        storage,
        run.id,
        (r) => ({ ...r, weighings: (r.weighings ?? []).filter((x) => x.stage !== w.stage) }),
        { remove: w.docketPhotoId ? [w.docketPhotoId] : [] },
      )
      await refresh()
    } catch (e) {
      setError(message(e))
    }
  }

  const weighings = orderedWeighings(run)
  const loaded = weighings.find((w) => w.stage === 'loaded')
  const empty = weighings.find((w) => w.stage === 'empty')
  const loadedKg = loaded ? grossWeight(loaded) : null
  const emptyKg = empty ? grossWeight(empty) : null

  return (
    <section className="card place-section" data-testid="weighbridge">
      <div className="place-section__head">
        <h2 className="card__label">Weighbridge</h2>
        <button type="button" className="btn edit-btn" onClick={() => setConfiguring(true)}>Axle groups</button>
      </div>
      {weighings.length === 0 && <div className="muted small">No weighbridge record. Optional: record one weighing, or before and after.</div>}
      {weighings.map((w) => (
        <div key={w.stage} className="weighing" data-testid={'weighing-' + w.stage}>
          <div className="place-section__head">
            <b>{stageLabel(w.stage)}</b>
            <button type="button" className="btn edit-btn" onClick={() => open(w.stage)} aria-label={'Edit weighbridge ' + stageLabel(w.stage)}>✎ Edit</button>
          </div>
          {WEIGHBRIDGE_FIELDS.map((f) => w.fields[f.key] ? (
            <div key={f.key} className="small"><span className="muted">{f.label}: </span>{formatLoadValue(f, w.fields[f.key])}</div>
          ) : null)}
          <table className="load-table">
            <tbody>
              {w.axles.map((a) => (
                <tr key={a.id}>
                  <th scope="row">{a.label}</th>
                  <td>{a.weightKg.trim() ? formatKg(Number(a.weightKg)) : '—'}</td>
                </tr>
              ))}
              <tr><th scope="row">Gross total</th><td><b>{formatKg(grossWeight(w))}</b></td></tr>
            </tbody>
          </table>
          {w.docketPhotoId && <DocketPhoto id={w.docketPhotoId} />}
          <button type="button" className="btn btn--small btn--danger" onClick={() => void remove(w)}>Delete weighing</button>
        </div>
      ))}
      {loadedKg !== null && emptyKg !== null && (
        <div className="small">Loaded − empty: <b>{formatKg(Math.round((loadedKg - emptyKg) * 1000) / 1000)}</b></div>
      )}
      <div className="load-add">
        {WEIGHING_STAGES.filter((s) => !weighings.some((w) => w.stage === s.id)).map((s) => (
          <button key={s.id} type="button" className="btn edit-btn" onClick={() => open(s.id)}>＋ {s.label}</button>
        ))}
      </div>
      {error && !draft && <p className="notice notice--warn" role="alert">{error}</p>}

      {draft && (
        <Sheet title={'Weighbridge · ' + stageLabel(draft.stage)} onClose={close}>
          <form className="load-form" onSubmit={(e) => { e.preventDefault(); void save() }}>
            {draft.axles.map((a, i) => (
              <Field key={a.id} label={a.label + ' (kg)'}>
                <input type="text" inputMode="decimal" value={a.weightKg}
                  onChange={(e) => {
                    const v = e.target.value
                    setDraft((d) => d ? { ...d, axles: d.axles.map((x, j) => (j === i ? { ...x, weightKg: v } : x)) } : d)
                  }} />
              </Field>
            ))}
            {axleGroupsFor(settings).some((a) => !draft.axles.some((x) => x.id === a.id)) && (
              <button type="button" className="btn" onClick={() => setDraft((d) => d ? {
                ...d,
                axles: [...d.axles, ...axleGroupsFor(settings).filter((a) => !d.axles.some((x) => x.id === a.id)).map((a) => ({ ...a, weightKg: '' }))],
              } : d)}>Add other configured axle groups</button>
            )}
            <div className="notice" data-testid="weighing-gross"><b>Gross total: {formatKg(grossWeight(draft))}</b></div>
            {WEIGHBRIDGE_FIELDS.map((f) => (
              <LoadInput key={f.key} field={f} value={draft.fields[f.key] ?? ''}
                onChange={(v) => setDraft((d) => d ? { ...d, fields: { ...d.fields, [f.key]: v } } : d)} />
            ))}
            <div className="field">
              <span className="field__label">Docket photo (optional)</span>
              {newPhotoUrl ? <img className="docket-photo" src={newPhotoUrl} alt="Weighbridge docket" /> :
                draft.docketPhotoId ? <DocketPhoto id={draft.docketPhotoId} /> : null}
              <div className="grid2">
                <label className="btn edit-btn file-btn">
                  📷 Take photo
                  <input type="file" accept="image/*" capture="environment" aria-label="Take docket photo"
                    onChange={(e) => { const f = e.target.files?.[0] ?? null; e.target.value = ''; void choosePhoto(f) }} />
                </label>
                <label className="btn edit-btn file-btn">
                  🖼️ From gallery
                  <input type="file" accept="image/*" aria-label="Choose docket photo from gallery"
                    onChange={(e) => { const f = e.target.files?.[0] ?? null; e.target.value = ''; void choosePhoto(f) }} />
                </label>
              </div>
              {draft.docketPhotoId && (
                <button type="button" className="btn btn--danger" onClick={() => {
                  setNewPhoto(null)
                  setDraft((d) => d ? { ...d, docketPhotoId: null } : d)
                }}>Remove docket photo</button>
              )}
            </div>
            {error && <p className="notice notice--warn" role="alert">{error}</p>}
            <SaveActions busy={busy} onCancel={close} />
          </form>
        </Sheet>
      )}
      {configuring && <AxleConfig onClose={() => setConfiguring(false)} />}
    </section>
  )
}

function AxleConfig({ onClose }: { onClose: () => void }) {
  const { settings, saveSettings } = useApp()
  const [groups, setGroups] = useState<AxleGroupDef[]>(() => axleGroupsFor(settings).map((a) => ({ ...a })))
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  function move(i: number, d: -1 | 1) {
    const j = i + d
    if (j < 0 || j >= groups.length) return
    const next = [...groups]
    const a = next[i]!
    next[i] = next[j]!
    next[j] = a
    setGroups(next)
  }

  async function save() {
    const clean = groups.map((g) => ({ ...g, label: g.label.trim() }))
    if (clean.length === 0) { setError('Keep at least one axle group.'); return }
    if (clean.some((g) => !g.label)) { setError('Give every axle group a name.'); return }
    setBusy(true)
    try {
      await saveSettings({ ...settings, axleGroups: clean })
      onClose()
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet title="Configure axle groups" onClose={onClose}>
      <form className="load-form" onSubmit={(e) => { e.preventDefault(); void save() }}>
        <p className="small muted">Used for new weighings. Weighings already saved keep their original axle groups.</p>
        {groups.map((g, i) => (
          <div key={g.id} className="axle-config">
            <Field label={'Axle group ' + (i + 1)}>
              <input type="text" value={g.label} onChange={(e) => setGroups(groups.map((x) => x.id === g.id ? { ...x, label: e.target.value } : x))} />
            </Field>
            <div className="row">
              <button type="button" className="btn btn--small" disabled={i === 0} onClick={() => move(i, -1)} aria-label={'Move axle group ' + (i + 1) + ' up'}>↑</button>
              <button type="button" className="btn btn--small" disabled={i === groups.length - 1} onClick={() => move(i, 1)} aria-label={'Move axle group ' + (i + 1) + ' down'}>↓</button>
              <button type="button" className="btn btn--small btn--danger" onClick={() => setGroups(groups.filter((x) => x.id !== g.id))} aria-label={'Remove axle group ' + (i + 1)}>Remove</button>
            </div>
          </div>
        ))}
        <button type="button" className="btn edit-btn" onClick={() => setGroups([...groups, { id: newId('axle'), label: '' }])}>＋ Add axle group</button>
        {error && <p className="notice notice--warn" role="alert">{error}</p>}
        <SaveActions busy={busy} onCancel={onClose} />
      </form>
    </Sheet>
  )
}

export function RunPalletTotals({ run }: { run: RunSheet }) {
  const types = PALLET_TYPES.filter((t) => {
    if (!t.optional) return true
    const p = runPallets(run, t.id)
    return p.delivered !== null || p.returned !== null
  })
  return (
    <section className="card place-section" data-testid="pallet-totals">
      <h2 className="card__label">Pallet totals for this run</h2>
      <PalletTable rows={types.map((t) => ({ key: t.id, label: t.label, ...runPallets(run, t.id) }))} />
      <div className="fine muted">{PALLET_NET_LABEL}</div>
    </section>
  )
}
