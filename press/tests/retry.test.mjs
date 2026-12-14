import test from 'node:test'
import assert from 'node:assert/strict'
import { compare, original, readRetry, retryPath } from '../src/retry.js'

test('Java returns the original note and receipt, even with no funds left', () => {
  const run = compare(...readRetry('50000-A50000-Checking-Cafe-Dinner'))
  const [first, retry] = run.events
  assert.equal(first.status,'paid')
  assert.equal(retry.status,'repeat')
  assert.equal(retry.ref,first.ref)
  assert.equal(retry.receiptNote,'Lunch')
  assert.equal(retry.note,'Dinner')
  assert.equal(retry.wallet,0)
  assert.equal(retry.rows,2)
  assert.equal(run.total,50000)
})

test('each payment field independently conflicts on key A', () => {
  for (const edit of [{from:'Savings'}, {to:'Market'}, {amount:6001}]) {
    const { events:[,last] } = compare(original(), { ...original(), ...edit })
    assert.equal(last.status,'conflict')
    assert.equal(last.ref,0)
    assert.equal(last.receiptNote,null)
    assert.deepEqual([last.wallet,last.till,last.savings,last.market,last.rows],[44000,6000,50000,0,2])
  }
})

test('key B spends only from the selected account and has its own receipt', () => {
  const { events:[,last],total } = compare(...readRetry('6000-B50000-Savings-Market-Dinner'))
  assert.equal(last.status,'paid')
  assert.equal(last.ref,2)
  assert.equal(last.receiptNote,'Dinner')
  assert.deepEqual([last.wallet,last.till,last.savings,last.market,last.rows],[44000,6000,0,50000,4])
  assert.equal(total,56000)
  assert.equal(compare(...readRetry('6000-B50000-Checking-Cafe-Lunch')).events[1].status,'short')
})

test('links only allow a funded first payment and known accounts, keys and notes', () => {
  const valid='1-B99999-Savings-Cafe-Dinner'
  assert.equal(retryPath(...readRetry(valid)),'retry/'+valid)
  for (const code of ['0-A1-Checking-Cafe-Dinner','50001-A1-Checking-Cafe-Lunch',
    '1-A0-Checking-Cafe-Dinner','1-A1-Savings-Cafe-private','1-C1-Savings-Cafe-Lunch',
    '1-A100000-Savings-Market-Lunch','1-A1-Unknown-Market-Lunch']) {
    assert.deepEqual(readRetry(code),readRetry())
  }
})
