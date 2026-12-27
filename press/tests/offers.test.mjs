import test from 'node:test'
import assert from 'node:assert/strict'
import { EXAMPLES, MAX_STEPS, clock, explain, headline, outcome, readOffers, trackOffers } from '../src/offers.js'
import { offersJunit } from '../src/offers-export.js'
import { offerFiles, readOffers as readSource } from '../engine/offers.mjs'
import { offerRuns } from './offers-fixtures.mjs'

const run = code => trackOffers(readOffers(code))
const last = r => r.steps.at(-1)

test('a no after a sent yes changes nothing', () => {
  const r = run(EXAMPLES['Too late'])
  assert.deepEqual(r.steps.map(s => [s.status, s.offers[0].state, s.checking]), [[0,'AWAITING_CONFIRMATION',50000],[502,'SENT',44000],[409,'SENT',44000]])
  assert.match(last(r).message, /^It is not known yet whether the money moved\. Confirm again to finish this transfer\./)
  assert.equal(headline(last(r)), 'Jo said no. Paid anyway.')
  // The same no works while nothing has been sent.
  const early = run('500,n1,y1')
  assert.deepEqual(early.steps.map(s => s.status), [0,200,409])
  assert.equal(last(early).payments, 0)
})

test('the same offer pays once and a new offer pays again', () => {
  const again = run(EXAMPLES['Yes again'])
  assert.deepEqual([last(again).status, last(again).bank, last(again).receipt, last(again).payments], [200,'copy',1,1])
  const asked = run(EXAMPLES['Two offers'])
  assert.deepEqual([last(asked).bank, last(asked).receipt, last(asked).payments, last(asked).checking], ['paid',2,2,38000])
  assert.equal(headline(last(asked)), 'Jo paid twice.')
})

