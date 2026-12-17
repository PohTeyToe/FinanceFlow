import test from 'node:test'
import assert from 'node:assert/strict'
import { checkReceipt, readReceipts } from '../src/receipts.js'

test('the receipt is a snapshot even when a later payment emptied the wallet', () => {
  const run = checkReceipt(readReceipts('1,49999,A,1'))
  assert.deepEqual(run.events.map(e => [e.status,e.ref,e.receiptBalance,e.wallet,e.rows]), [
    ['paid',1,49999,49999,2], ['paid',2,0,0,4], ['repeat',1,49999,0,4], ['short',0,null,0,4]
  ])
  assert.equal(run.path,'receipts/1,49999,A,1')
})

test('only a successful intervening payment creates a gap, and the new key spends real funds', () => {
  for (const [code,printed,available,outcome,left] of [
    ['6000,40000,A,10000',44000,4000,'short',4000],
    ['6000,40000,B,4000',4000,4000,'paid',0],
    ['6000,44001,A,44000',44000,44000,'paid',0],
    ['6000,44001,B,1',null,44000,'paid',43999],
    ['99999,1,A,1',null,49999,'paid',49998],
    ['99999,99999,B,50001',null,50000,'short',50000]
  ]) {
    const [,,retry,purchase] = checkReceipt(readReceipts(code)).events
    assert.deepEqual([retry.receiptBalance,retry.wallet,purchase.status,purchase.wallet],
      [printed,available,outcome,left],code)
  }
})

test('reject malformed amount and key combinations before replay', () => {
  for (const code of ['0,2,A,1','1,2,C,1','1,2,A,100000','1,2,A,1,2','1,-1,B,2']) {
    assert.deepEqual(readReceipts(code),readReceipts())
  }
  assert.throws(() => checkReceipt({...readReceipts(),retry:'C'}))
})
