/** Download or share exported files (CSV, printable HTML). */

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
}

export type ShareOutcome = 'shared' | 'downloaded' | 'cancelled' | 'failed'

/** Share via the Web Share API when files can be shared, otherwise download. */
export async function shareOrDownload(blob: Blob, filename: string, title: string): Promise<ShareOutcome> {
  const file = new File([blob], filename, { type: blob.type })
  const nav = navigator as Navigator & { canShare?: (data: ShareData) => boolean }
  if (typeof nav.share === 'function' && nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file], title })
      return 'shared'
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return 'cancelled'
      // fall through to download
    }
  }
  try {
    downloadBlob(blob, filename)
    return 'downloaded'
  } catch {
    return 'failed'
  }
}

/** Open printable HTML in a new tab and trigger the print dialog (Save as PDF on Android). */
export function openPrintable(html: string): boolean {
  const blob = new Blob([html], { type: 'text/html' })
  const url = URL.createObjectURL(blob)
  const w = window.open(url, '_blank')
  if (!w) {
    URL.revokeObjectURL(url)
    return false
  }
  const tryPrint = () => {
    try {
      w.focus()
      w.print()
    } catch {
      /* the user can print from the browser menu */
    }
  }
  w.addEventListener('load', () => setTimeout(tryPrint, 300))
  setTimeout(() => URL.revokeObjectURL(url), 60000)
  return true
}
