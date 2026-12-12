import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react'
import {
  BATTLE_TIMING,
  BATTLE_TIMING_REDUCED,
  battleReducer,
  initialBattleState,
  toVerdict
} from '@/lib/battleTimeline'

/**
 * Runs the battle presentation around ONE comparison request.
 * `run()` must return a promise resolving to the server response; it is called exactly once per start().
 * Replay re-plays the stored verdict and never calls run() again.
 */
export function useBattleSequence({ reducedMotion = false } = {}) {
  const [state, dispatch] = useReducer(battleReducer, initialBattleState)
  const busyRef = useRef(false)
  const mountedRef = useRef(true)
  const generationRef = useRef(0)
  const timing = reducedMotion ? BATTLE_TIMING_REDUCED : BATTLE_TIMING

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  useEffect(() => {
    let id
    if (state.phase === 'charging') id = setTimeout(() => dispatch({ type: 'CHARGE_DONE' }), timing.chargeMs)
    else if (state.phase === 'clash') id = setTimeout(() => dispatch({ type: 'CLASH_TIMER' }), timing.clashMs)
    else if (state.phase === 'verdict') id = setTimeout(() => dispatch({ type: 'VERDICT_DONE' }), timing.verdictMs)
    return () => clearTimeout(id)
  }, [state.phase, timing.chargeMs, timing.clashMs, timing.verdictMs])

  const start = useCallback(
    (run) => {
      if (busyRef.current) return false
      if (state.phase !== 'idle' && state.phase !== 'done') return false
      busyRef.current = true
      const generation = (generationRef.current += 1)
      dispatch({ type: 'START' })
      Promise.resolve()
        .then(run)
        .then(
          (response) => {
            if (!mountedRef.current || generation !== generationRef.current) return
            const verdict = toVerdict(response)
            if (verdict) dispatch({ type: 'RESULT', verdict })
            else dispatch({ type: 'ERROR', error: new Error('The comparison result was malformed.') })
          },
          (error) => {
            if (!mountedRef.current || generation !== generationRef.current) return
            dispatch({ type: 'ERROR', error })
          }
        )
        .finally(() => {
          if (generation === generationRef.current) busyRef.current = false
        })
      return true
    },
    [state.phase]
  )

  const skip = useCallback(() => dispatch({ type: 'SKIP' }), [])
  const replay = useCallback(() => dispatch({ type: 'REPLAY' }), [])
  const reset = useCallback(() => {
    generationRef.current += 1
    busyRef.current = false
    dispatch({ type: 'RESET' })
  }, [])

  const isBusy = state.phase === 'charging' || state.phase === 'clash' || state.phase === 'verdict'
  return useMemo(
    () => ({ ...state, isBusy, start, skip, replay, reset }),
    [state, isBusy, start, skip, replay, reset]
  )
}
