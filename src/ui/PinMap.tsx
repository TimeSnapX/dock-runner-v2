import { useEffect, useRef } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { round6 } from '../domain/geo'
import type { LatLng } from '../domain/types'

export interface PinMapProps {
  value: LatLng | null
  fallback?: LatLng | null
  others?: { point: LatLng; label: string }[]
  onChange?: (p: LatLng) => void
  height?: number
}

function icon(label: string, color: string): L.DivIcon {
  return L.divIcon({
    className: 'pin-icon',
    html: '<span style="display:flex;align-items:center;justify-content:center;width:44px;height:44px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:' + color + ';border:3px solid #111;box-sizing:border-box"><b style="transform:rotate(45deg);color:#111;font-size:14px">' + label + '</b></span>',
    iconSize: [44, 44],
    iconAnchor: [22, 40],
  })
}

/** Pin map. When onChange is given, the pin can be dragged or moved by tapping the map. */
export function PinMap({ value, fallback, others, onChange, height = 240 }: PinMapProps) {
  const el = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const layerRef = useRef<L.LayerGroup | null>(null)
  const changeRef = useRef(onChange)
  const lastCenter = useRef<string>('')

  useEffect(() => {
    changeRef.current = onChange
  })

  useEffect(() => {
    if (!el.current || mapRef.current) return
    const map = L.map(el.current, { zoomControl: true, zoomAnimation: false, fadeAnimation: false, markerZoomAnimation: false })
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map)
    map.setView([-27.47, 153.02], 10, { animate: false })
    map.on('click', (e: L.LeafletMouseEvent) => {
      changeRef.current?.({ lat: round6(e.latlng.lat), lng: round6(e.latlng.lng) })
    })
    layerRef.current = L.layerGroup().addTo(map)
    mapRef.current = map
    lastCenter.current = ''
    const t = setTimeout(() => {
      if (mapRef.current === map) map.invalidateSize()
    }, 100)
    return () => {
      clearTimeout(t)
      map.stop()
      map.remove()
      mapRef.current = null
      layerRef.current = null
    }
  }, [])

  const vLat = value?.lat
  const vLng = value?.lng
  const fLat = fallback?.lat
  const fLng = fallback?.lng
  const editable = !!onChange
  const othersKey = JSON.stringify(others ?? [])

  useEffect(() => {
    const map = mapRef.current
    const layer = layerRef.current
    if (!map || !layer) return
    layer.clearLayers()
    const extra = JSON.parse(othersKey) as { point: LatLng; label: string }[]
    const pts: L.LatLngExpression[] = []
    for (const o of extra) {
      const marker = L.marker([o.point.lat, o.point.lng], { icon: icon(o.label, '#6cb6ff'), title: o.label, interactive: true })
      marker.bindTooltip(o.label === 'D' ? 'Dock' : o.label === 'P' ? 'Parking' : 'Place')
      marker.addTo(layer)
      pts.push([o.point.lat, o.point.lng])
    }
    if (vLat !== undefined && vLng !== undefined) {
      const marker = L.marker([vLat, vLng], { icon: icon('★', '#f2b632'), draggable: editable, title: editable ? 'Drag to move pin' : 'Place pin', autoPan: editable, zIndexOffset: 1000 })
      marker.on('dragend', () => {
        const p = marker.getLatLng()
        changeRef.current?.({ lat: round6(p.lat), lng: round6(p.lng) })
      })
      marker.addTo(layer)
      pts.unshift([vLat, vLng])
    }
    const key = JSON.stringify([vLat, vLng, othersKey])
    if (lastCenter.current !== key) {
      const first = lastCenter.current === ''
      lastCenter.current = key
      if (editable && vLat !== undefined && vLng !== undefined && !first) {
        if (!map.getBounds().contains([vLat, vLng])) map.setView([vLat, vLng], Math.max(map.getZoom(), 16), { animate: false })
      } else if (pts.length === 1) {
        map.setView(pts[0]!, 17, { animate: false })
      } else if (pts.length > 1) {
        map.fitBounds(L.latLngBounds(pts), { padding: [40, 40], maxZoom: 17, animate: false })
      } else if (fLat !== undefined && fLng !== undefined) {
        map.setView([fLat, fLng], 17, { animate: false })
      }
    }
  }, [vLat, vLng, fLat, fLng, editable, othersKey])

  return <div ref={el} className="minimap" style={{ height }} aria-label={editable ? 'Edit pin map' : 'Place map'} data-testid={editable ? 'edit-pin-map' : 'place-map'} />
}
