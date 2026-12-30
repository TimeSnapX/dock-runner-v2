/** Domain types. Pure data shapes shared by services and UI. */

export interface LatLng {
  lat: number
  lng: number
}

/** Axis-aligned service area. Configurable in Settings. */
export interface ServiceArea {
  name: string
  north: number
  south: number
  west: number
  east: number
}

/** Where a stop's coordinates came from. */
export type LocationSource = 'exif' | 'device' | 'manual'

/** Where a stop's timestamp came from. */
export type TimeSource = 'exif' | 'device'

export type AddressSource = 'nominatim' | 'cache' | 'manual' | 'none'

export interface AddressInfo {
  text: string
  source: AddressSource
  /** ISO time the address was resolved or typed. */
  resolvedAt: string | null
}

export interface PhotoStop {
  id: string
  createdAt: string
  /** When the photo was taken (EXIF) or when the stop was captured (device). ISO. */
  capturedAt: string
  timeSource: TimeSource
  lat: number
  lng: number
  /** Metres, when the device GPS reported it. */
  accuracy: number | null
  locationSource: LocationSource
  /** Why the device GPS was used instead of the photo, if it was. */
  fallbackReason: string | null
  outsideServiceArea: boolean
  address: AddressInfo
  label: string
  notes: string
  photoId: string | null
  runSheetId: string | null
  runStopId: string | null
  /** Linked Mud Map place. Optional for records saved before places were added. */
  mudMapId?: string | null
  placeMatch?: 'auto' | 'manual' | null
}

export interface StoredPhoto {
  id: string
  blob: Blob
  mimeType: string
  width: number | null
  height: number | null
  createdAt: string
}

export const REGIONS = ['Brisbane metro', 'Gold Coast', 'Sunshine Coast', 'Other SEQ'] as const
export type Region = (typeof REGIONS)[number]

export interface MudMap {
  id: string
  name: string
  suburb: string
  address: string
  lat: number | null
  lng: number | null
  access: string
  entry: string
  dock: string
  limits: string
  parking: string
  hazards: string
  notes: string
  /** The first photo is the cover. */
  photoIds: string[]
  tags: string[]
  sample: boolean
  createdAt: string
  updatedAt: string
  region?: string
  brand?: string
  isDepot?: boolean
  dockLat?: number | null
  dockLng?: number | null
  parkLat?: number | null
  parkLng?: number | null
  deliveryWindow?: string
  constraints?: string
  /** Stable id of the bundled place this record was imported from. */
  sourceId?: string
}

export type StopStatus = 'pending' | 'delivered' | 'partial' | 'failed'

export interface StatusChange {
  status: StopStatus
  at: string
}

export type FieldValues = Record<string, string>

export interface Weighing {
  stage: 'single' | 'loaded' | 'empty'
  /** Values for WEIGHBRIDGE_FIELDS. */
  fields: FieldValues
  /** Snapshot of the axle groups used for this weighing, so later configuration changes don't alter it. */
  axles: { id: string; label: string; weightKg: string }[]
  docketPhotoId: string | null
}

export interface RunStop {
  /** Values for pallet count fields and PALLET_EXTRA_FIELDS. */
  pallets?: FieldValues
  id: string
  name: string
  address: string
  lat: number | null
  lng: number | null
  status: StopStatus
  notes: string
  photoStopIds: string[]
  mudMapId: string | null
  /** ISO time the status last changed away from pending, or null while pending. */
  statusAt: string | null
  history: StatusChange[]
  createdAt: string
}

export interface RunSheet {
  weighings?: Weighing[]
  id: string
  runName: string
  /** Local date, YYYY-MM-DD. */
  date: string
  truck: string
  driver: string
  notes: string
  stops: RunStop[]
  createdAt: string
  updatedAt: string
  closedAt: string | null
}

export type ChecklistItemId = 'charge-jacks' | 'remove-pallets' | 'park-depot'

export interface ChecklistItem {
  id: ChecklistItemId
  label: string
  hint: string
}

export interface ShiftDay {
  /** Local date, YYYY-MM-DD. Primary key. */
  date: string
  checks: Partial<Record<ChecklistItemId, string>>
  completedAt: string | null
  updatedAt: string
}

export interface ShiftLogEntry {
  id: string
  date: string
  completedAt: string
  items: { id: ChecklistItemId; label: string; checkedAt: string }[]
}

export interface Settings {
  id: 'app'
  driverName: string
  defaultTruck: string
  /** HH:MM, 24 h, local time. */
  shiftEndTime: string
  remindersEnabled: boolean
  serviceArea: ServiceArea
  /** Identify the app to Nominatim (optional contact email, sent as the `email` parameter). */
  geocodeEmail: string
  autoGeocode: boolean
  seededMudMaps: boolean
  /** Configurable axle groups for weighbridge records. */
  axleGroups?: { id: string; label: string }[]
  /** Version of the bundled places migration already applied on this device. */
  placesVersion?: number
}

export interface GeocodeCacheEntry {
  /** Rounded "lat,lng" key. */
  key: string
  lat: number
  lng: number
  address: string
  fetchedAt: string
}
