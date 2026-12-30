import { formatDateKey, formatDateTime, formatTime } from './format'
import { formatLatLng } from './geo'
import { LOCATION_SOURCE_LABEL } from './photoStop'
import { STATUS_LABEL, summariseRun } from './runSheet'
import type { PhotoStop, RunSheet } from './types'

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
    ])
  })
  if (sheet.stops.length === 0) {
    rows.push([sheet.runName, sheet.date, sheet.truck, sheet.driver, '', '', '', '', '', sheet.notes, 0, '', '', ''])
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

export interface PrintablePhoto {
  stop: PhotoStop
  /** data: URL of the photo, if it should be embedded. */
  dataUrl: string | null
}

/** Self-contained printable HTML for a run sheet (print or "Save as PDF" from the browser). */
export function runSheetHtml(
  sheet: RunSheet,
  photos: Map<string, PrintablePhoto>,
  opts: { generatedAt: string; includePhotos?: boolean },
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
      return `<tr class="s-${s.status}">
        <td>${i + 1}</td>
        <td><b>${escapeHtml(s.name)}</b>${s.address ? `<br><span class="muted">${escapeHtml(s.address)}</span>` : ''}</td>
        <td>${escapeHtml(STATUS_LABEL[s.status])}</td>
        <td>${escapeHtml(s.statusAt ? formatTime(s.statusAt) : '')}</td>
        <td>${escapeHtml(s.notes)}</td>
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
<table><thead><tr><th>#</th><th>Stop</th><th>Status</th><th>Time</th><th>Notes</th><th>Photo stops</th></tr></thead>
<tbody>
${stopRows || '<tr><td colspan="6" class="muted">No stops.</td></tr>'}
</tbody></table>
<div class="sign"><div>Driver signature</div><div>Received / checked by</div></div>
<p class="foot">Generated ${escapeHtml(formatDateTime(opts.generatedAt))} by Dock Runner V2. Data stored on the driver's device.</p>
</body></html>`
}

export function safeFileName(s: string): string {
  return s.replace(/[^a-z0-9-_]+/gi, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'run-sheet'
}
