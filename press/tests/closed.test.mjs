import test from 'node:test'
import assert from 'node:assert/strict'
import { closeAccount, explain, readClosed } from '../src/closed.js'
import { OPENING } from '../src/tape.js'

const rows = run => run.events.map(e => [e.actor, e.status, e.ref, e.wallet, e.till, e.savings, e.rows])

test('a retry after the recipient closes fails although the first payment went through', () => {
  const settings = readClosed()
  const run = closeAccount(settings)
  assert.deepEqual(rows(run), [
    ['Jo','paid',1,44000,6000,0,2],
    ['Sam','paid',2,44000,0,6000,4],
    ['Sam','closed',0,44000,0,6000,4],
    ['Jo','missing',0,44000,0,6000,4]
  ])
  assert.equal(run.total, 6000)
  assert.equal(run.path, 'closed/A6000,6000,2')
  assert.match(explain(run, settings), /before it checks key A.*Jo paid \$60\./)
})

test('the same key returns the receipt until the account closes', () => {
  for (const after of [0,1]) {
    const run = closeAccount(readClosed('A6000,6000,'+after))
    assert.equal(run.retry.status, 'repeat')
    assert.equal(run.retry.ref, 1)
    assert.equal(run.retry.receiptBalance, 44000)
    assert.ok(run.closed)
  }
})

test('a balance left in Checking keeps it open and the retry finds the receipt', () => {
  const run = closeAccount(readClosed('A6000,5999,2'))
  assert.deepEqual(rows(run).slice(2), [
    ['Sam','open',0,44000,1,5999,4],
    ['Jo','repeat',1,44000,1,5999,4]
  ])
  assert.equal(run.closed, false)
})

test('a new key pays twice while Checking is open and never reaches a closed one', () => {
  const open = closeAccount(readClosed('B6000,6000,0'))
  assert.equal(open.total, 12000)
  assert.equal(open.closed, false)
  assert.match(explain(open, readClosed('B6000,6000,0')), /Jo paid twice/)
  for (const key of ['B','_']) {
    const closed = closeAccount(readClosed(key+'6000,6000,2'))
    assert.equal(closed.retry.status, 'missing')
    assert.equal(closed.total, 6000)
  }
})

test('every edit keeps money in one of the three accounts', () => {
  for (const key of ['A','B','_']) for (const after of [0,1,2]) {
    for (const amount of [1,6000,25000,50000,50001]) for (const move of [1,6000,50000]) {
      const settings = { key, amount, move, after }
      const run = closeAccount(settings)
      assert.deepEqual(readClosed(run.path.split('/')[1]), settings)
      for (const e of run.events) assert.equal(e.wallet + e.till + e.savings, OPENING)
      // Closing needs a zero balance, and a closed account receives nothing afterwards.
      const at = run.events.findIndex(e => e.status === 'closed')
      if (at >= 0) assert.equal(run.events[at].till, 0)
      if (at >= 0) for (const e of run.events.slice(at)) assert.equal(e.till, 0)
      assert.equal(run.events.filter(e => e.actor === 'Jo').length, 2)
      assert.ok(explain(run, settings))
    }
  }
})

test('invalid links fall back to the closed-account example', () => {
  for (const code of ['C1,1,0','A0,1,0','A1,0,1','A1,1,3','A1,100000,1','A1,1,1x','']) {
    assert.deepEqual(readClosed(code), readClosed())
  }
  assert.throws(() => closeAccount({ ...readClosed(), after:3 }))
  assert.throws(() => closeAccount({ ...readClosed(), key:'C' }))
  assert.throws(() => closeAccount({ ...readClosed(), move:0 }))
})
