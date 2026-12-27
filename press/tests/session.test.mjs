import test from 'node:test'
import assert from 'node:assert/strict'
import { authenticate } from '../engine/target/machine.js'
import auth from '../engine/target/auth.json' with { type: 'json' }
import { ACTIONS, EXAMPLES, LAST, MAX_STEPS, clock, explain, headline, kicked, notable, readSession, trackSession } from '../src/session.js'
import { sessionJunit } from '../src/session-export.js'

const run = code => trackSession(readSession(code))
const java = tape => authenticate(tape, auth.accessMinutes, auth.refreshMinutes)
const told = r => r.steps.map(s => [clock(s.at), s.device, s.status, s.kept, s.paid])

test('Java keeps one refresh token per person and never honors a used one', () => {
  assert.equal(auth.accessMinutes, 60)
  assert.equal(java('0I,75R1,75R1'), 'ok,1,60,1;ok,2,60,2;refused,0,0,2')
  assert.equal(java('0I,30I,75R1,75R2'), 'ok,1,60,1;ok,2,60,2;refused,0,0,2;ok,3,60,3')
  assert.equal(java('0I,45O,60R1'), 'ok,1,60,1;ok,0,0,0;refused,0,0,0')
  // A week later to the minute it still works.
  assert.equal(java('0I,'+auth.refreshMinutes+'R1').split(';')[1], 'ok,2,60,2')
  assert.equal(java('0I,'+(auth.refreshMinutes + 1)+'R1').split(';')[1], 'refused,0,0,0')
})

