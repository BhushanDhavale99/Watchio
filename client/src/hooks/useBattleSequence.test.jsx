import { StrictMode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { useBattleSequence } from '@/hooks/useBattleSequence'
import { BATTLE_TIMING, BATTLE_TIMING_REDUCED } from '@/lib/battleTimeline'

function makeOkResponse(kind = 'a_wins', scoreA = 84.5, scoreB = 71.2) {
  return {
    comparison: {
      id: 'cmp-1',
      calculated_result: kind,
      first_score: scoreA,
      second_score: scoreB,
      factor_breakdown: { reason: '' }
    }
  }
}

describe('useBattleSequence', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('progresses cleanly through idle -> charging -> clash -> verdict -> done when run resolves early', async () => {
    vi.useFakeTimers()
    const { result } = renderHook(() => useBattleSequence({ reducedMotion: false }))

    expect(result.current.phase).toBe('idle')
    expect(result.current.isBusy).toBe(false)

    const run = vi.fn().mockResolvedValue(makeOkResponse('a_wins', 88.2, 74.1))

    await act(async () => {
      expect(result.current.start(run)).toBe(true)
      await Promise.resolve()
    })
    expect(run).toHaveBeenCalledTimes(1)
    expect(result.current.phase).toBe('charging')
    expect(result.current.isBusy).toBe(true)

    await act(async () => {
      vi.advanceTimersByTime(BATTLE_TIMING.chargeMs)
    })
    expect(result.current.phase).toBe('clash')
    // Must still wait for clashMs timer even though run() already resolved
    expect(result.current.verdict?.kind).toBe('a_wins')

    await act(async () => {
      vi.advanceTimersByTime(BATTLE_TIMING.clashMs)
    })
    expect(result.current.phase).toBe('verdict')

    await act(async () => {
      vi.advanceTimersByTime(BATTLE_TIMING.verdictMs)
    })
    expect(result.current.phase).toBe('done')
    expect(result.current.isBusy).toBe(false)
  })

  it('waits in clash when backend response arrives after clash timer completes', async () => {
    vi.useFakeTimers()
    const { result } = renderHook(() => useBattleSequence({ reducedMotion: false }))

    let resolveRun
    const run = vi.fn(
      () =>
        new Promise((r) => {
          resolveRun = r
        })
    )

    await act(async () => {
      result.current.start(run)
      await Promise.resolve()
    })
    act(() => {
      vi.advanceTimersByTime(BATTLE_TIMING.chargeMs)
    })
    act(() => {
      vi.advanceTimersByTime(BATTLE_TIMING.clashMs)
    })
    expect(result.current.phase).toBe('clash')
    expect(result.current.isBusy).toBe(true)

    await act(async () => {
      resolveRun(makeOkResponse('b_wins', 70, 86))
      for (let i = 0; i < 6; i += 1) await Promise.resolve()
    })
    expect(result.current.phase).toBe('verdict')

    act(() => {
      vi.advanceTimersByTime(BATTLE_TIMING.verdictMs)
    })
    expect(result.current.phase).toBe('done')
  })

  it('guards rapid triple click to a single request even under StrictMode', async () => {
    vi.useFakeTimers()
    const wrapper = ({ children }) => <StrictMode>{children}</StrictMode>
    const { result } = renderHook(() => useBattleSequence(), { wrapper })

    const run = vi.fn(() => new Promise(() => {}))

    act(() => {
      expect(result.current.start(run)).toBe(true)
      expect(result.current.start(run)).toBe(false)
      expect(result.current.start(run)).toBe(false)
    })
    await act(async () => {
      await Promise.resolve()
    })
    expect(run).toHaveBeenCalledTimes(1)
  })

  it('supports skip (before & after result), error recovery to idle, replay without refetch, and reducedMotion', async () => {
    vi.useFakeTimers()
    const { result } = renderHook(() => useBattleSequence({ reducedMotion: true }))

    // Error returns to idle with error recorded
    const failRun = vi.fn().mockRejectedValue(new Error('Network offline'))
    await act(async () => {
      result.current.start(failRun)
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(result.current.phase).toBe('idle')
    expect(result.current.error?.message).toBe('Network offline')
    expect(result.current.isBusy).toBe(false)

    // Skip requested before response settles straight to done when response lands
    let resolveSlow
    const slowRun = vi.fn(
      () =>
        new Promise((r) => {
          resolveSlow = r
        })
    )
    await act(async () => {
      result.current.start(slowRun)
      result.current.skip()
      await Promise.resolve()
    })
    await act(async () => {
      resolveSlow(makeOkResponse('tie', 79.4, 79.1))
      for (let i = 0; i < 6; i += 1) await Promise.resolve()
    })
    expect(result.current.phase).toBe('done')

    // Replay re-runs animation without invoking slowRun a second time
    act(() => {
      result.current.replay()
    })
    expect(result.current.phase).toBe('charging')
    expect(slowRun).toHaveBeenCalledTimes(1)

    act(() => {
      vi.advanceTimersByTime(BATTLE_TIMING_REDUCED.chargeMs)
    })
    act(() => {
      vi.advanceTimersByTime(BATTLE_TIMING_REDUCED.clashMs)
    })
    act(() => {
      vi.advanceTimersByTime(BATTLE_TIMING_REDUCED.verdictMs)
    })
    expect(result.current.phase).toBe('done')
  })

  it('preserves exact verdict when skipping mid-animation and replays full sequence without another backend request', async () => {
    vi.useFakeTimers()
    const { result } = renderHook(() => useBattleSequence({ reducedMotion: false }))
    const run = vi.fn().mockResolvedValue(makeOkResponse('b_wins', 68.4, 91.7))

    await act(async () => {
      result.current.start(run)
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(result.current.phase).toBe('charging')

    // Skip immediately preserves the backend result & scores on done
    act(() => {
      result.current.skip()
    })
    expect(result.current.phase).toBe('done')
    expect(result.current.verdict).toEqual({
      kind: 'b_wins',
      scoreA: 68.4,
      scoreB: 91.7,
      reason: ''
    })

    // Replay re-runs full non-reduced timeline without re-invoking run()
    act(() => {
      result.current.replay()
    })
    expect(result.current.phase).toBe('charging')
    expect(run).toHaveBeenCalledTimes(1)

    act(() => { vi.advanceTimersByTime(BATTLE_TIMING.chargeMs) })
    expect(result.current.phase).toBe('clash')
    act(() => { vi.advanceTimersByTime(BATTLE_TIMING.clashMs) })
    expect(result.current.phase).toBe('verdict')
    act(() => { vi.advanceTimersByTime(BATTLE_TIMING.verdictMs) })
    expect(result.current.phase).toBe('done')
    expect(result.current.verdict).toEqual({
      kind: 'b_wins',
      scoreA: 68.4,
      scoreB: 91.7,
      reason: ''
    })
    expect(run).toHaveBeenCalledTimes(1)
  })
})
