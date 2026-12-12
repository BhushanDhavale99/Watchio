import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { BattleArena } from '@/components/comparison/BattleArena'
import { BATTLE_TIMING } from '@/lib/battleTimeline'

const FIGHTER_A = {
  title: 'The Matrix',
  subtitle: 'Movie · 1999',
  posterUrl: 'https://example.test/matrix.jpg'
}

const FIGHTER_B = {
  title: 'Inception',
  subtitle: 'Movie · 2010',
  posterUrl: 'https://example.test/inception.jpg'
}

describe('BattleArena', () => {
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  it('renders VICTORY banner, crown only on winner, and exact scores for a_wins and b_wins', () => {
    const { container, rerender } = render(
      <BattleArena
        fighterA={FIGHTER_A}
        fighterB={FIGHTER_B}
        phase="done"
        verdict={{ kind: 'a_wins', scoreA: 86.4, scoreB: 78.2, reason: '' }}
        reducedMotion={false}
        onSkip={vi.fn()}
        onReplay={vi.fn()}
      />
    )

    expect(screen.getByText('VICTORY')).toBeTruthy()
    expect(screen.getByText('86.4')).toBeTruthy()
    expect(screen.getByText('78.2')).toBeTruthy()
    expect(container.querySelectorAll('[data-role="winner"]')).toHaveLength(1)
    expect(container.querySelectorAll('[data-role="loser"]')).toHaveLength(1)
    expect(container.querySelectorAll('.battle-crown')).toHaveLength(1)

    rerender(
      <BattleArena
        fighterA={FIGHTER_A}
        fighterB={FIGHTER_B}
        phase="done"
        verdict={{ kind: 'b_wins', scoreA: 72.1, scoreB: 89.5, reason: '' }}
        reducedMotion={true}
        onSkip={vi.fn()}
        onReplay={vi.fn()}
      />
    )
    expect(container.firstChild.getAttribute('data-reduced')).toBe('true')
    const winnerCards = container.querySelectorAll('[data-role="winner"]')
    expect(winnerCards).toHaveLength(1)
    expect(winnerCards[0].textContent).toContain('Inception')
  })

  it('renders STALEMATE with draw roles on tie and NO CONTEST with void roles on insufficient_data (no crowns)', () => {
    const { container, rerender } = render(
      <BattleArena
        fighterA={FIGHTER_A}
        fighterB={FIGHTER_B}
        phase="done"
        verdict={{ kind: 'tie', scoreA: 81.2, scoreB: 80.7, reason: '' }}
        reducedMotion={false}
        onSkip={vi.fn()}
        onReplay={vi.fn()}
      />
    )
    expect(screen.getByText('STALEMATE')).toBeTruthy()
    expect(container.querySelectorAll('[data-role="draw"]')).toHaveLength(2)
    expect(container.querySelectorAll('.battle-crown')).toHaveLength(0)

    rerender(
      <BattleArena
        fighterA={FIGHTER_A}
        fighterB={FIGHTER_B}
        phase="done"
        verdict={{
          kind: 'insufficient_data',
          scoreA: null,
          scoreB: null,
          reason: 'Coverage below 40% minimum threshold.'
        }}
        reducedMotion={false}
        onSkip={vi.fn()}
        onReplay={vi.fn()}
      />
    )
    expect(screen.getByText('NO CONTEST')).toBeTruthy()
    expect(container.querySelectorAll('[data-role="void"]')).toHaveLength(2)
    expect(container.querySelectorAll('.battle-crown')).toHaveLength(0)
  })

  it('announces clash Calculation state with aria-live and triggers Skip/Replay controls', async () => {
    const user = userEvent.setup()
    const onSkip = vi.fn()
    const onReplay = vi.fn()

    const { rerender } = render(
      <BattleArena
        fighterA={FIGHTER_A}
        fighterB={FIGHTER_B}
        phase="clash"
        verdict={null}
        reducedMotion={false}
        onSkip={onSkip}
        onReplay={onReplay}
      />
    )

    expect(screen.getByRole('status').getAttribute('aria-live')).toBe('polite')
    expect(screen.getByText(/Calculating/i)).toBeTruthy()

    await user.click(screen.getByRole('button', { name: /skip/i }))
    expect(onSkip).toHaveBeenCalledTimes(1)

    rerender(
      <BattleArena
        fighterA={FIGHTER_A}
        fighterB={FIGHTER_B}
        phase="done"
        verdict={{ kind: 'a_wins', scoreA: 85, scoreB: 75, reason: '' }}
        reducedMotion={false}
        onSkip={onSkip}
        onReplay={onReplay}
      />
    )
    await user.click(screen.getByRole('button', { name: /replay/i }))
    expect(onReplay).toHaveBeenCalledTimes(1)
  })

  it('animates score count-up during verdict reveal without interrupting on verdict visibility and reaches exact backend scores', async () => {
    vi.useFakeTimers()
    const verdict = { kind: 'a_wins', scoreA: 86.4, scoreB: 78.2, reason: '' }
    const { rerender } = render(
      <BattleArena
        fighterA={FIGHTER_A}
        fighterB={FIGHTER_B}
        phase="clash"
        verdict={verdict}
        reducedMotion={false}
        onSkip={vi.fn()}
        onReplay={vi.fn()}
      />
    )

    // Scores remain hidden during clash
    expect(screen.getByTestId('score-a').textContent).toBe('')
    expect(screen.getByTestId('score-b').textContent).toBe('')

    // Becoming visible in verdict starts from 0.0 instead of snapping to final score
    rerender(
      <BattleArena
        fighterA={FIGHTER_A}
        fighterB={FIGHTER_B}
        phase="verdict"
        verdict={verdict}
        reducedMotion={false}
        onSkip={vi.fn()}
        onReplay={vi.fn()}
      />
    )
    expect(screen.getByTestId('score-a').textContent).toBe('0.0')
    expect(screen.getByTestId('score-b').textContent).toBe('0.0')

    // Mid-animation progress (~400ms into 1000ms count-up) is strictly between 0 and target
    await act(async () => {
      vi.advanceTimersByTime(400)
    })
    const midA = Number(screen.getByTestId('score-a').textContent)
    const midB = Number(screen.getByTestId('score-b').textContent)
    expect(midA).toBeGreaterThan(0)
    expect(midA).toBeLessThan(86.4)
    expect(midB).toBeGreaterThan(0)
    expect(midB).toBeLessThan(78.2)

    // Finishes cleanly before verdictMs ends at exact backend values
    await act(async () => {
      vi.advanceTimersByTime(800)
    })
    expect(screen.getByTestId('score-a').textContent).toBe('86.4')
    expect(screen.getByTestId('score-b').textContent).toBe('78.2')
  })

  it('displays exact scores immediately under reducedMotion and jumps to exact values when skipped to done', () => {
    vi.useFakeTimers()
    const verdict = { kind: 'b_wins', scoreA: 72.1, scoreB: 89.5, reason: '' }
    const { rerender } = render(
      <BattleArena
        fighterA={FIGHTER_A}
        fighterB={FIGHTER_B}
        phase="verdict"
        verdict={verdict}
        reducedMotion={true}
        onSkip={vi.fn()}
        onReplay={vi.fn()}
      />
    )
    expect(screen.getByTestId('score-a').textContent).toBe('72.1')
    expect(screen.getByTestId('score-b').textContent).toBe('89.5')

    // Skip mid-verdict (non-reduced-motion) lands cleanly on done with exact scores
    rerender(
      <BattleArena
        fighterA={FIGHTER_A}
        fighterB={FIGHTER_B}
        phase="verdict"
        verdict={verdict}
        reducedMotion={false}
        onSkip={vi.fn()}
        onReplay={vi.fn()}
      />
    )
    expect(screen.getByTestId('score-a').textContent).toBe('0.0')
    rerender(
      <BattleArena
        fighterA={FIGHTER_A}
        fighterB={FIGHTER_B}
        phase="done"
        verdict={verdict}
        reducedMotion={false}
        onSkip={vi.fn()}
        onReplay={vi.fn()}
      />
    )
    expect(screen.getByTestId('score-a').textContent).toBe('72.1')
    expect(screen.getByTestId('score-b').textContent).toBe('89.5')
  })

  it('never animates or fabricates scores for insufficient_data verdicts', async () => {
    vi.useFakeTimers()
    render(
      <BattleArena
        fighterA={FIGHTER_A}
        fighterB={FIGHTER_B}
        phase="verdict"
        verdict={{ kind: 'insufficient_data', scoreA: null, scoreB: null, reason: 'Coverage below 40%.' }}
        reducedMotion={false}
        onSkip={vi.fn()}
        onReplay={vi.fn()}
      />
    )

    expect(screen.getByTestId('score-a').textContent).toBe('')
    expect(screen.getByTestId('score-b').textContent).toBe('')
    await act(async () => {
      vi.advanceTimersByTime(1500)
    })
    expect(screen.getByTestId('score-a').textContent).toBe('')
    expect(screen.getByTestId('score-b').textContent).toBe('')
    expect(screen.getByText('NO CONTEST')).toBeTruthy()
  })

  it('keeps winner rays finite/stationary on done and finishes all confetti before verdictMs', () => {
    const cssPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../styles/battle.css')
    const css = fs.readFileSync(cssPath, 'utf8')
    const raysLines = css.split('\n').filter((line) => line.includes('.fx-rays'))
    expect(raysLines.length).toBeGreaterThanOrEqual(2)
    for (const line of raysLines) {
      expect(line).not.toContain('infinite')
    }
    expect(css).toMatch(/\[data-phase="done"\] \.fighter\[data-role="winner"\] \.fx-rays\{[^}]*animation:none/)

    const { container } = render(
      <BattleArena
        fighterA={FIGHTER_A}
        fighterB={FIGHTER_B}
        phase="verdict"
        verdict={{ kind: 'a_wins', scoreA: 88.0, scoreB: 75.0, reason: '' }}
        reducedMotion={false}
        onSkip={vi.fn()}
        onReplay={vi.fn()}
      />
    )

    const confettiPieces = [...container.querySelectorAll('.fx-confetti')]
    expect(confettiPieces.length).toBeGreaterThan(0)
    const maxFinishMs = Math.max(
      ...confettiPieces.map((el) => {
        const delayS = parseFloat(el.style.animationDelay || '0')
        const durS = parseFloat(el.style.animationDuration || '1.45')
        return Math.round((delayS + durS) * 1000)
      })
    )
    expect(maxFinishMs).toBeLessThan(BATTLE_TIMING.verdictMs)
  })
})
