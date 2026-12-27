import test from 'node:test'
import assert from 'node:assert/strict'
import { readWallets, twoWallets } from '../src/wallets.js'
import { OPENING } from '../src/tape.js'

test('a refusal stays final after money arrives, and an empty wallet can replay a receipt', () => {
  const run = twoWallets(readWallets('A50000,50000,1'))
  assert.deepEqual(run.events.map(e => [e.from,e.key,e.status,e.ref,e.rows,e.till,e.wallet]), [
    ['Jo','A','short',0,0,0,50000],
    ['Sam','A','paid',1,2,50000,0],
    ['Jo','A','refused',0,2,50000,0],
    ['Jo','A','refused',0,2,50000,0]
  ])
  assert.equal(run.total,0)
  assert.deepEqual(twoWallets(readWallets('A50000,50000,0')).events.map(e => [e.from,e.status,e.ref,e.till,e.wallet]), [
    ['Sam','paid',1,50000,0], ['Jo','paid',2,0,50000], ['Jo','repeat',2,0,50000], ['Jo','repeat',2,0,50000]
  ])
})

test('only funded attempts can pay and adding funds does not restart an earlier request', () => {
  for (const after of [0,1,2,3]) for (const reuse of [true,false]) {
    for (const funding of [1,5999,6000,12000,18000,50000,50001]) {
      const settings = { amount:6000, after, reuse, funding }
      const { total, events, path } = twoWallets(settings)
      const possible = funding > OPENING ? 0 : Math.floor(funding / settings.amount)
      assert.equal(total, 6000 * Math.min(possible, reuse ? +!after : 3-after))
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
