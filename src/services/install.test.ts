import { describe, expect, it, vi } from 'vitest'
import { createInstallController, detectInstallPlatform, type EarlyInstall } from './install'

function fakeWindow(opts: { standalone?: boolean; iosStandalone?: boolean; early?: EarlyInstall } = {}) {
  const events = new EventTarget()
  const mediaEvents = new EventTarget()
  const media = {
    matches: !!opts.standalone,
    addEventListener: mediaEvents.addEventListener.bind(mediaEvents),
  }
  const win = Object.assign(events, {
    matchMedia: () => media,
    navigator: { standalone: opts.iosStandalone },
    __drv2EarlyInstall: opts.early,
  })
  return { win: win as unknown as Window }
}

function promptEvent(outcome: 'accepted' | 'dismissed' = 'accepted', fail = false) {
  return Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
    prompt: vi.fn(() => (fail ? Promise.reject(new Error('unavailable')) : Promise.resolve())),
    userChoice: Promise.resolve({ outcome }),
  })
}

describe('install button', () => {
  it('captures the prompt and installs once', async () => {
    const { win } = fakeWindow()
    const c = createInstallController(win)
    const event = promptEvent('accepted')
    win.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)
    expect(c.getSnapshot()).toEqual({ hidden: false, canPrompt: true, prompting: false })
    const result = c.install()
    await expect(c.install()).resolves.toBe('busy')
    await expect(result).resolves.toBe('accepted')
    expect(c.getSnapshot().hidden).toBe(true)
    expect(event.prompt).toHaveBeenCalledTimes(1)
  })

  it('falls back to manual steps when dismissed or unavailable', async () => {
    const { win } = fakeWindow()
    const c = createInstallController(win)
    win.dispatchEvent(promptEvent('dismissed'))
    await expect(c.install()).resolves.toBe('dismissed')
    await expect(c.install()).resolves.toBe('manual')
    const { win: w2 } = fakeWindow()
    const c2 = createInstallController(w2)
    w2.dispatchEvent(promptEvent('accepted', true))
    await expect(c2.install()).resolves.toBe('manual')
  })

  it('hides when already installed or running standalone, and takes an early prompt', async () => {
    const { win } = fakeWindow({ standalone: true })
    expect(createInstallController(win).getSnapshot().hidden).toBe(true)
    const { win: w2 } = fakeWindow({ iosStandalone: true })
    expect(createInstallController(w2).getSnapshot().hidden).toBe(true)
    const event = promptEvent('accepted')
    const stop = vi.fn()
    const { win: w3 } = fakeWindow({ early: { prompt: event, installed: false, stop } })
    const c3 = createInstallController(w3)
    expect(stop).toHaveBeenCalledOnce()
    await expect(c3.install()).resolves.toBe('accepted')
    const { win: w4 } = fakeWindow()
    const c4 = createInstallController(w4)
    w4.dispatchEvent(new Event('appinstalled'))
    expect(c4.getSnapshot().hidden).toBe(true)
  })

  it('detects the platform', () => {
    expect(detectInstallPlatform('Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/120')).toBe('android')
    expect(detectInstallPlatform('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)')).toBe('ios')
    expect(detectInstallPlatform('Mozilla/5.0 (Windows NT 10.0)')).toBe('other')
  })
})
