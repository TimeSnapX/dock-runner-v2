import { useState } from 'react'
import { useApp } from '../../app/AppContext'
import type { AddressInfo } from '../../domain/types'
import { Field } from '../../ui/components'

const ADDRESS_SOURCE_LABEL: Record<AddressInfo['source'], string> = {
  nominatim: 'Looked up (OpenStreetMap)',
  cache: 'Saved lookup (OpenStreetMap)',
  manual: 'Edited manually',
  none: 'No address yet',
}

/** Address pinning: reverse geocode a point, with manual edit and offline fallback. */
export function AddressEditor({
  lat,
  lng,
  value,
  onChange,
}: {
  lat: number
  lng: number
  value: AddressInfo
  onChange: (a: AddressInfo) => void
}) {
  const { geocoder } = useApp()
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)

  async function lookup(forceRefresh = false) {
    setBusy(true)
    setMsg(null)
    const r = await geocoder.reverse(lat, lng, { forceRefresh })
    setBusy(false)
    if (r.ok) {
      onChange({ text: r.address, source: r.source, resolvedAt: new Date().toISOString() })
    } else {
      setMsg(r.message)
    }
  }

  return (
    <div className="address-editor">
      <Field label="Address" hint={ADDRESS_SOURCE_LABEL[value.source]}>
        <input
          type="text"
          value={value.text}
          placeholder="Street address"
          onChange={(e) =>
            onChange({ text: e.target.value, source: e.target.value.trim() ? 'manual' : 'none', resolvedAt: new Date().toISOString() })
          }
        />
      </Field>
      <div className="row">
        <button type="button" className="btn" onClick={() => void lookup(value.source !== 'none')} disabled={busy}>
          {busy ? 'Looking up…' : value.text ? 'Look up again' : 'Look up address'}
        </button>
      </div>
      {msg && <p className="notice notice--warn">{msg}</p>}
      <p className="fine muted">Address lookups use OpenStreetMap Nominatim (max 1 per second, results saved on this device).</p>
    </div>
  )
}
