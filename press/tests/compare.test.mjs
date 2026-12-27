import test from 'node:test'
import assert from 'node:assert/strict'
import { compareOperations, readComparison } from '../src/compare.js'

const summary = code => compareOperations(readComparison(code)).map(({events}) =>
  events.map(e => [e.status, e.ref, e.rows, e.wallet, e.receiptBalance]))

test('each operation has its own wallet and all three return the first receipt for a used key', () => {
  const keyed = summary('A20000,3')
  assert.deepEqual(keyed, [
    [['paid',1,2,30000,30000],['repeat',1,2,30000,30000],['repeat',1,2,30000,30000]],
    [['paid',1,1,30000,30000],['repeat',1,1,30000,30000],['repeat',1,1,30000,30000]],
    [['paid',1,1,70000,70000],['repeat',1,1,70000,70000],['repeat',1,1,70000,70000]]
  ])
  assert.deepEqual(summary('_20000,3'), [
    [['paid',1,2,30000,30000],['paid',2,4,10000,10000],['short',0,4,10000,null]],
    [['paid',1,1,30000,30000],['paid',2,2,10000,10000],['short',0,2,10000,null]],
    [['paid',1,1,70000,70000],['paid',2,2,90000,90000],['paid',3,3,110000,110000]]
  ])
})

test('a retry against an empty wallet can still get a copy, and deposits can exceed the opening balance', () => {
  assert.deepEqual(summary('A50000,2').map(row => row[1]), [['repeat',1,2,0,0],['repeat',1,1,0,0],['repeat',1,1,100000,100000]])
  assert.deepEqual(summary('_99999,5').map(row => row.at(-1)[3]), [50000,50000,549995])
  assert.deepEqual(summary('A99999,5').map(row => row.at(-1)[3]), [50000,50000,149999])
  for (const debit of summary('A99999,5').slice(0,2)) assert.deepEqual(debit.map(e => e[0]), ['short','refused','refused','refused','refused'])
  assert.deepEqual(summary('_1,1').map(row => row[0][3]), [49999,49999,50001])
})

test('only bounded comparisons round-trip', () => {
  for (const bad of ['A0,1', 'B1,2', 'A500,0', '_99999,6', '_100000,5', 'A10,3x']) {
    assert.deepEqual(readComparison(bad),readComparison())
  }
  for (const change of [{amount:0}, {amount:1.5}, {count:6}, {count:1.5}]) {
    assert.throws(() => compareOperations({...readComparison(), ...change}), RangeError)
  }
  assert.ok(compareOperations(readComparison('_12345,5')).every(run => run.path === 'compare/_12345,5'))
})
