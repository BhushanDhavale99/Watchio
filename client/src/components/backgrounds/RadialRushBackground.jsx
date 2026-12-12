import { useEffect, useRef } from 'react'

const BG = '#080912'
const VIOLET = '139,92,246'
const RED = '239,68,68'
const GOLD = '251,191,36'
const LINE_BLUE = '#38BDF8'
const LINE_VIOLET = '#8B5CF6'
const LINE_GOLD = '#FDE68A'
const LINE_RED = '#EF4444'

function makeSprite(rgb) {
  const canvas = document.createElement('canvas')
  canvas.width = 96
  canvas.height = 96
  const ctx = canvas.getContext('2d')
  if (!ctx) return null

  const gradient = ctx.createRadialGradient(48, 48, 0, 48, 48, 48)
  gradient.addColorStop(0, `rgba(${rgb},1)`)
  gradient.addColorStop(0.4, `rgba(${rgb},0.35)`)
  gradient.addColorStop(1, `rgba(${rgb},0)`)
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, 96, 96)
  return canvas
}

export default function RadialRushBackground({
  battle = false,
  stormVignette = true,
  scrim = true,
  className = ''
}) {
  const canvasRef = useRef(null)
  const battleRef = useRef(battle)
  const stormRef = useRef(stormVignette)
  const scrimRef = useRef(scrim)
  const refreshRef = useRef(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return undefined

    const ctx = canvas.getContext('2d', { alpha: false })
    if (!ctx) return undefined

    const motionQuery =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : { matches: false }
    const sprites = {
      violet: makeSprite(VIOLET),
      red: makeSprite(RED),
      gold: makeSprite(GOLD)
    }

    let width = 0
    let height = 0
    let lines = []
    let elapsed = 0
    let intensity = 0
    let frameId = 0
    let lastFrame = 0
    let resizeTimer = 0
    let disposed = false

    const isLowPower = () =>
      window.innerWidth < 700 || (navigator.hardwareConcurrency || 8) <= 4

    function setupCanvas() {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5)
      width = Math.max(1, window.innerWidth)
      height = Math.max(1, window.innerHeight)
      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(height * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

      const count = isLowPower() ? 40 : 80
      lines = Array.from({ length: count }, () => ({
        angle: Math.random() * Math.PI * 2,
        offset: Math.random(),
        speed: 0.12 + Math.random() * 0.25,
        battleColor: Math.random(),
        calmColor: Math.random()
      }))
    }

    function drawBlob(x, y, radius, sprite, alpha) {
      if (!sprite) return
      ctx.globalAlpha = Math.max(0, Math.min(1, alpha))
      ctx.drawImage(sprite, x - radius, y - radius, radius * 2, radius * 2)
    }

    function draw() {
      ctx.globalCompositeOperation = 'source-over'
      ctx.globalAlpha = 1
      ctx.fillStyle = BG
      ctx.fillRect(0, 0, width, height)

      const cx = width / 2
      const cy = height / 2
      const maxRadius = Math.hypot(width, height) / 2

      ctx.globalCompositeOperation = 'lighter'
      drawBlob(
        cx,
        cy,
        maxRadius * 0.5,
        intensity > 0.3 ? sprites.red : sprites.violet,
        0.12 + 0.12 * intensity
      )

      // A restrained gold impact pulse, enabled only during an active battle.
      if (intensity > 0.01) {
        const pulse = Math.max(0, 1 - ((elapsed * 1.2) % 1) * 4) * intensity
        if (pulse > 0) drawBlob(cx, cy, maxRadius * 0.5, sprites.gold, pulse * 0.45)
      }

      ctx.lineWidth = 1 + intensity
      for (const line of lines) {
        const progress = (elapsed * line.speed * (0.4 + 2.8 * intensity) + line.offset) % 1
        const radius = progress * progress * maxRadius
        const length = 10 + radius * 0.3
        const dx = Math.cos(line.angle)
        const dy = Math.sin(line.angle)

        ctx.globalAlpha = Math.min(1, progress * 1.6) * (0.3 + 0.4 * intensity)
        ctx.strokeStyle = line.battleColor < intensity
          ? (line.battleColor < intensity * 0.4 ? LINE_GOLD : LINE_RED)
          : (line.calmColor < 0.5 ? LINE_BLUE : LINE_VIOLET)

        ctx.beginPath()
        ctx.moveTo(cx + dx * radius, cy + dy * radius)
        ctx.lineTo(cx + dx * (radius + length), cy + dy * (radius + length))
        ctx.stroke()
      }

      if (stormRef.current && intensity > 0.02) {
        const innerRadius = maxRadius * (1 - 0.55 * intensity)
        const vignette = ctx.createRadialGradient(
          cx, cy, innerRadius, cx, cy, innerRadius + maxRadius * 0.5
        )
        vignette.addColorStop(0, `rgba(${RED},0)`)
        vignette.addColorStop(
          1,
          `rgba(${RED},${0.55 * intensity * (0.88 + 0.12 * Math.sin(elapsed * 6))})`
        )
        ctx.globalCompositeOperation = 'source-over'
        ctx.globalAlpha = 1
        ctx.fillStyle = vignette
        ctx.fillRect(0, 0, width, height)
      }

      ctx.globalCompositeOperation = 'source-over'
      ctx.globalAlpha = 1
    }

    function stopLoop() {
      if (frameId) cancelAnimationFrame(frameId)
      frameId = 0
    }

    function renderStaticFrame() {
      stopLoop()
      // Reduced motion: one still frame, with no pulse or time-based flashing.
      intensity = battleRef.current ? 1 : 0
      elapsed = 0
      draw()
    }

    function loop(timestamp) {
      if (disposed || document.hidden || motionQuery.matches) {
        stopLoop()
        return
      }

      const delta = lastFrame ? Math.min((timestamp - lastFrame) / 1000, 0.05) : 0
      lastFrame = timestamp
      elapsed += delta
      const target = battleRef.current ? 1 : 0
      // Exponential easing approaches the target smoothly in roughly two seconds.
      intensity += (target - intensity) * Math.min(1, delta * 1.6)
      draw()
      frameId = requestAnimationFrame(loop)
    }

    function startOrRefresh() {
      stopLoop()
      if (motionQuery.matches) {
        renderStaticFrame()
        return
      }
      if (document.hidden) return
      lastFrame = 0
      frameId = requestAnimationFrame(loop)
    }

    function handleResize() {
      window.clearTimeout(resizeTimer)
      resizeTimer = window.setTimeout(() => {
        setupCanvas()
        startOrRefresh()
      }, 120)
    }

    refreshRef.current = startOrRefresh
    setupCanvas()
    startOrRefresh()

    window.addEventListener('resize', handleResize, { passive: true })
    document.addEventListener('visibilitychange', startOrRefresh)
    if (motionQuery.addEventListener) {
      motionQuery.addEventListener('change', startOrRefresh)
    } else if (motionQuery.addListener) {
      motionQuery.addListener(startOrRefresh)
    }

    return () => {
      disposed = true
      refreshRef.current = null
      stopLoop()
      window.clearTimeout(resizeTimer)
      window.removeEventListener('resize', handleResize)
      document.removeEventListener('visibilitychange', startOrRefresh)
      if (motionQuery.removeEventListener) {
        motionQuery.removeEventListener('change', startOrRefresh)
      } else if (motionQuery.removeListener) {
        motionQuery.removeListener(startOrRefresh)
      }
    }
  }, [])

  useEffect(() => {
    battleRef.current = battle
    stormRef.current = stormVignette
    scrimRef.current = scrim
    refreshRef.current?.()
  }, [battle, stormVignette, scrim])

  return (
    <>
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className={`pointer-events-none fixed inset-0 h-full w-full ${className}`}
        style={{ zIndex: 0 }}
      />
      {scrim && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0"
          style={{
            zIndex: 1,
            background: 'radial-gradient(ellipse at 50% 38%, rgba(8,9,18,0.08), rgba(8,9,18,0.28) 100%)'
          }}
        />
      )}
    </>
  )
}
