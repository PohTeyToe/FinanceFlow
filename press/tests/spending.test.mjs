import test from 'node:test'
import assert from 'node:assert/strict'
import { OPENING } from '../src/tape.js'
import { readSpending, trackSpending } from '../src/spending.js'

test('same debits, different spending when the recipient changes', () => {
  const tape = readSpending()
  const first = trackSpending(tape)
  assert.deepEqual([first.wallet,first.savings,first.spent], [4000,40000,6000])
  assert.deepEqual(first.events.map(e => e.ref), [1,2,2])
  tape[0].to = 'Cafe'
  const second = trackSpending(tape)
  assert.deepEqual([second.wallet,second.savings,second.spent], [4000,0,46000])
  assert.equal(second.path, 'spending/A40000,B6000,B6000/CCC')
  assert.deepEqual(trackSpending(readSpending(...second.path.split('/').slice(1))), second)
})

test('a refusal leaves both accounts untouched, and a new destination conflicts even for one cent', () => {
  const {events} = trackSpending(readSpending('A50001,A50001,A1,B1,B1,B1,_49999,B1,C1','CCSSSCCSS'))
  assert.deepEqual(events.map(e => e.status), ['short','refused','conflict','paid','repeat','conflict','paid','repeat','short'])
  assert.deepEqual(events.map(e => e.savings), [0,0,0,1,1,1,1,1,1])
  assert.deepEqual(events.map(e => e.till), [0,0,0,0,0,0,49999,49999,49999])
  for (const e of events) assert.equal(e.wallet+e.savings+e.till, OPENING)
})

test('malformed statement links cannot drop a recipient or invent a payment', () => {
  for (const args of [['A1','SS'],['A1,B2','C'],['A1','X'],['_0','C'],['A1',''],['','']]) {
    assert.deepEqual(readSpending(...args), readSpending())
  }
})
