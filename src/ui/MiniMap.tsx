import { useEffect, useRef } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import type { ServiceArea } from '../domain/types'

export interface MapMarker {
  lat: number
  lng: number
  label?: string
  tone?: 'normal' | 'warn'
}

/** Small Leaflet map (OpenStreetMap tiles). Tiles need a connection; markers still show offline. */
export function MiniMap({ markers, area, height = 220 }: { markers: MapMarker[]; area?: ServiceArea; height?: number }) {
  const el = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const layerRef = useRef<L.LayerGroup | null>(null)

  useEffect(() => {
    if (!el.current || mapRef.current) return
    const map = L.map(el.current, { zoomControl: true, attributionControl: true, zoomAnimation: false, fadeAnimation: false, markerZoomAnimation: false })
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map)
    map.setView([-27.47, 153.02], 9)
    layerRef.current = L.layerGroup().addTo(map)
    mapRef.current = map
    return () => {
      // Stop pending pan/zoom animations first; otherwise Leaflet can throw
      // "Cannot read properties of undefined (reading '_leaflet_pos')" after removal.
      map.stop()
      map.remove()
      mapRef.current = null
      layerRef.current = null
    }
  }, [])

  useEffect(() => {
    const map = mapRef.current
    const layer = layerRef.current
    if (!map || !layer) return
    layer.clearLayers()
    if (area) {
      L.rectangle(
        [
          [area.south, area.west],
          [area.north, area.east],
        ],
        { color: '#4cc38a', weight: 1, fill: false, dashArray: '4 4' },
      ).addTo(layer)
    }
    const pts: L.LatLngExpression[] = []
    for (const m of markers) {
      const color = m.tone === 'warn' ? '#ff6b6b' : '#f2b632'
      L.circleMarker([m.lat, m.lng], { radius: 8, color, fillColor: color, fillOpacity: 0.8 })
        .bindTooltip(m.label ?? '')
        .addTo(layer)
      pts.push([m.lat, m.lng])
    }
    if (pts.length === 1) map.setView(pts[0]!, 15)
    else if (pts.length > 1) map.fitBounds(L.latLngBounds(pts), { padding: [24, 24], maxZoom: 15 })
    else if (area)
      map.fitBounds(
        [
          [area.south, area.west],
          [area.north, area.east],
        ],
        { padding: [12, 12] },
      )
    const t = setTimeout(() => {
      if (mapRef.current === map) map.invalidateSize()
    }, 50)
    return () => clearTimeout(t)
  }, [markers, area])

  return <div ref={el} className="minimap" style={{ height }} aria-label="Map" />
}
