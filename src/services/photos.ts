/** Prepare photos for on-device storage: shrink large images to keep IndexedDB small. */
import { newId } from '../domain/photoStop'
import type { StoredPhoto } from '../domain/types'

export const MAX_PHOTO_EDGE = 1600

async function loadBitmap(file: Blob): Promise<ImageBitmap | HTMLImageElement> {
  if (typeof createImageBitmap === 'function') {
    return createImageBitmap(file, { imageOrientation: 'from-image' })
  }
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    return img
  } finally {
    URL.revokeObjectURL(url)
  }
}

/**
 * Downscale to MAX_PHOTO_EDGE and re-encode as JPEG. EXIF must be read from the original
 * file before calling this, because re-encoding drops metadata.
 */
export async function preparePhoto(file: Blob, now: string): Promise<StoredPhoto> {
  const fallback = (): StoredPhoto => ({ id: newId('photo'), blob: file, mimeType: file.type || 'image/jpeg', width: null, height: null, createdAt: now })
  try {
    const bmp = await loadBitmap(file)
    const w = 'width' in bmp ? bmp.width : 0
    const h = 'height' in bmp ? bmp.height : 0
    if (!w || !h) return fallback()
    const scale = Math.min(1, MAX_PHOTO_EDGE / Math.max(w, h))
    const tw = Math.round(w * scale)
    const th = Math.round(h * scale)
    const canvas = document.createElement('canvas')
    canvas.width = tw
    canvas.height = th
    const ctx = canvas.getContext('2d')
    if (!ctx) return fallback()
    ctx.drawImage(bmp, 0, 0, tw, th)
    if ('close' in bmp && typeof bmp.close === 'function') bmp.close()
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.82))
    if (!blob) return fallback()
    return { id: newId('photo'), blob, mimeType: 'image/jpeg', width: tw, height: th, createdAt: now }
  } catch {
    return fallback()
  }
}

export async function blobToDataUrl(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return `data:${blob.type || 'application/octet-stream'};base64,${btoa(binary)}`
}
