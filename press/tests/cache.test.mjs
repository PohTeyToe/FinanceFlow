import test from 'node:test'
import assert from 'node:assert/strict'
import { LAST, STEPS, TTL, cachedTotal, clock, explain, headline, move, readCache } from '../src/cache.js'
import { cacheJunit } from '../src/export.js'
import { OPENING } from '../src/tape.js'
import cache from '../engine/target/cache.json' with { type: 'json' }

const run = code => cachedTotal(readCache(code))
const shown = r => r.looks.map(l => [clock(l.at), l.hit, l.shown.total, l.live.total])

test('the lifetime comes from the summary cache in RedisConfig', () => {
  assert.equal(cache.config, 'summaryConfig')
  assert.equal(cache.ttlMinutes, 3)
  assert.equal(TTL, 6)
  assert.equal(LAST, 12)
})

test('a Dashboard saved before the payment hides it, so Jo pays twice', () => {
  const r = run()
  assert.equal(r.path, 'cache/_6000,0.2.3.4.7,1')
  assert.deepEqual(shown(r), [['0:00',false,50000,50000], ['1:30',true,50000,44000], ['3:30',false,38000,38000]])
  assert.deepEqual(r.events.map(e => [e.status, e.ref, e.wallet, e.till]), [['paid',1,44000,6000], ['paid',2,38000,12000]])
  assert.deepEqual(r.entries.map(e => [e.written, e.end, e.value.total]), [[0,6,50000], [7,12,38000]])
  assert.equal(r.stale.length, 1)
  assert.equal(r.paid, 2)
  assert.equal(headline(r), 'Jo paid the Cafe twice.')
  assert.equal(explain(r), 'The Dashboard at 1:30 still shows the $500 Redis saved at 0:00, so Jo retries. The retry is a second payment. No payment clears the entry. It lasts 3 minutes.')
})

