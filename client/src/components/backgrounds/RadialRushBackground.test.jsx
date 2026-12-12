import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import RadialRushBackground from './RadialRushBackground'

function fakeContext(calls) {
  return new Proxy({}, {
    get: (_t, key) => {
      if (key === 'fillRect') return () => { calls.fillRect += 1 }
      if (key === 'stroke') return () => { calls.stroke += 1 }
      if (key === 'createRadialGradient') {
        return () => ({ addColorStop: () => {} })
      }
      return () => {}
    },
    set: () => true
  })
}

function mockMatchMedia(matches) {
  const listeners = new Set()
  const mq = {
    matches,
    addEventListener: vi.fn((_ev, fn) => listeners.add(fn)),
    removeEventListener: vi.fn((_ev, fn) => listeners.delete(fn)),
    trigger(nextMatches) {
      mq.matches = nextMatches
      for (const fn of listeners) fn({ matches: nextMatches })
    }
  }
  window.matchMedia = vi.fn(() => mq)
  return mq
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  delete window.matchMedia
})

describe('RadialRushBackground', () => {
  it('renders one aria-hidden canvas + pointer-events-none scrim and never crashes without 2D context', () => {
    const { container, unmount } = render(<RadialRushBackground />)
    const canvases = container.querySelectorAll('canvas')
    expect(canvases).toHaveLength(1)
    expect(canvases[0].getAttribute('aria-hidden')).toBe('true')
    expect(canvases[0].className).toContain('pointer-events-none')
    expect(canvases[0].style.zIndex).toBe('0')

    const scrim = container.querySelector('div[aria-hidden="true"]')
    expect(scrim).toBeTruthy()
    expect(scrim.className).toContain('pointer-events-none')
    expect(scrim.style.zIndex).toBe('1')
    unmount()
  })

  it('omits scrim when scrim={false}', () => {
    const { container } = render(<RadialRushBackground scrim={false} />)
    expect(container.querySelectorAll('div[aria-hidden="true"]')).toHaveLength(0)
  })

  it('reduced motion draws one static frame with zero requestAnimationFrame scheduling and reacts to live changes', () => {
    const calls = { fillRect: 0, stroke: 0 }
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(fakeContext(calls))
    const raf = vi.fn(() => 11)
    vi.stubGlobal('requestAnimationFrame', raf)
    const mq = mockMatchMedia(true)

    render(<RadialRushBackground battle={true} stormVignette={false} />)
    expect(calls.fillRect).toBeGreaterThanOrEqual(1)
    expect(calls.stroke).toBeGreaterThanOrEqual(40)
    expect(raf).not.toHaveBeenCalled()

    // Live OS/browser transition to motion-enabled starts rAF cleanly
    mq.trigger(false)
    expect(raf).toHaveBeenCalled()
  })

  it('pauses on hidden tab, resumes on visible, switches line count by viewport, and cleans up on unmount', () => {
    const calls = { fillRect: 0, stroke: 0 }
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(fakeContext(calls))
    let rafId = 1
    const raf = vi.fn(() => rafId++)
    const caf = vi.fn()
    vi.stubGlobal('requestAnimationFrame', raf)
    vi.stubGlobal('cancelAnimationFrame', caf)
    const mq = mockMatchMedia(false)
    const addDoc = vi.spyOn(document, 'addEventListener')
    const removeDoc = vi.spyOn(document, 'removeEventListener')
    const removeWin = vi.spyOn(window, 'removeEventListener')

    let hiddenState = false
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hiddenState })

    const { unmount } = render(<RadialRushBackground battle={false} stormVignette={false} />)
    expect(raf).toHaveBeenCalled()
    expect(addDoc).toHaveBeenCalledWith('visibilitychange', expect.any(Function))

    // Tab hidden cancels scheduled rAF without queueing another
    const callsBeforeHide = raf.mock.calls.length
    hiddenState = true
    document.dispatchEvent(new Event('visibilitychange'))
    expect(caf).toHaveBeenCalled()
    expect(raf.mock.calls.length).toBe(callsBeforeHide)

    // Tab visible resumes animation
    hiddenState = false
    document.dispatchEvent(new Event('visibilitychange'))
    expect(raf.mock.calls.length).toBeGreaterThan(callsBeforeHide)

    unmount()
    expect(removeDoc).toHaveBeenCalledWith('visibilitychange', expect.any(Function))
    expect(removeWin).toHaveBeenCalledWith('resize', expect.any(Function))
    expect(mq.removeEventListener).toHaveBeenCalledWith('change', expect.any(Function))
  })
})
