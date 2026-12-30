/** Date/time formatting in Australian English, using the device's local time zone. */

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString('en-AU', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

export function formatTime(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' })
}

/** YYYY-MM-DD -> e.g. "Wed 30 Dec 2026". */
export function formatDateKey(key: string): string {
  const m = key.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!m) return key
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  return d.toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
}

/** HH:MM 24h -> e.g. "5:30 pm". */
export function formatHhmm(hhmm: string): string {
  const m = hhmm.match(/^(\d{2}):(\d{2})$/)
  if (!m) return hhmm
  const d = new Date(2000, 0, 1, Number(m[1]), Number(m[2]))
  return d.toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' })
}
