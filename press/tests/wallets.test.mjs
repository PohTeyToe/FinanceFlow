import test from 'node:test'
import assert from 'node:assert/strict'
import { readWallets, twoWallets } from '../src/wallets.js'
import { OPENING } from '../src/tape.js'

test('a failed key stays free, each caller gets a receipt, and empty wallets can replay', () => {
  const run = twoWallets(readWallets('A50000,50000,1'))
  assert.deepEqual(run.events.map(e => [e.from,e.key,e.status,e.ref,e.rows,e.till,e.wallet]), [
    ['Jo','A','short',0,0,0,50000],
    ['Sam','A','paid',1,2,50000,0],
    ['Jo','A','paid',2,4,0,50000],
    ['Jo','A','repeat',2,4,0,50000]
  ])
  assert.equal(run.total,50000)
})

test('only funded attempts can pay and adding funds does not restart an earlier request', () => {
  for (const after of [0,1,2,3]) for (const reuse of [true,false]) {
    for (const funding of [1,5999,6000,12000,18000,50000,50001]) {
      const settings = { amount:6000, after, reuse, funding }
      const { total, events, path } = twoWallets(settings)
      const possible = funding > OPENING ? 0 : Math.floor(funding / settings.amount)
      assert.equal(total, 6000 * Math.min(3-after,possible,reuse ? 1 : 3))
      assert.deepEqual(readWallets(path.split('/')[1]),settings)
      for (const event of events) assert.equal(event.wallet+event.till,OPENING)
    }
  }
})

test('invalid wallet links fall back to one complete example', () => {
  for (const code of ['B1,1,0','A0,1,0','_1,100000,0','A1,1,4','A1,1,1x','A-1,1,1']) {
    assert.deepEqual(readWallets(code),readWallets())
  }
  assert.throws(() => twoWallets({...readWallets(), after:0.5}))
})
