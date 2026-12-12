import { afterEach, describe, expect, it, vi } from 'vitest'
import { render } from '@testing-library/react'
import HexPulseBackground from './HexPulseBackground'

function fakeContext(calls) {
  return new Proxy({}, {
    get: (_t, key) => (key === 'fillRect' ? () => { calls.fillRect += 1 } : () => {}),
    set: () => true
  })
}

function mockMatchMedia(matches) {
  const mq = { matches, addEventListener: vi.fn(), removeEventListener: vi.fn() }
  window.matchMedia = vi.fn(() => mq)
  return mq
}

afterEach(() => {
  vi.unstubAllGlobals()
  delete window.matchMedia
})

describe('HexPulseBackground', () => {
  it('renders exactly one aria-hidden canvas and does not throw without a 2D context (jsdom)', () => {
    const { container, unmount } = render(<HexPulseBackground />)
    const canvases = container.querySelectorAll('canvas')
    expect(canvases).toHaveLength(1)
    expect(canvases[0].getAttribute('aria-hidden')).toBe('true')
    unmount()
  })

  it('can omit the scrim', () => {
    const { container } = render(<HexPulseBackground scrim={false} />)
    expect(container.querySelectorAll('div[aria-hidden="true"]')).toHaveLength(0)
  })

  it('reduced motion: draws one calm static frame and never schedules animation frames', () => {
    const calls = { fillRect: 0 }
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(fakeContext(calls))
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ width: 800, height: 600, top: 0, left: 0, right: 800, bottom: 600, x: 0, y: 0, toJSON() {} })
    const raf = vi.fn(() => 1)
    vi.stubGlobal('requestAnimationFrame', raf)
    mockMatchMedia(true)
    render(<HexPulseBackground />)
    expect(calls.fillRect).toBeGreaterThanOrEqual(1)
    expect(raf).not.toHaveBeenCalled()
  })

  it('animated mode schedules frames, and unmount cancels the frame and removes every listener', () => {
    const calls = { fillRect: 0 }
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(fakeContext(calls))
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ width: 800, height: 600, top: 0, left: 0, right: 800, bottom: 600, x: 0, y: 0, toJSON() {} })
    const raf = vi.fn(() => 7)
    const caf = vi.fn()
    vi.stubGlobal('requestAnimationFrame', raf)
    vi.stubGlobal('cancelAnimationFrame', caf)
    const mq = mockMatchMedia(false)
    const addDoc = vi.spyOn(document, 'addEventListener')
    const removeDoc = vi.spyOn(document, 'removeEventListener')
    const { unmount } = render(<HexPulseBackground />)
    expect(raf).toHaveBeenCalled()
    expect(addDoc).toHaveBeenCalledWith('visibilitychange', expect.any(Function))
    unmount()
    expect(caf).toHaveBeenCalledWith(7)
    expect(removeDoc).toHaveBeenCalledWith('visibilitychange', expect.any(Function))
    expect(mq.removeEventListener).toHaveBeenCalledWith('change', expect.any(Function))
  })
})
