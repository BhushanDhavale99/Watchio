import { useEffect, useRef } from 'react'

const COLORS = ['#8B5CF6', '#38BDF8', '#F472B6']
const SPEED = 260 // ripple travel speed, px per second
const SPAWN_EVERY = 2.4 // seconds between new ripples
const BG = '#080912'
const BAND = 70 // px: only hexagons this close to a ripple edge are drawn
const SQRT3 = Math.sqrt(3)
// 100lvh keeps the canvas the same size when a phone keyboard / URL bar shows (no flicker); fall back to 100vh.
const FULL_HEIGHT =
  typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('height', '100lvh') ? '100lvh' : '100vh'

function hexPath(ctx, x, y, s) {
  for (let i = 0; i < 6; i++) {
    const a = ((60 * i - 30) * Math.PI) / 180
    const px = x + s * Math.cos(a)
    const py = y + s * Math.sin(a)
    if (i) ctx.lineTo(px, py)
    else ctx.moveTo(px, py)
  }
  ctx.closePath()
}

function buildGrid(w, h, s) {
  const pts = []
  const cw = s * SQRT3
  const rh = s * 1.5
  for (let r = -1; r * rh < h + s; r++)
    for (let q = -1; q * cw < w + cw; q++) pts.push([q * cw + (r & 1 ? cw / 2 : 0), r * rh])
  return pts
}

/**
 * Hex Pulse: faint honeycomb with slow coloured ripples on a canvas.
 * Mount ONCE in the auth layout. Never throws (no canvas / no matchMedia => renders nothing animated).
 */
export default function HexPulseBackground({ hexSize, scrim = true, className = '' }) {
  const ref = useRef(null)

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return undefined
    const ctx = canvas.getContext('2d', { alpha: false })
    if (!ctx) return undefined // jsdom / unsupported browsers: never crash the page

    const mq = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null
    const isReduced = () => Boolean(mq && mq.matches)
    const isLowPower = () => window.innerWidth < 700 || (navigator.hardwareConcurrency || 8) <= 4
    const frameMs = isLowPower() ? 1000 / 30 : 0 // 30 fps cap on phones / weak devices

    let W = 0
    let H = 0
    let size = 36
    let grid = []
    let pulses = []
    let t = 0
    let lastSpawn = 0
    let raf = 0
    let last = 0
    let lastDraw = 0
    let resizeTimer = 0
    let disposed = false

    /** Sizes the bitmap from the canvas' own CSS box. Returns true only if something changed. */
    function measure() {
      const rect = canvas.getBoundingClientRect()
      const nw = Math.round(rect.width)
      const nh = Math.round(rect.height)
      if (nw < 1 || nh < 1) return false
      if (nw === W && nh === H && grid.length) return false
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5)
      W = nw
      H = nh
      canvas.width = Math.round(W * dpr)
      canvas.height = Math.round(H * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      size = hexSize ?? (isLowPower() ? 52 : 36)
      grid = buildGrid(W, H, size)
      if (pulses.length === 0) pulses = [{ x: W * 0.3, y: H * 0.4, t0: t, color: COLORS[0] }]
      return true
    }

    function draw() {
      if (!W || !H) return
      ctx.globalCompositeOperation = 'source-over'
      ctx.globalAlpha = 1
      ctx.fillStyle = BG
      ctx.fillRect(0, 0, W, H)

      if (t - lastSpawn > SPAWN_EVERY) {
        pulses.push({ x: Math.random() * W, y: Math.random() * H, t0: t, color: COLORS[(Math.random() * COLORS.length) | 0] })
        lastSpawn = t
      }
      const maxR = Math.max(W, H) * 1.3
      pulses = pulses.filter((p) => (t - p.t0) * SPEED < maxR)

      // faint base honeycomb (single batched path)
      ctx.strokeStyle = COLORS[1]
      ctx.globalAlpha = 0.07
      ctx.lineWidth = 1
      ctx.beginPath()
      for (const h of grid) hexPath(ctx, h[0], h[1], size - 1)
      ctx.stroke()

      // ripples: only hexagons near each ripple's edge
      ctx.globalCompositeOperation = 'lighter'
      for (const p of pulses) {
        const rad = (t - p.t0) * SPEED
        const fade = Math.max(0, 1 - rad / (Math.max(W, H) * 1.2))
        ctx.fillStyle = p.color
        ctx.strokeStyle = p.color
        for (const h of grid) {
          const e = Math.abs(Math.hypot(h[0] - p.x, h[1] - p.y) - rad)
          if (e < BAND) {
            const a = (1 - e / BAND) * fade
            ctx.globalAlpha = a * 0.2
            ctx.beginPath()
            hexPath(ctx, h[0], h[1], size - 1)
            ctx.fill()
            ctx.globalAlpha = a * 0.7
            ctx.stroke()
          }
        }
      }
      ctx.globalCompositeOperation = 'source-over'
      ctx.globalAlpha = 1
    }

    function renderStatic() {
      // calm single frame for prefers-reduced-motion
      t = 1.5
      pulses = [{ x: W * 0.3, y: H * 0.4, t0: 0, color: COLORS[0] }]
      lastSpawn = 0
      draw()
    }

    function loop(ts) {
      raf = requestAnimationFrame(loop)
      if (frameMs && ts - lastDraw < frameMs - 1) return
      const dt = Math.min((ts - last) / 1000, 0.05)
      last = ts
      lastDraw = ts
      t += dt
      draw()
    }

    function run() {
      cancelAnimationFrame(raf)
      raf = 0
      if (disposed) return
      if (isReduced()) {
        renderStatic()
        return
      }
      if (document.hidden) return // pause while the tab is hidden
      last = performance.now()
      lastDraw = 0
      raf = requestAnimationFrame(loop)
    }

    function onResize() {
      clearTimeout(resizeTimer)
      resizeTimer = setTimeout(() => {
        if (disposed) return
        if (measure() && isReduced()) renderStatic() // animated mode redraws on its own next frame
      }, 150)
    }

    measure()
    run()

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onResize) : null
    if (ro) ro.observe(canvas)
    else window.addEventListener('resize', onResize)
    document.addEventListener('visibilitychange', run)
    if (mq) {
      if (mq.addEventListener) mq.addEventListener('change', run)
      else if (mq.addListener) mq.addListener(run)
    }

    return () => {
      disposed = true
      cancelAnimationFrame(raf)
      clearTimeout(resizeTimer)
      if (ro) ro.disconnect()
      else window.removeEventListener('resize', onResize)
      document.removeEventListener('visibilitychange', run)
      if (mq) {
        if (mq.removeEventListener) mq.removeEventListener('change', run)
        else if (mq.removeListener) mq.removeListener(run)
      }
    }
  }, [hexSize])

  return (
    <>
      <canvas
        ref={ref}
        aria-hidden="true"
        className={className}
        style={{
          position: 'fixed',
          top: 0,
          left: 0,
          display: 'block',
          width: '100%',
          height: FULL_HEIGHT,
          zIndex: 0,
          pointerEvents: 'none'
        }}
      />
      {scrim && (
        <div
          aria-hidden="true"
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            width: '100%',
            height: FULL_HEIGHT,
            zIndex: 1,
            pointerEvents: 'none',
            background: 'radial-gradient(ellipse at 50% 38%, rgba(8,9,18,0.08), rgba(8,9,18,0.28) 100%)'
          }}
        />
      )}
    </>
  )
}
