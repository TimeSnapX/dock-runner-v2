import { DEFAULT_SERVICE_AREA } from '../domain/serviceArea'
import type { Settings } from '../domain/types'

export function defaultSettings(): Settings {
  return {
    id: 'app',
    driverName: '',
    defaultTruck: '',
    shiftEndTime: '17:30',
    remindersEnabled: true,
    serviceArea: { ...DEFAULT_SERVICE_AREA },
    geocodeEmail: '',
    autoGeocode: true,
    seededMudMaps: false,
  }
}

export function mergeSettings(saved: Partial<Settings> | undefined): Settings {
  const d = defaultSettings()
  if (!saved) return d
  return { ...d, ...saved, id: 'app', serviceArea: { ...d.serviceArea, ...(saved.serviceArea ?? {}) } }
}
