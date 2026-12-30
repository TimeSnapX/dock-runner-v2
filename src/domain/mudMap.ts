import { newId } from './photoStop'
import type { MudMap } from './types'

export type MudMapDraft = Omit<MudMap, 'id' | 'createdAt' | 'updatedAt' | 'sample'>

export function emptyMudMapDraft(): MudMapDraft {
  return {
    name: '',
    suburb: '',
    address: '',
    lat: null,
    lng: null,
    access: '',
    entry: '',
    dock: '',
    limits: '',
    parking: '',
    hazards: '',
    notes: '',
    photoIds: [],
    tags: [],
  }
}

export function createMudMap(draft: MudMapDraft, now: string): MudMap {
  return { ...draft, name: draft.name.trim(), id: newId('mud'), sample: false, createdAt: now, updatedAt: now }
}

export function validateMudMap(draft: Pick<MudMapDraft, 'name'>): string | null {
  if (!draft.name.trim()) return 'Give the mud map a name, such as the store or venue.'
  return null
}

function haystack(m: MudMap): string {
  return [m.name, m.suburb, m.address, m.region ?? '', m.brand ?? '', m.isDepot ? 'depot' : '', m.deliveryWindow ?? '', m.constraints ?? '', m.access, m.entry, m.dock, m.limits, m.parking, m.hazards, m.notes, ...m.tags]
    .join(' ')
    .toLowerCase()
}

/** Every search word must appear somewhere in the mud map. */
export function searchMudMaps(maps: MudMap[], query: string): MudMap[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const filtered = words.length === 0 ? maps : maps.filter((m) => {
    const h = haystack(m)
    return words.every((w) => h.includes(w))
  })
  return [...filtered].sort((a, b) => a.name.localeCompare(b.name, 'en-AU'))
}

/**
 * Small starter set so the Mud Maps screen is not empty. These are placeholders for the driver
 * to edit; they contain no site-specific delivery instructions.
 */
export function seedMudMaps(now: string): MudMap[] {
  const base = (m: Partial<MudMapDraft> & { name: string }): MudMap => ({
    ...emptyMudMapDraft(),
    ...m,
    id: newId('mud'),
    sample: true,
    createdAt: now,
    updatedAt: now,
  })
  return [
    base({
      name: 'Depot - Eagle Farm (sample)',
      suburb: 'Eagle Farm',
      address: '51 Clyde Gessel Pl, Eagle Farm QLD 4009',
      lat: -27.422364,
      lng: 153.091497,
      notes: 'Home depot. Add your own notes about parking up, charging pallet jacks and end-of-shift spots.',
      tags: ['depot'],
    }),
    base({
      name: 'Sample venue - Sunshine Coast',
      suburb: 'Sunshine Coast',
      access: 'Example: which street or laneway to approach from.',
      dock: 'Example: dock or roller door location.',
      tags: ['sample'],
    }),
    base({
      name: 'Sample venue - Toowoomba',
      suburb: 'Toowoomba',
      limits: 'Example: height or weight limits.',
      hazards: 'Example: tight turns, pedestrians, slope.',
      tags: ['sample'],
    }),
  ]
}
