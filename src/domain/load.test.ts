import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { describe, expect, it } from 'vitest'
import { runSheetCsv, runSheetHtml } from './exporters'
import {
  axleGroupsFor,
  DEFAULT_AXLE_GROUPS,
  grossWeight,
  parseLoadNumber,
  runPallets,
  stopPallets,
  validateLoadFields,
  palletCountFields,
} from './load'
import { addRunStop, createRunSheet, createRunStop } from './runSheet'
import type { RunSheet } from './types'
import { updateRun } from '../services/runEdits'
import { Storage } from '../services/storage'

const NOW = '2026-12-30T04:00:00.000Z'

function makeRun(): RunSheet {
  let r = createRunSheet({ runName: 'Run 1', date: '2026-12-30' }, NOW)
  const a = { ...createRunStop({ name: 'A' }, NOW), pallets: { chep_delivered: '10', chep_returned: '4', loscam_delivered: '2', docket: 'D-1' } }
  const b = { ...createRunStop({ name: 'B' }, NOW), pallets: { chep_delivered: '3', chep_returned: '5', plain_returned: '1' } }
  const c = createRunStop({ name: 'C' }, NOW)
  r = addRunStop(addRunStop(addRunStop(r, a, NOW), b, NOW), c, NOW)
  return {
    ...r,
    weighings: [
      {
        stage: 'empty',
        fields: { location: 'Return bridge', ticket: 'T2', time: NOW },
        axles: [{ id: 'steer', label: 'Steer axle', weightKg: '5000' }],
        docketPhotoId: null,
      },
      {
        stage: 'loaded',
        fields: { location: 'Eagle <Farm>', ticket: 'T1', time: NOW },
        axles: [
          { id: 'steer', label: 'Steer axle', weightKg: '6000' },
          { id: 'drive', label: 'Drive axle', weightKg: '15000.5' },
          { id: 'trailer', label: 'Trailer axles', weightKg: '18000' },
        ],
        docketPhotoId: 'docket-1',
      },
    ],
  }
}

describe('weighbridge and pallets', () => {
  it('sums axle weights and validates entries', () => {
    const r = makeRun()
    expect(grossWeight(r.weighings![1]!)).toBe(39000.5)
    expect(grossWeight({ ...r.weighings![0]!, axles: [] })).toBeNull()
    expect(parseLoadNumber('', 'count')).toEqual({ ok: true, value: null })
    expect(parseLoadNumber('-1', 'count').ok).toBe(false)
    expect(parseLoadNumber('1.5', 'count').ok).toBe(false)
    expect(parseLoadNumber('0', 'count')).toEqual({ ok: true, value: 0 })
    expect(validateLoadFields(palletCountFields('chep'), { chep_delivered: 'abc' })).toMatch(/whole number/)
  })

  it('calculates pallet counts and net per stop and for the run', () => {
    const r = makeRun()
    expect(stopPallets(r.stops[0]!, 'chep')).toEqual({ delivered: 10, returned: 4, net: 6 })
    expect(stopPallets(r.stops[2]!, 'chep')).toEqual({ delivered: null, returned: null, net: null })
    expect(runPallets(r, 'chep')).toEqual({ delivered: 13, returned: 9, net: 4 })
    expect(runPallets(r, 'loscam')).toEqual({ delivered: 2, returned: null, net: 2 })
    expect(runPallets(r, 'plain')).toEqual({ delivered: null, returned: 1, net: -1 })
  })

  it('exports weighbridge and pallet data to CSV and printable HTML', () => {
    const r = makeRun()
    const csv = runSheetCsv(r, new Map())
    expect(csv).toContain('CHEP delivered,CHEP returned')
    expect(csv).toContain('10,4,6')
    expect(csv).toContain('D-1')
    expect(csv).toContain('Run total,13,9,4')
    expect(csv).toContain('Before (loaded),Eagle <Farm>,T1,' + NOW + ',Gross total,39000.5')
    const html = runSheetHtml(r, new Map(), { generatedAt: NOW, docketPhotos: new Map([['docket-1', 'data:image/jpeg;base64,AAA']]) })
    expect(html).toContain('Pallet totals')
    expect(html).toContain('D-1')
    expect(html).toContain('Weighbridge')
    expect(html).toContain('Eagle &lt;Farm&gt;')
    expect(html).toContain('39,000.5 kg')
    expect(html).toContain('data:image/jpeg;base64,AAA')
    expect(html.indexOf('Before (loaded)')).toBeLessThan(html.indexOf('After (empty)'))
  })

  it('exports older run sheets that have no load records', () => {
    const r = createRunSheet({ runName: 'Old' }, NOW)
    expect(runSheetCsv(r, new Map())).toContain('Old')
    expect(runSheetHtml(r, new Map(), { generatedAt: NOW })).toContain('No weighbridge record.')
  })

  it('uses configurable axle groups and removes docket photos with the run', async () => {
    expect(axleGroupsFor({})).toEqual(DEFAULT_AXLE_GROUPS)
    const custom = [{ id: 'x', label: 'Tandem' }]
    expect(axleGroupsFor({ axleGroups: custom })).toEqual(custom)
    const db = new Storage(new IDBFactory() as unknown as IDBFactory, 'run-load')
    const r = createRunSheet({ runName: 'R' }, NOW)
    await db.saveRunSheet(r)
    const photo = { id: 'docket-1', blob: new Blob(['x']), mimeType: 'image/jpeg', width: 1, height: 1, createdAt: NOW }
    const w = makeRun().weighings![1]!
    await Promise.all([
      updateRun(db, r.id, (run) => ({ ...run, weighings: [w] }), { add: [photo] }),
      updateRun(db, r.id, (run) => ({ ...run, notes: 'kept' })),
    ])
    expect(await db.getRunSheet(r.id)).toMatchObject({ notes: 'kept', weighings: [w] })
    expect(await db.getPhoto('docket-1')).toBeDefined()
    await db.deleteRunSheet(r.id)
    expect(await db.getPhoto('docket-1')).toBeUndefined()
  })
})
