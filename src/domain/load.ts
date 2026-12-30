/**
 * Load documentation on e-run sheets.
 * Add or reorder entries in the field-definition lists below to extend the on-screen forms
 * and both exports (CSV and printable HTML / PDF) together.
 */
import { formatDateTime } from './format'
import type { FieldValues, RunSheet, RunStop, Settings, Weighing } from './types'

export interface LoadFieldDef {
  key: string
  label: string
  kind: 'text' | 'number' | 'count' | 'datetime'
  optional?: boolean
}

export interface AxleGroupDef {
  id: string
  label: string
}

export const DEFAULT_AXLE_GROUPS: AxleGroupDef[] = [
  { id: 'steer', label: 'Steer axle' },
  { id: 'drive', label: 'Drive axle' },
  { id: 'trailer', label: 'Trailer axles' },
]

export type WeighingStage = 'single' | 'loaded' | 'empty'

export const WEIGHING_STAGES: { id: WeighingStage; label: string }[] = [
  { id: 'single', label: 'Single weighing' },
  { id: 'loaded', label: 'Before (loaded)' },
  { id: 'empty', label: 'After (empty)' },
]

export const WEIGHBRIDGE_FIELDS: LoadFieldDef[] = [
  { key: 'location', label: 'Weighbridge name or location', kind: 'text' },
  { key: 'ticket', label: 'Ticket number', kind: 'text' },
  { key: 'time', label: 'Weighbridge time', kind: 'datetime' },
]

/** Pallet types. CHEP is always shown; the others are optional at each stop. */
export const PALLET_TYPES: { id: string; label: string; optional: boolean }[] = [
  { id: 'chep', label: 'CHEP', optional: false },
  { id: 'loscam', label: 'Loscam', optional: true },
  { id: 'plain', label: 'Plain', optional: true },
]

export function palletCountFields(typeId: string): LoadFieldDef[] {
  const t = PALLET_TYPES.find((p) => p.id === typeId)
  if (!t) throw new Error('Unknown pallet type ' + typeId)
  return [
    { key: t.id + '_delivered', label: t.label + ' delivered', kind: 'count', optional: t.optional },
    { key: t.id + '_returned', label: t.label + ' returned', kind: 'count', optional: t.optional },
  ]
}

export const PALLET_EXTRA_FIELDS: LoadFieldDef[] = [
  { key: 'docket', label: 'Pallet docket number', kind: 'text', optional: true },
]

export const PALLET_NET_LABEL = 'Net (delivered − returned)'

export function axleGroupsFor(settings: Pick<Settings, 'axleGroups'>): AxleGroupDef[] {
  return settings.axleGroups && settings.axleGroups.length > 0 ? settings.axleGroups : DEFAULT_AXLE_GROUPS
}

/** Parse a non-negative number. Empty input is allowed and means "not recorded". */
export function parseLoadNumber(text: string, kind: 'number' | 'count'): { ok: true; value: number | null } | { ok: false } {
  const t = text.trim()
  if (t === '') return { ok: true, value: null }
  if (kind === 'count') return /^\d+$/.test(t) ? { ok: true, value: Number(t) } : { ok: false }
  return /^\d+(\.\d+)?$/.test(t) || /^\.\d+$/.test(t) ? { ok: true, value: Number(t) } : { ok: false }
}

export function validateLoadFields(fields: LoadFieldDef[], values: FieldValues): string | null {
  for (const f of fields) {
    if ((f.kind === 'number' || f.kind === 'count') && !parseLoadNumber(values[f.key] ?? '', f.kind).ok) {
      return f.label + (f.kind === 'count' ? ' must be a whole number, 0 or more.' : ' must be a number, 0 or more.')
    }
    if (f.kind === 'datetime' && values[f.key] && Number.isNaN(new Date(values[f.key]!).getTime())) {
      return f.label + ' is not a valid time.'
    }
  }
  return null
}

export function grossWeight(w: Weighing): number | null {
  let total = 0
  let any = false
  for (const a of w.axles) {
    const p = parseLoadNumber(a.weightKg, 'number')
    if (p.ok && p.value !== null) {
      total += p.value
      any = true
    }
  }
  return any ? Math.round(total * 1000) / 1000 : null
}

export function formatKg(kg: number | null): string {
  return kg === null ? '—' : kg.toLocaleString('en-AU', { maximumFractionDigits: 3 }) + ' kg'
}

export function stageLabel(stage: WeighingStage): string {
  return WEIGHING_STAGES.find((s) => s.id === stage)?.label ?? stage
}

export function orderedWeighings(sheet: RunSheet): Weighing[] {
  const order = (s: WeighingStage) => WEIGHING_STAGES.findIndex((x) => x.id === s)
  return [...(sheet.weighings ?? [])].sort((a, b) => order(a.stage) - order(b.stage))
}

function num(values: FieldValues | undefined, key: string): number | null {
  const v = values?.[key]
  if (v === undefined || v.trim() === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

export interface PalletCount {
  delivered: number | null
  returned: number | null
  net: number | null
}

function withNet(delivered: number | null, returned: number | null): PalletCount {
  return {
    delivered,
    returned,
    net: delivered === null && returned === null ? null : (delivered ?? 0) - (returned ?? 0),
  }
}

export function stopPallets(stop: RunStop, typeId: string): PalletCount {
  return withNet(num(stop.pallets, typeId + '_delivered'), num(stop.pallets, typeId + '_returned'))
}

export function runPallets(sheet: RunSheet, typeId: string): PalletCount {
  let delivered: number | null = null
  let returned: number | null = null
  for (const s of sheet.stops) {
    const p = stopPallets(s, typeId)
    if (p.delivered !== null) delivered = (delivered ?? 0) + p.delivered
    if (p.returned !== null) returned = (returned ?? 0) + p.returned
  }
  return withNet(delivered, returned)
}

export function hasPalletRecord(stop: RunStop): boolean {
  return Object.values(stop.pallets ?? {}).some((v) => v.trim() !== '')
}

export function formatNet(n: number | null): string {
  if (n === null) return '—'
  return n > 0 ? '+' + n : String(n)
}

export function formatLoadValue(f: LoadFieldDef, value: string | undefined): string {
  if (!value) return ''
  if (f.kind === 'datetime') return formatDateTime(value)
  return value
}

/** ISO -> value for a datetime-local input, in the device's time zone. */
export function toLocalInput(iso: string | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const p = (n: number) => String(n).padStart(2, '0')
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes())
}

export function fromLocalInput(v: string): string {
  if (!v) return ''
  const d = new Date(v)
  return Number.isNaN(d.getTime()) ? '' : d.toISOString()
}
