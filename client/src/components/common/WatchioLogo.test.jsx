import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { WatchioLogo } from './WatchioLogo'

afterEach(() => {
  cleanup()
})

describe('WatchioLogo', () => {
  it('renders transparent PNG mark at exact aspect ratio across sm, md, lg without SVG or background tile', () => {
    const view = render(<WatchioLogo variant="icon" size="sm" />)
    let img = screen.getByRole('img', { name: 'Watchio' })
    expect(img.getAttribute('src')).toBe('/brand/watchio-w.png')
    expect(img.getAttribute('width')).toBe('39')
    expect(img.getAttribute('height')).toBe('24')
    expect(img.className).toContain('bg-transparent')
    expect(img.className).toContain('object-contain')
    expect(view.container.querySelector('svg')).toBeNull()

    view.rerender(<WatchioLogo variant="icon" size="md" />)
    img = screen.getByRole('img', { name: 'Watchio' })
    expect(img.getAttribute('width')).toBe('52')
    expect(img.getAttribute('height')).toBe('32')

    view.rerender(<WatchioLogo variant="icon" size="lg" />)
    img = screen.getByRole('img', { name: 'Watchio' })
    expect(img.getAttribute('width')).toBe('71')
    expect(img.getAttribute('height')).toBe('44')
  })

  it('hides mark from assistive tech when full wordmark is shown and renders optional tagline', () => {
    const { container } = render(<WatchioLogo variant="full" size="md" showTagline />)
    const img = container.querySelector('img')
    expect(img.getAttribute('alt')).toBe('')
    expect(img.getAttribute('aria-hidden')).toBe('true')
    expect(container.textContent).toContain('Watchio')
    expect(container.textContent).toContain('Discover · Compare · Watch')
  })
})
