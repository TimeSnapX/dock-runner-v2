import { formatDateKey, formatDateTime, formatTime } from './format'
import { formatLatLng } from './geo'
import { LOCATION_SOURCE_LABEL } from './photoStop'
import { STATUS_LABEL, summariseRun } from './runSheet'
import type { PhotoStop, RunSheet } from './types'
import {
  formatKg,
  formatLoadValue,
  grossWeight,
  orderedWeighings,
  PALLET_EXTRA_FIELDS,
  PALLET_NET_LABEL,
  PALLET_TYPES,
  runPallets,
  stageLabel,
  stopPallets,
  WEIGHBRIDGE_FIELDS,
} from './load'

export function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return ''
  const s = String(value)
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function toCsv(rows: (string | number | null | undefined)[][]): string {
  return rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n'
}

export function escapeHtml(s: string | number | null | undefined): string {
  if (s === null || s === undefined) return ''
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function palletHeaders(): string[] {
  return [
    ...PALLET_TYPES.flatMap((t) => [t.label + ' delivered', t.label + ' returned', t.label + ' net (delivered - returned)']),
    ...PALLET_EXTRA_FIELDS.map((f) => f.label),
  ]
}

function palletCsv(c: { delivered: number | null; returned: number | null; net: number | null }): (number | string)[] {
  return [c.delivered ?? '', c.returned ?? '', c.net ?? '']
}

export function runSheetCsv(sheet: RunSheet, photoStops: Map<string, PhotoStop>): string {
  const rows: (string | number | null)[][] = [
    [
      'Run',
      'Date',
      'Truck / rego',
      'Driver',
      'Stop #',
      'Stop',
      'Address',
      'Status',
      'Status time',
      'Notes',
      'Photo stops',
      'Photo stop times',
      'Photo stop coordinates',
      'Location sources',
      ...palletHeaders(),
    ],
  ]
  sheet.stops.forEach((s, i) => {
    const linked = s.photoStopIds.map((id) => photoStops.get(id)).filter((p): p is PhotoStop => !!p)
    rows.push([
      sheet.runName,
      sheet.date,
      sheet.truck,
      sheet.driver,
      i + 1,
      s.name,
      s.address,
      STATUS_LABEL[s.status],
      s.statusAt ?? '',
      s.notes,
      linked.length,
      linked.map((p) => p.capturedAt).join(' | '),
      linked.map((p) => formatLatLng(p.lat, p.lng)).join(' | '),
      linked.map((p) => LOCATION_SOURCE_LABEL[p.locationSource]).join(' | '),
      ...PALLET_TYPES.flatMap((t) => palletCsv(stopPallets(s, t.id))),
      ...PALLET_EXTRA_FIELDS.map((f) => s.pallets?.[f.key] ?? ''),
    ])
  })
  if (sheet.stops.length === 0) {
    rows.push([sheet.runName, sheet.date, sheet.truck, sheet.driver, '', '', '', '', '', sheet.notes, 0, '', '', '', ...palletHeaders().map(() => '')])
  }
  rows.push([])
  rows.push(['Pallet totals', ...palletHeaders().slice(0, PALLET_TYPES.length * 3)])
  rows.push(['Run total', ...PALLET_TYPES.flatMap((t) => palletCsv(runPallets(sheet, t.id)))])
  rows.push([])
  rows.push(['Weighbridge', ...WEIGHBRIDGE_FIELDS.map((f) => f.label), 'Axle group', 'Weight (kg)'])
  for (const w of orderedWeighings(sheet)) {
    const details = WEIGHBRIDGE_FIELDS.map((f) => w.fields[f.key] ?? '')
    for (const a of w.axles) rows.push([stageLabel(w.stage), ...details, a.label, a.weightKg.trim()])
    rows.push([stageLabel(w.stage), ...details, 'Gross total', grossWeight(w) ?? ''])
  }
  return toCsv(rows)
}

export function photoStopsCsv(stops: PhotoStop[]): string {
  const rows: (string | number | null)[][] = [
    ['Label', 'Captured at', 'Time source', 'Latitude', 'Longitude', 'Accuracy (m)', 'Location source', 'Address', 'Address source', 'Outside service area', 'Notes'],
  ]
  for (const s of stops) {
    rows.push([
      s.label,
      s.capturedAt,
      s.timeSource,
      s.lat,
      s.lng,
      s.accuracy,
      LOCATION_SOURCE_LABEL[s.locationSource],
      s.address.text,
      s.address.source,
      s.outsideServiceArea ? 'yes' : 'no',
      s.notes,
    ])
  }
  return toCsv(rows)
}

function palletTypesFor(s: RunSheet['stops'][number]) {
  return PALLET_TYPES.filter((t) => {
    const c = stopPallets(s, t.id)
    return c.delivered !== null || c.returned !== null
  })
}

function loadSummaryHtml(sheet: RunSheet, docketPhotos: Map<string, string> | undefined, includePhotos: boolean): string {
  const display = (n: number | null) => (n === null ? '—' : String(n))
  const types = PALLET_TYPES.filter((t) => {
    if (!t.optional) return true
    const c = runPallets(sheet, t.id)
    return c.delivered !== null || c.returned !== null
  })
  const pallets = types.map((t) => {
    const c = runPallets(sheet, t.id)
    return `<tr><th>${escapeHtml(t.label)}</th><td>${display(c.delivered)}</td><td>${display(c.returned)}</td><td><b>${c.net !== null && c.net > 0 ? '+' : ''}${display(c.net)}</b></td></tr>`
  }).join('')
  const weighings = orderedWeighings(sheet)
  const weighHtml = weighings.length === 0
    ? '<p class="muted">No weighbridge record.</p>'
    : weighings.map((w) => {
        const details = WEIGHBRIDGE_FIELDS.map((f) =>
          `<div><b>${escapeHtml(f.label)}:</b> ${escapeHtml(formatLoadValue(f, w.fields[f.key]) || '—')}</div>`,
        ).join('')
        const axles = w.axles.map((a) =>
          `<tr><td>${escapeHtml(a.label)}</td><td>${escapeHtml(a.weightKg.trim() ? formatKg(Number(a.weightKg)) : '—')}</td></tr>`,
        ).join('')
        const photo = includePhotos && w.docketPhotoId ? docketPhotos?.get(w.docketPhotoId) : undefined
        return `<div class="weighing"><h3>${escapeHtml(stageLabel(w.stage))}</h3>${details}
<table><thead><tr><th>Axle group</th><th>Weight</th></tr></thead><tbody>${axles}
<tr><th>Gross total</th><th>${escapeHtml(formatKg(grossWeight(w)))}</th></tr></tbody></table>
${photo ? `<div class="photo"><img src="${photo}" alt="Weighbridge docket"><div class="meta">Weighbridge docket</div></div>` : w.docketPhotoId ? '<div class="meta">Docket photo attached on device.</div>' : ''}</div>`
      }).join('')
  return `<h2>Pallet totals</h2>
<table><thead><tr><th>Pallets</th><th>Delivered</th><th>Returned</th><th>${escapeHtml(PALLET_NET_LABEL)}</th></tr></thead>
<tbody>${pallets}</tbody></table>
<h2>Weighbridge</h2>
${weighHtml}`
}

export interface PrintablePhoto {
  stop: PhotoStop
  /** data: URL of the photo, if it should be embedded. */
  dataUrl: string | null
}

/** Self-contained printable HTML for a run sheet (print or "Save as PDF" from the browser). */
export function runSheetHtml(
  sheet: RunSheet,
  photos: Map<string, PrintablePhoto>,
  opts: { generatedAt: string; includePhotos?: boolean; docketPhotos?: Map<string, string> },
): string {
  const sum = summariseRun(sheet)
  const includePhotos = opts.includePhotos ?? true
  const stopRows = sheet.stops
    .map((s, i) => {
      const linked = s.photoStopIds.map((id) => photos.get(id)).filter((p): p is PrintablePhoto => !!p)
      const photoHtml = linked
        .map((p) => {
          const st = p.stop
          const img = includePhotos && p.dataUrl ? `<img src="${p.dataUrl}" alt="Delivery photo">` : ''
          return `<div class="photo">${img}<div class="meta">${escapeHtml(formatDateTime(st.capturedAt))}<br>${escapeHtml(
            formatLatLng(st.lat, st.lng),
          )}<br>${escapeHtml(LOCATION_SOURCE_LABEL[st.locationSource])}${
            st.outsideServiceArea ? '<br><b>Outside service area</b>' : ''
          }${st.address.text ? `<br>${escapeHtml(st.address.text)}` : ''}</div></div>`
        })
        .join('')
      const palletHtml = palletTypesFor(s).map((t) => {
        const c = stopPallets(s, t.id)
        return `<div><b>${escapeHtml(t.label)}</b>: delivered ${c.delivered ?? '—'}, returned ${c.returned ?? '—'}, net ${c.net === null ? '—' : (c.net > 0 ? '+' : '') + c.net}</div>`
      }).join('') + PALLET_EXTRA_FIELDS.map((f) =>
        s.pallets?.[f.key] ? `<div>${escapeHtml(f.label)}: ${escapeHtml(s.pallets[f.key])}</div>` : '',
      ).join('')
      return `<tr class="s-${s.status}">
        <td>${i + 1}</td>
        <td><b>${escapeHtml(s.name)}</b>${s.address ? `<br><span class="muted">${escapeHtml(s.address)}</span>` : ''}</td>
        <td>${escapeHtml(STATUS_LABEL[s.status])}</td>
        <td>${escapeHtml(s.statusAt ? formatTime(s.statusAt) : '')}</td>
        <td>${escapeHtml(s.notes)}</td>
        <td>${palletHtml || '<span class="muted">—</span>'}</td>
        <td>${photoHtml || '<span class="muted">—</span>'}</td>
      </tr>`
    })
    .join('\n')

  return `<!doctype html>
<html lang="en-AU"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Run sheet ${escapeHtml(sheet.runName)} ${escapeHtml(sheet.date)}</title>
<style>
  body { font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: #111; margin: 16px; }
  h1 { font-size: 20px; margin: 0 0 4px; }
  .head { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4px 16px; margin: 8px 0 12px; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th, td { border: 1px solid #999; padding: 6px; vertical-align: top; text-align: left; }
  th { background: #eee; }
  .muted { color: #555; }
  .photo { display: flex; gap: 6px; margin-bottom: 4px; }
  .photo img { width: 90px; height: 90px; object-fit: cover; border: 1px solid #ccc; }
  .meta { font-size: 11px; }
  .s-failed td:nth-child(3) { color: #b00020; font-weight: bold; }
  .s-partial td:nth-child(3) { color: #8a5a00; font-weight: bold; }
  .foot { margin-top: 12px; font-size: 11px; color: #555; }
  .sign { margin-top: 24px; display: flex; gap: 32px; }
  .sign div { flex: 1; border-top: 1px solid #333; padding-top: 4px; font-size: 12px; }
  @media print { body { margin: 0; } }
</style></head><body>
<h1>E-run sheet: ${escapeHtml(sheet.runName)}</h1>
<div class="head">
  <div><b>Date:</b> ${escapeHtml(formatDateKey(sheet.date))}</div>
  <div><b>Truck / rego:</b> ${escapeHtml(sheet.truck || '—')}</div>
  <div><b>Driver:</b> ${escapeHtml(sheet.driver || '—')}</div>
  <div><b>Stops:</b> ${sum.total} (delivered ${sum.delivered}, partial ${sum.partial}, failed ${sum.failed}, pending ${sum.pending})</div>
</div>
${sheet.notes ? `<p><b>Run notes:</b> ${escapeHtml(sheet.notes)}</p>` : ''}
<table><thead><tr><th>#</th><th>Stop</th><th>Status</th><th>Time</th><th>Notes</th><th>Pallets</th><th>Photo stops</th></tr></thead>
<tbody>
${stopRows || '<tr><td colspan="7" class="muted">No stops.</td></tr>'}
</tbody></table>
${loadSummaryHtml(sheet, opts.docketPhotos, includePhotos)}
<div class="sign"><div>Driver signature</div><div>Received / checked by</div></div>
<p class="foot">Generated ${escapeHtml(formatDateTime(opts.generatedAt))} by Dock Runner V2. Data stored on the driver's device.</p>
</body></html>`
}

export function safeFileName(s: string): string {
  return s.replace(/[^a-z0-9-_]+/gi, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'run-sheet'
}
