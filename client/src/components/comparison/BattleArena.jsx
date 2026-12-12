import { useEffect, useRef, useState } from 'react'
import { Crown, RotateCcw, SkipForward, Swords } from 'lucide-react'
import { MediaImage } from '@/components/common/MediaImage'
import { describeVerdict, roleFor } from '@/lib/battleTimeline'
import '@/styles/battle.css'

// Deterministic effect layouts (no Math.random in render: stable between renders and tests).
const SPARKS = Array.from({ length: 18 }, (_, i) => ({ a: `${i * 20 + (i % 3) * 4}deg`, d: `${110 + ((i * 37) % 90)}px`, delay: `${(i % 4) * 0.02}s` }))
const EMBERS = Array.from({ length: 14 }, (_, i) => ({ x: `${(i * 53) % 260 - 130}px`, left: `${(i * 29) % 100}%`, delay: `${(i % 7) * 0.12}s` }))
const CONFETTI_COLORS = ['#fbbf24', '#38BDF8', '#F472B6', '#8B5CF6', '#fde68a', '#fff']
// Staggered confetti finishes completely before verdictMs (1900ms): max delay (0.30s) + max dur (1.47s) = 1.77s.
const CONFETTI = Array.from({ length: 28 }, (_, i) => ({
  left: `${-40 + ((i * 41) % 180)}%`,
  delay: `${(i % 6) * 0.06}s`,
  color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
  r: `${(i % 2 ? 1 : -1) * (240 + i * 13)}deg`,
  dur: `${1.15 + (i % 5) * 0.08}s`
}))

/** Eased count-up from 0 to `target`. Reduced motion / settled phase displays the exact target immediately. */
function useCountUp(target, { active, durationMs, instant }) {
  const [value, setValue] = useState(() => (active && instant && target !== null && target !== undefined ? target : 0))
  const rafRef = useRef(0)

  useEffect(() => {
    cancelAnimationFrame(rafRef.current)
    if (target === null || target === undefined || !active) {
      setValue(0)
      return undefined
    }
    if (instant || durationMs <= 0) {
      setValue(target)
      return undefined
    }
    setValue(0)
    let startTs = null
    const tick = (now) => {
      if (startTs === null) startTs = now
      const elapsed = Math.max(0, now - startTs)
      const p = Math.min(1, elapsed / durationMs)
      if (p >= 1) {
        setValue(target)
        return
      }
      setValue(target * (1 - Math.pow(1 - p, 3)))
      rafRef.current = requestAnimationFrame(tick)
    }
    rafRef.current = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(rafRef.current)
  }, [target, active, durationMs, instant])

  return value
}

function Fighter({ side, item, role, score, countedScore, showMeter }) {
  const isWinner = role === 'winner'
  const fill = score === null || score === undefined ? 0 : Math.max(0, Math.min(1, score / 100))
  return (
    <div className="fighter" data-side={side} data-role={role || undefined} style={{ '--fill': fill }}>
      {isWinner && (
        <>
          <span className="fx fx-rays" aria-hidden="true" />
          <Crown className="battle-crown" aria-hidden="true" />
          {CONFETTI.map((c, i) => (
            <span key={i} className="fx fx-confetti" aria-hidden="true" style={{ left: c.left, background: c.color, animationDelay: c.delay, animationDuration: c.dur, '--r': c.r }} />
          ))}
        </>
      )}
      <div className="fighter-tag">{side === 'a' ? 'Challenger A' : 'Challenger B'}</div>
      <div className="fighter-poster">
        <MediaImage src={item.posterUrl} alt={`${item.title} poster`} kind="poster" size="md" loading="eager" />
      </div>
      <div className="fighter-title">{item.title}</div>
      <div className="fighter-sub">{item.subtitle}</div>
      <div className="meter-row">
        <span>{showMeter ? 'Watchio score' : '\u00A0'}</span>
        <span className="meter-num" data-testid={`score-${side}`}>{showMeter ? countedScore.toFixed(1) : ''}</span>
      </div>
      <div className="meter" aria-hidden="true"><div className="meter-fill" /></div>
    </div>
  )
}