test('a refusal is final, so money that arrives later needs a new offer', () => {
  const r = run(EXAMPLES['Money later'])
  assert.deepEqual(r.steps.map(s => [clock(s.at), s.status, outcome(s)]), [
    ['12:00',0,'Offer #1'],['12:01',422,'Low funds'],['12:02',0,'+$100'],['12:03',409,'Already refused'],['12:04',0,'Offer #2'],['12:05',200,'Paid $60']])
  assert.match(r.steps[1].message, /^No money moved\. The bank refused the transfer\. Insufficient funds in account JO-0001\..*Ask for a new proposal to try again\.$/)
  assert.equal(r.steps[3].bank, 'none')
  assert.match(explain(r, 2), /The bank already said no to #1, and that’s final\.$/)
  assert.equal(headline(last(r)), 'Jo said yes. Paid once.')
})

test('a lost refusal stays a refusal after money arrives', () => {
  const r = run('40,y1x,m,y1,y1')
  assert.deepEqual(r.steps.map(s => [s.status, s.bank ?? null, s.offers[0].state]), [
    [0,null,'AWAITING_CONFIRMATION'],[502,'short','SENT'],[0,null,'SENT'],[422,'still','REFUSED'],[409,'none','REFUSED']])
  assert.match(explain(r, 3), /same key, so it gets the same no, even with \$140 in Checking\. Now the app knows nothing was paid\.$/)
  assert.equal(last(r).refusals, 1)
})

test('a yes that never arrived outlives the offer and can still pay', () => {
  const r = run('40,y1d,w,m,y1')
  assert.match(explain(r, 2), /doesn’t run out/)
  assert.match(explain(r, 3), /But a yes to #1 would\.$/)
  assert.deepEqual([last(r).status, last(r).bank], [200,'paid'])
  assert.match(explain(r, 4), /up at 12:05, but they stop counting at the first yes/)
})

test('an unsent offer runs out exactly five minutes after it was made', () => {
  assert.equal(last(run('500,a,a,m,y1')).status, 200) // 12:04
  assert.equal(last(run('500,a,a,m,m,y1')).status, 410) // 12:05
  assert.equal(last(run('500,a,a,m,m,y2')).status, 200)
  assert.equal(last(run('500,w')).offers[0].state, 'EXPIRED')
  assert.deepEqual(last(run('500,w')).saved, ['AWAITING_CONFIRMATION'])
})

test('a lost answer and a lost request get the same words', () => {
  const [lost, never] = ['500,y1x','500,y1d'].map(code => last(run(code)))
  assert.equal(lost.message, never.message)
  assert.equal(headline(lost), headline(never))
  assert.deepEqual([lost.payments, never.payments], [1,0])
})

test('every short run keeps its offers, payments, words and link consistent', () => {
  const steps = ['y1','y1x','y1d','n1','a','w','m','y2','y2x','n2']
  const seen = new Set()
  for (const opening of ['500','40']) for (const a of steps) for (const b of steps) for (const c of steps) for (const d of ['y1','n1','y2','w']) {
    const code = [opening,a,b,c,d].join(',')
    if (readOffers(code).steps.join() !== [a,b,c,d].join()) continue
    const r = run(code)
    assert.equal(r.path, 'confirm/'+code)
    r.steps.forEach((s, i) => {
      const money = r.settings.opening + 10000 * r.steps.slice(0, i + 1).filter(x => x.op === 'm').length
      assert.equal(s.checking + s.cafe, money)
      assert.equal(new Set(r.paidBy).size, r.paidBy.length, 'an offer paid twice in '+code)
      for (const o of s.offers) {
        // Money only moves for an offer FinanceFlow marked Sent or Paid.
        if (o.paid) assert.ok(['SENT','CONFIRMED'].includes(o.state))
        if (o.state === 'CONFIRMED') assert.ok(o.paid)
        if (o.refused) assert.ok(!o.paid && ['SENT','REFUSED'].includes(o.state))
        if (o.state === 'REFUSED') assert.ok(o.refused)
      }
      const words = [headline(s), explain(r, i), outcome(s)]
      assert.ok(words.every(w => w && !/undefined|null|NaN/.test(w)), code+' '+words)
      seen.add(s.op+s.status+(s.offer ? s.offers[s.offer - 1].state : ''))
    })
  }
  for (const state of ['n200REJECTED','n409SENT','n409CONFIRMED','n409REJECTED','n410EXPIRED','y200CONFIRMED','y409CONFIRMED','y409REJECTED','y410EXPIRED','y422REFUSED','y409REFUSED','n409REFUSED','y502SENT']) assert.ok(seen.has(state), state)
})

test('a new offer only promises what a yes would find', () => {
  assert.match(explain(run('40,a'), 1), /Offer #1 is still open too\.$/)
  // The bank's no is final, even when Jo never heard it.
  assert.doesNotMatch(explain(run('40,y1x,a'), 2), /still open/)
  assert.match(explain(run('500,a,a'), 2), /Offer #1 and #2 are still open too\.$/)
  assert.doesNotMatch(explain(run('500,y1,a'), 2), /still open/)
  assert.match(explain(run('500,m,m,m,m,a'), 5), /new payment\. Offer #1 ran out\.$/)
})

test('invalid links fall back to the example', () => {
  for (const code of ['', 'x', '60', '500,y2', '500,y1z', '500,n1x', '500,z', '500,a,a,a', '500,y4', '500,,y1', '0500x,y1',
    '500,'+Array(MAX_STEPS + 1).fill('w').join(',')]) assert.deepEqual(readOffers(code), readOffers(), code)
  assert.deepEqual(readOffers('500').steps, [])
  assert.throws(() => trackOffers({ opening:1, steps:[] }))
})

test('the assistant test replays each call', () => {
  const body = offersJunit([run(EXAMPLES['Too late'])], 'a'.repeat(40))
  assert.match(body, /yes\(1, 1, lost\(\), true, 1, 502, "It is not known yet/)
  assert.match(body, /no\(2, 1, 409, /)
  assert.match(body, /ledger\("440\.00", "60\.00", 1, 0, "SENT"\);/)
  assert.equal(offersJunit(offerRuns, 'a'.repeat(40)).match(/@Test\n/g).length, offerRuns.length)
  assert.throws(() => offersJunit([], 'main'))
})

test('the build stops when the rules the browser copies change', () => {
  const files = offerFiles()
  assert.equal(readSource(files).facts.ttlMinutes, 5)
  const edits = {
    store:[["WHERE id = :id AND expires_at <= :now", "WHERE id = :id AND expires_at < :now"],
      ["status = 'CHECKING' AND claimed_at", "status = 'SENT' AND claimed_at"], ["WHERE id = :id AND status = 'SENT'", 'WHERE id = :id'],
      ['AND user_id = :userId")', '")'], ["SET status = 'REFUSED'", "SET status = 'AWAITING_CONFIRMATION'"]],
    client:[['idempotencyKey);', 'null);']], yml:[['proposal-ttl: 5m', 'proposal-ttl: 0s'], ['  transfer:\n', '  transfer:\n    read-timeout: 90s\n']],
    properties:[['"30s"', '"90s"']], errors:[['HttpStatus.BAD_REQUEST, ex.getMessage()', 'HttpStatus.PAYMENT_REQUIRED, ex.getMessage()'], ['"outcome", "REFUSED"', '"outcome", "DECLINED"'], ['HttpStatus.valueOf(refusal.getStatus())', 'HttpStatus.CONFLICT']],
    service:[['public Decision confirm(', 'public Decision approve('], ['/** Makes the transfer call', '/** Sends the transfer call']], proposer:[['public Outcome propose(', 'public Outcome offer(']]
  }
  for (const [name, changes] of Object.entries(edits)) for (const [from, to] of changes) {
    assert.ok(files[name].includes(from), name+': '+from)
    assert.throws(() => readSource({ ...files, [name]:files[name].replace(from, to) }), /changed\. Review/, name+': '+to)
  }
})
