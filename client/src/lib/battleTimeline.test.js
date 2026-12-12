import { describe, it } from 'vitest'
import assert from 'node:assert/strict'
import { battleReducer, initialBattleState, toVerdict, describeVerdict, roleFor } from './battleTimeline.js'
const run = (actions, s = initialBattleState) => actions.reduce((st, a) => battleReducer(st, a), s)
const V = { kind: 'a_wins', scoreA: 80, scoreB: 60, reason: '' }
describe('battleReducer', () => {
  it('happy path: start -> charge -> clash waits for BOTH timer and result -> verdict -> done', () => {
    let s = run([{ type: 'START' }, { type: 'CHARGE_DONE' }])
    assert.equal(s.phase, 'clash')
    s = run([{ type: 'CLASH_TIMER' }], s); assert.equal(s.phase, 'clash') // timer alone is not enough
    s = run([{ type: 'RESULT', verdict: V }], s); assert.equal(s.phase, 'verdict')
    s = run([{ type: 'VERDICT_DONE' }], s); assert.equal(s.phase, 'done')
  })
  it('result may arrive early and still waits for the animation', () => {
    let s = run([{ type: 'START' }, { type: 'RESULT', verdict: V }]); assert.equal(s.phase, 'charging')
    s = run([{ type: 'CHARGE_DONE' }], s); assert.equal(s.phase, 'clash')
    s = run([{ type: 'CLASH_TIMER' }], s); assert.equal(s.phase, 'verdict')
  })
  it('skip: immediate when the result is here, deferred until it arrives otherwise', () => {
    let s = run([{ type: 'START' }, { type: 'RESULT', verdict: V }, { type: 'SKIP' }]); assert.equal(s.phase, 'done')
    s = run([{ type: 'START' }, { type: 'SKIP' }]); assert.equal(s.phase, 'charging')
    s = run([{ type: 'RESULT', verdict: V }], s); assert.equal(s.phase, 'done')
  })
  it('error returns to idle with the error; double START and stray actions are ignored; replay needs a verdict', () => {
    let s = run([{ type: 'START' }, { type: 'START' }]); assert.equal(s.phase, 'charging')
    s = run([{ type: 'ERROR', error: new Error('x') }], s); assert.equal(s.phase, 'idle'); assert.equal(s.error.message, 'x')
    assert.equal(run([{ type: 'REPLAY' }]).phase, 'idle')
    assert.equal(run([{ type: 'CHARGE_DONE' }, { type: 'VERDICT_DONE' }, { type: 'CLASH_TIMER' }]).phase, 'idle')
    const done = run([{ type: 'START' }, { type: 'RESULT', verdict: V }, { type: 'SKIP' }])
    const again = run([{ type: 'REPLAY' }], done); assert.equal(again.phase, 'charging'); assert.deepEqual(again.verdict, V)
    assert.equal(run([{ type: 'START' }], done).phase, 'charging') // a NEW run is allowed from done
  })
})
describe('toVerdict / describeVerdict / roleFor', () => {
  it('maps server rows, keeps insufficient data score-free, rejects malformed rows', () => {
    assert.deepEqual(toVerdict({ comparison: { calculated_result: 'b_wins', first_score: '61.50', second_score: 82, factor_breakdown: { reason: 'r' } } }), { kind: 'b_wins', scoreA: 61.5, scoreB: 82, reason: 'r' })
    assert.deepEqual(toVerdict({ calculated_result: 'insufficient_data', first_score: null, second_score: null }), { kind: 'insufficient_data', scoreA: null, scoreB: null, reason: '' })
    for (const bad of [null, {}, { comparison: { calculated_result: 'nope' } }, { comparison: { calculated_result: 'a_wins', first_score: null, second_score: 3 } }]) assert.equal(toVerdict(bad), null)
  })
  it('winner only for a_wins/b_wins; tie and insufficient have no winner or loser', () => {
    assert.equal(describeVerdict(V).side, 'a')
    assert.equal(describeVerdict({ ...V, kind: 'b_wins' }).side, 'b')
    for (const kind of ['tie', 'insufficient_data']) assert.equal(describeVerdict({ ...V, kind }).side, null)
    assert.deepEqual(['a', 'b'].map((x) => roleFor(x, V)), ['winner', 'loser'])
    assert.deepEqual(['a', 'b'].map((x) => roleFor(x, { ...V, kind: 'tie' })), ['draw', 'draw'])
    assert.deepEqual(['a', 'b'].map((x) => roleFor(x, { ...V, kind: 'insufficient_data' })), ['void', 'void'])
    assert.equal(roleFor('a', null), null)
  })
})