test('key A turns the same stale Dashboard into a copy', () => {
  const r = run('A6000,0.2.3.4.7,1')
  assert.deepEqual(r.events.map(e => e.status), ['paid','repeat'])
  assert.equal(r.retry.ref, 1)
  assert.deepEqual(shown(r).at(-1), ['3:30',false,44000,44000])
  assert.equal(headline(r), 'Jo paid the Cafe once.')
  assert.match(explain(r), /Key A returns receipt #1, so the retry costs nothing\.$/)
})

test('a read after the entry expires shows the payment, so Jo does not retry', () => {
  // The entry from 0:00 is gone at exactly 3:00.
  const r = run('_6000,0.1.6.7.12,1')
  assert.deepEqual(shown(r), [['0:00',false,50000,50000], ['3:00',false,44000,44000], ['6:00',false,44000,44000]])
  assert.equal(r.retry, undefined)
  assert.equal(r.retried, false)
  assert.equal(r.steps.find(s => s.name === 'retry').status, 'skipped')
  assert.equal(r.stale.length, 0)
  assert.equal(explain(r), 'The Dashboard at 3:00 shows $440. Jo sees the payment and doesn’t retry.')
  // Half a minute earlier, Redis still has the old entry.
  assert.equal(run('_6000,0.1.5.7.12,1').paid, 2)
})

test('a first look after the payment saves the new balance', () => {
  const r = run('_6000,3.2.4.5.6,1')
  assert.deepEqual(shown(r), [['1:30',false,44000,44000], ['2:00',true,44000,44000], ['3:00',true,44000,44000]])
  assert.equal(r.paid, 1)
  assert.match(explain(r), /^The Dashboard at 2:00 shows \$440, saved at 1:30\. Jo sees/)
})

test('Always retries whatever the Dashboard shows', () => {
  const r = run('_6000,0.2.6.8.9,0')
  assert.equal(r.paid, 2)
  assert.match(explain(r), /^Jo retries without checking\. The retry is a second payment\.$/)
  // Without a look between the payment and the retry, Jo has nothing to go on.
  const blind = run('_6000,0.2.5.3.7,1')
  assert.equal(blind.paid, 2)
  assert.match(explain(blind), /^Jo hasn’t opened the Dashboard since paying/)
})

test('failed payments leave every Dashboard at the opening balance', () => {
  const short = run('_50001,0.2.3.4.12,1')
  assert.deepEqual(short.events.map(e => e.status), ['short','short'])
  assert.ok(short.looks.every(l => l.shown.total === OPENING && l.live.total === OPENING))
  assert.equal(headline(short), 'Jo paid the Cafe nothing.')
  assert.match(explain(short), /nothing reaches the Cafe/)
  const second = run('_30000,0.2.3.4.5,1')
  assert.deepEqual(second.events.map(e => e.status), ['paid','short'])
  assert.match(explain(second), /fails for low funds/)
})

test('moving a step skips taken slots and keeps the retry after the payment', () => {
  const times = [0,2,3,4,7]
  assert.deepEqual(move(times, 0, 1), [1,2,3,4,7])
  assert.equal(move(times, 0, -1), null)
  assert.equal(move(times, 1, 1), null)
  assert.equal(move(times, 3, -1), null)
  assert.deepEqual(move(times, 2, 1), [0,2,5,4,7])
  assert.deepEqual(move([0,2,3,4,12], 4, 1), null)
  assert.deepEqual(move([0,2,3,11,12], 3, 1), null)
})

test('every timeline keeps the money and the link consistent', () => {
  for (const key of ['A','B','_']) for (const check of [true,false]) for (const amount of [1,6000,25000,50000,50001]) {
    for (let a = 0; a <= LAST; a += 3) for (let pay = 0; pay < LAST; pay += 2) for (let retry = pay + 1; retry <= LAST; retry += 3) {
      if (a === pay || a === retry) continue
      const rest = [...Array(LAST + 1).keys()].filter(t => t !== a && t !== pay && t !== retry)
      const times = [a, pay, rest[0], retry, rest.at(-1)]
      const settings = { key, amount, times, check }
      const r = cachedTotal(settings)
      assert.deepEqual(readCache(r.path.slice(6)), settings)
      for (const e of r.events) assert.equal(e.wallet + e.till, OPENING)
      assert.equal(r.steps.length, STEPS.length)
      for (const l of r.looks) {
        assert.ok(l.at >= l.written && l.at < l.written + TTL)
        // A cached Dashboard can only be behind: it never shows money that hasn't moved.
        assert.ok(l.shown.total >= l.live.total)
        if (!l.hit) assert.deepEqual(l.shown, l.live)
      }
      assert.ok(explain(r))
    }
  }
})

test('invalid links fall back to the example', () => {
  for (const code of ['C6000,0.2.3.4.7,1','_0,0.2.3.4.7,1','_6000,0.2.3.4,1','_6000,0.2.2.4.7,1','_6000,0.4.3.2.7,1',
    '_6000,0.2.3.4.13,1','_6000,0.2.3.4.7,2','_100000,0.2.3.4.7,1','']) {
    assert.deepEqual(readCache(code), readCache())
  }
  assert.throws(() => cachedTotal({ ...readCache(), times:[0,4,3,2,7] }))
})

test('the analytics test replays each read, payment and expiry', () => {
  const java = cacheJunit([run()], 'a'.repeat(40), cache.ttlMinutes)
  assert.match(java, /TTL_SECONDS = 180;/)
  assert.match(java, /@Import\(\{RedisConfig\.class, AnalyticsService\.class/)
  const body = java.slice(java.indexOf('void cache1()'))
  assert.deepEqual(body.match(/^ {8}(?:open|pay|age|dashboard|expire)\(.*$/gm).map(l => l.trim()), [
    'open();', 'dashboard(false, 50000, 0, 50000);', 'pay(6000, 44000, 6000);', 'age(90);', 'dashboard(true, 50000, 0, 44000);',
    'pay(6000, 38000, 12000);', 'expire();', 'dashboard(false, 38000, 12000, 38000);'
  ])
  assert.match(body, /\/\/ 3:30 the entry saved at 0:00 expired at 3:00/)
  const skipped = cacheJunit([run('_6000,0.1.6.7.12,1')], 'a'.repeat(40), 3)
  assert.match(skipped, /\/\/ 3:30 Jo retries, no key: not sent, the Dashboard showed the payment/)
  assert.throws(() => cacheJunit([run()], 'main', 3))
})

test('the analytics test works out expiry itself and refuses a run that disagrees', () => {
  const r = run()
  // A browser that treated the 1:30 look as a miss would show the live $440.
  const fresh = structuredClone(r)
  Object.assign(fresh.steps[2], { hit:false, written:3, shown:{ ...fresh.steps[2].live } })
  assert.throws(() => cacheJunit([fresh], 'a'.repeat(40), 3), /disagrees with a 3-minute cache at 1:30/)
  const value = structuredClone(r)
  value.steps[2].shown.total = 44000
  assert.throws(() => cacheJunit([value], 'a'.repeat(40), 3), /at 1:30/)
  // The same run under a longer lifetime would still hit at 3:30.
  assert.throws(() => cacheJunit([r], 'a'.repeat(40), 4), /4-minute cache at 3:30/)
})
