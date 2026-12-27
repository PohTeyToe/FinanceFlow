import test from 'node:test'
import assert from 'node:assert/strict'
import { settle } from '../engine/target/machine.js'
import { burst, challenge, day, decode, encode, parseAmount, puzzle, run, solved, OPENING, DEFAULT } from '../src/tape.js'

test('a lost response can be retried without a second debit', () => {
  const result = run(settle, burst(DEFAULT))
  assert.equal(result.paid, 1)
  assert.equal(result.total, 6000)
  assert.equal(result.copies, 5)
  assert.deepEqual(result.events.map(e => e.ref), [1, 1, 1, 1, 1, 1])
  assert.equal(run(settle, burst({ ...DEFAULT, reuse: false })).total, 36000)
})

test('a refused payment keeps its key and successful replays survive a zero balance', () => {
  const { events } = run(settle, decode('A50001,A50001,A12345,B12345,C37655,B12345,B99999,A50001,_1'))
  assert.deepEqual(events.map(e => [e.status, e.ref, e.rows, e.wallet]), [
    ['short', 0, 0, 50000], ['refused', 0, 0, 50000], ['conflict', 0, 0, 50000],
    ['paid', 1, 2, 37655], ['paid', 2, 4, 0], ['repeat', 1, 4, 0], ['conflict', 0, 4, 0],
    ['refused', 0, 4, 0], ['short', 0, 4, 0]
  ])
})

test('only bounded, positive, cent-exact input crosses the adapter', () => {
  assert.equal(parseAmount('.01'), 1)
  assert.equal(parseAmount('999.99'), 99999)
  for (const text of ['1.001', '', '0', '0.0', '-1', '1e2', 'NaN', '1000', '.']) {
    assert.equal(parseAmount(text), null)
  }
  for (const text of ['A1,'.repeat(10) + 'B1', 'X3', '_0', 'A100000', 'A-1', 'A5.5', '', 'B1,']) {
    assert.equal(decode(text), null)
  }
  const code = 'A99999,B12,C1,_50'
  assert.equal(encode(decode(code)), code)
})

test('daily challenges have a valid answer, include all outcomes and open unsolved', () => {
  for (let i = 0; i < 730; i++) {
    const date = day(i, new Date('2026-01-01'))
    const goal = puzzle(settle, date)
    const result = run(settle, goal.answer)
    assert.deepEqual(goal, puzzle(settle, date))
    assert.ok(solved(goal, result))
    assert.ok(result.copies > 0 && result.conflicts > 0 && result.paid === 3)
    assert.ok(!solved(goal, run(settle, goal.initial)))
    for (const event of result.events) assert.equal(event.wallet + event.till, OPENING)
  }
})

test('a custom challenge contains no solution and must be achievable', () => {
  const goal = challenge(settle, '6000,6000,8000,8000,2000-16000-1')
  assert.ok(goal)
  assert.ok(solved(goal, run(settle,goal.answer)))
  assert.ok(!solved(goal, run(settle,goal.initial)))
  for (const code of ['1,2-3-1', '2,2-2-1', '1,2,3,4,5,6,7,8-7-0', '1,2-1-2', '3-3-0']) {
    assert.equal(challenge(settle, code), null)
  }
})