test('today a payment that can’t renew the sign-in keeps the form, and the next page signs Jo out', () => {
  const r = run()
  assert.equal(r.path, 'session/'+EXAMPLES['Lost reply'])
  assert.deepEqual(told(r), [['9:00','L','in',1,0], ['10:15','L','lost',2,0], ['10:30','L','refused',2,0], ['10:45','L','in',3,0], ['11:00','L','ok',3,1]])
  assert.equal(headline(r), '1 surprise sign-out. 1 payment.')
  assert.equal(notable(r), 1)
  assert.deepEqual(r.kicked.map(s => s.act), ['c'])
  assert.match(explain(r, 1), /swaps refresh token #1 for #2, but the reply is lost\. The app keeps Jo’s form and says “We couldn’t renew your sign-in\. Try again or sign in again\.” .* nothing was paid\. Refresh token #1 is used up, so only signing in again helps\.$/)
  assert.equal(r.steps[1].devices.L.token, 1)
  // Paying again gets the same words. Before, it signed Jo out.
  const today = run('L5px,L6p,L7i,L8p,1'), before = run('L5px,L6p,L7i,L8p,0')
  assert.deepEqual(told(today), told(before))
  assert.deepEqual([today.kicked.length, before.kicked.length], [0, 1])
  assert.equal(today.steps[2].devices.L.token, 1)
  assert.equal(before.steps[2].devices.L, null)
  assert.match(explain(before, 1), /The app keeps #1 and says the bank didn’t answer\..*so the next try signs Jo out\.$/)
  // The same step with its reply pays once, and Jo stays signed in.
  const kept = run('L5p,L6i,L7p,1')
  assert.equal(kept.steps[1].status, 'swapped')
  assert.equal(kept.steps[1].paid, 1)
})

test('a reload that loses its reply waits today, and showed the sign-in page before', () => {
  const today = run('L5rx,L6p,L7r,L8i,1'), before = run('L5rx,L6p,L7r,L8i,0')
  for (const r of [today, before]) assert.deepEqual(told(r).slice(1).map(s => s[2]), ['lost','idle','refused','in'])
  // One surprise either way. Today it comes when Jo tries again.
  assert.deepEqual([today, before].map(r => r.kicked.map(s => clock(s.at))), [['10:45'], ['10:15']])
  assert.match(explain(today, 2), /only shows “We can’t verify your sign-in right now\.” and a Try again button/)
  assert.match(explain(before, 2), /on the sign-in page, so no payment is sent/)
  // The Dashboard asks again by itself, and a sign-out clears the tokens whatever comes back.
  const dashboard = run('L5cx,1'), out = run('L5ox,1')
  assert.deepEqual([dashboard.steps[1].status, dashboard.kicked.length, dashboard.steps[1].devices.L], ['lost', 1, null])
  assert.deepEqual(dashboard.steps[1].calls.map(c => [c.op, c.ok]), [['R1',true], ['R1',false]])
  assert.deepEqual([out.steps[1].status, out.kicked.length, out.steps[1].devices.L], ['lost', 0, null])
  // Overlapping requests signed Jo out even when the one good reply was lost.
  assert.equal(run('L5cx,0').steps[1].status, 'overlap')
})

test('three requests offer the same token and the late ones signed Jo out until they shared', () => {
  const built = run(EXAMPLES['Old app'])
  assert.deepEqual(built.steps[1].calls.map(c => [c.op, c.ok]), [['R1',true], ['R1',false], ['R1',false]])
  assert.deepEqual(told(built).slice(1), [['10:15','L','overlap',2,0], ['10:30','L','idle',2,0]])
  const shared = run('L5c,L6p,1')
  assert.deepEqual(told(shared).slice(1), [['10:15','L','swapped',2,0], ['10:30','L','ok',2,1]])
  // A reload asks who's signed in first, so one refresh is enough.
  assert.equal(run('L5r,0').steps[1].status, 'swapped')
  assert.equal(run('L4c,0').steps[1].status, 'overlap')
  assert.equal(run('L3c,0').steps[1].status, 'ok')
})

test('two devices take turns signing each other out', () => {
  const r = run(EXAMPLES['Two devices'])
  assert.deepEqual(r.kicked.map(s => [clock(s.at), s.device]), [['10:15','L'], ['10:45','P']])
  assert.match(explain(r, 1), /The laptop keeps working until its access token runs out at 10:00\.$/)
  assert.match(explain(r, 2), /offers refresh token #1, but auth-service only keeps #2\./)
})

test('signing out leaves the other device paying until its access token runs out', () => {
  const r = run(EXAMPLES['Lost phone'])
  assert.deepEqual(told(r).slice(2), [['9:45','L','out',0,0], ['10:00','P','ok',0,1], ['10:15','P','refused',0,0]])
  assert.equal(notable(r), 3)
  assert.match(explain(r, 3), /already dead, but no service looks at it while the access token works\.$/)
  assert.match(explain(r, 4), /has no valid one for Jo\. The app keeps Jo’s form/)
  assert.equal(r.kicked.length, 0)
})

test('a sign-out Jo asked for is no surprise, even when it never arrives', () => {
  const r = run('P1i,L5o,0')
  assert.equal(r.steps[2].status, 'refused')
  assert.equal(r.steps[2].kept, 2)
  assert.equal(r.kicked.length, 0)
  assert.match(explain(r, 2), /The sign-out itself never reached auth-service\.$/)
})

test('every short run keeps the tokens, the money and the link consistent', () => {
  const picks = ['L','P'].flatMap(d => Object.keys(ACTIONS).flatMap(a => ['', 'x'].map(x => [d, a+x])))
  for (const [d1, a1] of picks) for (const [d2, a2] of picks) for (const [t1, t2] of [[1,3],[3,4],[4,8],[5,16]]) for (const share of [0, 1]) {
    const code = d1+t1+a1+','+d2+t2+a2+','+share, r = run(code)
    assert.equal(r.path, 'session/'+code)
    assert.equal(r.steps.at(-1).checking, 50000 - 6000 * r.payments)
    r.steps.forEach((s, i) => {
      const held = Object.values(s.devices).filter(Boolean)
      // At most one device holds the token auth-service honors.
      assert.ok(held.filter(h => h.token === s.kept).length <= 1)
      if (kicked(s) || s.status === 'out') assert.ok(!s.devices[s.device] || s.devices[s.device].shut === 'login')
      if (share && s.act === 'p') assert.ok(!kicked(s), code)
      if (s.paid) assert.ok(s.at < s.devices[s.device].until)
      assert.ok(!/undefined|null|NaN/.test(explain(r, i)))
    })
  }
})

test('invalid links fall back to the example', () => {
  for (const code of ['', '0', 'L5p', 'L5p,2', 'X5p,0', 'L5z,0', 'L0p,0', 'L17p,0', 'L5p,L5i,0', 'L6p,L5i,0', 'L05p,0', 'L5p,,0',
    Array.from({ length:MAX_STEPS + 1 }, (_, i) => 'L'+(i + 1)+'p').join(',')+',0']) assert.deepEqual(readSession(code), readSession(), code)
  assert.equal(readSession('L'+LAST+'p,1').steps[0].at, LAST)
  assert.throws(() => trackSession({ steps:[], share:false }))
})

test('the auth-service test replays each request, refresh and sign-out', () => {
  const body = sessionJunit([run(), run(EXAMPLES['Old app']), run('L5cx,1')], 'a'.repeat(40))
  assert.match(body, /ACCESS_MINUTES = 60;/)
  const calls = body.slice(body.indexOf('void session1()')).match(/^ {8}\w+\(.*?\);/gm).map(l => l.trim())
  assert.deepEqual(calls, [
    'signIn(1);', 'keeps(1);', 'request(-15, false);', 'refresh(1, 2);', 'refresh(1, 0);', 'keeps(2);',
    'request(-30, false);', 'refresh(1, 0);', 'keeps(2);',
    'signIn(3);', 'keeps(3);', 'request(45, true);', 'keeps(3);',
    'signIn(1);', 'keeps(1);', 'request(-15, false);', 'refreshTogether(1, 2);', 'keeps(2);',
    'signIn(1);', 'keeps(1);', 'request(-15, false);', 'refresh(1, 2);', 'refresh(1, 0);', 'keeps(2);'
  ])
  assert.throws(() => sessionJunit([run()], 'main'))
})