/**
 * Presentation-only battle stage. The server already decided the outcome; this component only plays it.
 * Props: fighterA/fighterB {title, subtitle, posterUrl}, phase, verdict, reducedMotion, onSkip, onReplay.
 */
export function BattleArena({ fighterA, fighterB, phase = 'idle', verdict = null, reducedMotion = false, onSkip, onReplay }) {
  const shown = phase === 'verdict' || phase === 'done'
  const outcome = verdict?.kind ?? ''
  const info = describeVerdict(verdict, { a: fighterA.title, b: fighterB.title })
  const hasScores = Boolean(verdict && verdict.kind !== 'insufficient_data')
  const showMeter = hasScores && shown
  const countInstant = Boolean(reducedMotion || phase === 'done')
  const countA = useCountUp(verdict?.scoreA, { active: showMeter, durationMs: 1000, instant: countInstant })
  const countB = useCountUp(verdict?.scoreB, { active: showMeter, durationMs: 1000, instant: countInstant })
  const roleA = shown ? roleFor('a', verdict) : null
  const roleB = shown ? roleFor('b', verdict) : null
  const busy = phase === 'charging' || phase === 'clash' || phase === 'verdict'

  return (
    <section className="battle-stage" data-phase={phase} data-outcome={outcome} data-reduced={reducedMotion || undefined} aria-label="Comparison arena" aria-busy={busy || undefined}>
      <div className="battle-bg" aria-hidden="true" />
      <div className="battle-ring" aria-hidden="true" />
      <div className="battle-speed" aria-hidden="true" />

      <div className="battle-fighters">
        <Fighter side="a" item={fighterA} role={roleA} score={verdict?.scoreA} countedScore={countA} showMeter={showMeter} />
        <div className="battle-center">
          <div className="battle-emblem" aria-hidden="true"><Swords /></div>
        </div>
        <Fighter side="b" item={fighterB} role={roleB} score={verdict?.scoreB} countedScore={countB} showMeter={showMeter} />
      </div>

      <div className="battle-banner" data-kind={outcome}>
        <div className="battle-banner-title">{info.banner}</div>
        {shown && (
          <div className="battle-banner-sub">
            {info.side ? `${info.side === 'a' ? fighterA.title : fighterB.title} takes the win.` : verdict?.kind === 'tie' ? 'Too close to call.' : verdict?.reason || 'Not enough reliable data to declare a winner.'}
          </div>
        )}
      </div>

      {busy && onSkip && (
        <div className="battle-controls">
          <button type="button" className="battle-btn" onClick={onSkip}>
            <SkipForward aria-hidden="true" /> Skip
          </button>
        </div>
      )}
      {phase === 'done' && onReplay && (
        <div className="battle-controls">
          <button type="button" className="battle-btn" onClick={onReplay}>
            <RotateCcw aria-hidden="true" /> Replay battle
          </button>
        </div>
      )}

      <div className="battle-callout" data-k="ready" aria-hidden="true">Ready</div>
      <div className="battle-callout" data-k="fight" aria-hidden="true">Fight!</div>
      <div className="battle-callout small" data-k="wait" aria-hidden="true">{phase === 'clash' && !verdict ? 'Calculating…' : ''}</div>

      <span className="fx fx-flash" aria-hidden="true" />
      <span className="fx fx-shock" data-n="1" aria-hidden="true" />
      <span className="fx fx-shock" data-n="2" aria-hidden="true" />
      {SPARKS.map((s, i) => (
        <span key={i} className="fx fx-spark" aria-hidden="true" style={{ '--a': s.a, '--d': s.d, animationDelay: s.delay }} />
      ))}
      {EMBERS.map((e, i) => (
        <span key={i} className="fx fx-ember" aria-hidden="true" style={{ '--x': e.x, left: e.left, top: '70%', animationDelay: e.delay }} />
      ))}
      <span className="fx fx-smoke" aria-hidden="true" />

      <p className="sr-only-battle" role="status" aria-live="polite">{shown ? info.announcement : ''}</p>
    </section>
  )
}
