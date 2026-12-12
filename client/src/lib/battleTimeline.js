/**
 * Pure state machine for the comparison "battle" presentation.
 * It only SHOWS a result that the server already calculated; it never calculates or changes scores.
 *
 * idle -> charging -> clash -> verdict -> done      (replay: done -> charging, no new request)
 *   - clash waits until the server result exists AND the minimum clash time elapsed
 *   - skip jumps straight to done (immediately if the result is here, otherwise as soon as it arrives)
 *   - an error returns to idle (nothing to celebrate)
 */
export const BATTLE_TIMING = Object.freeze({ chargeMs: 1300, clashMs: 1500, verdictMs: 1900 })
export const BATTLE_TIMING_REDUCED = Object.freeze({ chargeMs: 0, clashMs: 0, verdictMs: 0 })

export const initialBattleState = Object.freeze({
  phase: 'idle',
  verdict: null,
  error: null,
  clashElapsed: false,
  skipRequested: false
})

const ACTIVE = new Set(['charging', 'clash', 'verdict'])

function settle(state) {
  if (state.skipRequested && state.verdict && ACTIVE.has(state.phase)) return { ...state, phase: 'done' }
  if (state.phase === 'clash' && state.clashElapsed && state.verdict) return { ...state, phase: 'verdict' }
  return state
}

export function battleReducer(state, action) {
  switch (action.type) {
    case 'START':
      if (state.phase !== 'idle' && state.phase !== 'done') return state
      return { ...initialBattleState, phase: 'charging' }
    case 'CHARGE_DONE':
      return state.phase === 'charging' ? settle({ ...state, phase: 'clash', clashElapsed: false }) : state
    case 'CLASH_TIMER':
      return state.phase === 'clash' ? settle({ ...state, clashElapsed: true }) : state
    case 'RESULT':
      if (state.phase === 'idle' || state.phase === 'done' || state.verdict) return state
      return settle({ ...state, verdict: action.verdict })
    case 'ERROR':
      if (state.phase === 'idle' || state.phase === 'done') return state
      return { ...initialBattleState, error: action.error ?? new Error('Comparison failed') }
    case 'VERDICT_DONE':
      return state.phase === 'verdict' ? { ...state, phase: 'done' } : state
    case 'SKIP':
      return ACTIVE.has(state.phase) ? settle({ ...state, skipRequested: true }) : state
    case 'REPLAY':
      return state.phase === 'done' && state.verdict
        ? { ...state, phase: 'charging', clashElapsed: false, skipRequested: false }
        : state
    case 'RESET':
      return initialBattleState
    default:
      return state
  }
}

const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))
const KINDS = new Set(['a_wins', 'b_wins', 'tie', 'insufficient_data'])

/** Turns the server response ({ comparison }) into the neutral verdict the arena displays. Returns null if malformed. */
export function toVerdict(response) {
  const row = response?.comparison ?? response
  const kind = row?.calculated_result
  if (!KINDS.has(kind)) return null
  const scoreA = num(row.first_score)
  const scoreB = num(row.second_score)
  if (kind !== 'insufficient_data' && (scoreA === null || scoreB === null)) return null
  const reason = row?.factor_breakdown?.reason
  return {
    kind,
    scoreA: kind === 'insufficient_data' ? null : scoreA,
    scoreB: kind === 'insufficient_data' ? null : scoreB,
    reason: typeof reason === 'string' ? reason : ''
  }
}

/** Presentation facts for a verdict. Winner only exists for a_wins / b_wins. */
export function describeVerdict(verdict, names = { a: 'Item A', b: 'Item B' }) {
  if (!verdict) return { side: null, banner: '', announcement: '' }
  switch (verdict.kind) {
    case 'a_wins':
      return { side: 'a', banner: 'VICTORY', announcement: `${names.a} wins, ${verdict.scoreA} to ${verdict.scoreB}.` }
    case 'b_wins':
      return { side: 'b', banner: 'VICTORY', announcement: `${names.b} wins, ${verdict.scoreB} to ${verdict.scoreA}.` }
    case 'tie':
      return { side: null, banner: 'STALEMATE', announcement: `It is a tie, ${verdict.scoreA} to ${verdict.scoreB}.` }
    default:
      return { side: null, banner: 'NO CONTEST', announcement: 'Not enough reliable data to declare a winner.' }
  }
}

export function roleFor(side, verdict) {
  if (!verdict) return null
  if (verdict.kind === 'insufficient_data') return 'void'
  if (verdict.kind === 'tie') return 'draw'
  return (verdict.kind === 'a_wins') === (side === 'a') ? 'winner' : 'loser'
}
