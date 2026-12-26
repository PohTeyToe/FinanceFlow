import test from 'node:test'
import assert from 'node:assert/strict'
import { gatewayLimits } from '../engine/gateway.mjs'
import { gatewayFiles } from '../engine/gateway-files.mjs'
import limits from '../engine/target/gateway.json' with { type: 'json' }
import { EXAMPLES, LAST, MAX_TAPS, bands, breaker, clock, explain, frameAt, headline, readGateway, summary, timedOut } from '../src/gateway.js'
import { gatewayJunit } from '../src/gateway-export.js'
import { anyRun, dice, gatewayRuns } from './gateway-fixtures.mjs'

const run = code => timedOut(readGateway(code))
const told = r => r.taps.map(t => [clock(t.at), t.breaker, t.status, clock(t.replied), t.receipt?.status ?? null])
const files = gatewayFiles()

test('the limits and both messages come from FinanceFlow’s own files', () => {
  const { breakerStart, breakerEnd, fallbackStart, fallbackEnd, ...rest } = limits
  assert.deepEqual(rest, { timeout:10, wait:5, window:10, minimum:5, trial:3, rate:50,
    message:'Transaction service is temporarily unavailable', shown:'The bank didn\'t answer, so this transfer may already have gone through. You can safely press Confirm Transfer again: it won\'t be made twice.' })
  const yml = files.application.split('\n')
  assert.match(yml[breakerStart - 1], /transactionServiceCircuitBreaker:/)
  assert.match(yml[breakerEnd - 1], /failureRateThreshold: 50/)
  assert.match(files.fallback.split('\n')[fallbackStart - 1], /@RequestMapping\(value = "\/transaction"/)
  assert.equal(files.fallback.split('\n')[fallbackEnd - 1], '    }')
  assert.equal(files.profiles.length, 2)
})

test('the build stops when the gateway or the lock wait stops matching the model', () => {
  const edit = (name, from, to) => {
    const change = text => { assert.ok(text.includes(from), from); return text.replaceAll(from, to) }
    const value = files[name]
    return { ...files, [name]:Array.isArray(value) ? value.map(t => t.includes(from) ? change(t) : t) : change(value) }
  }
  assert.equal(gatewayLimits(edit('application', 'timeoutDuration: 10s', 'timeoutDuration: 8s # quicker')).timeout, 8)
  assert.equal(gatewayLimits(edit('application', 'minimumNumberOfCalls: 5', 'minimumNumberOfCalls: 4')).minimum, 4)
  const refuses = changed => assert.throws(() => gatewayLimits(changed), /gateway changed shape/)
  for (const [name, from, to] of [
    ['application', 'timeoutDuration: 10s', 'timeoutDuration: 500ms'],
    ['application', 'timeoutDuration: 10s', 'timeoutDuration: 40s'],
    ['application', 'waitDurationInOpenState: 5s', 'waitDurationInOpenState: 60s'],
    ['application', 'automaticTransitionFromOpenToHalfOpenEnabled: true', 'automaticTransitionFromOpenToHalfOpenEnabled: false'],
    ['application', '        slidingWindowSize: 10', '        slidingWindowType: TIME_BASED\n        slidingWindowSize: 10'],
    ['application', '    instances:', '    configs:\n      default:\n        slidingWindowSize: 3\n    instances:'],
    ['application', '                    fallbackUri: forward:/fallback/transaction', '                    fallbackUri: forward:/fallback/transaction\n                - name: Retry'],
    ['profiles', '                    fallbackUri: forward:/fallback/transaction', '                    fallbackUri: forward:/fallback/transaction\n                    statusCodes: 500'],
    ['fallback', 'Transaction service is temporarily unavailable', 'Payment may still go through" + "'],
    ['fallback', 'HttpStatus.SERVICE_UNAVAILABLE)', 'HttpStatus.ACCEPTED)'],
    ['page', 'if (gotNoAnswer(err)) {', 'if (gotNoAnswer(err) && offline) {'],
    ['page', 'if (lastSent.current?.form !== form) {', 'if (true) {'],
    ['page', 'idempotencyKey: lastSent.current.key', 'idempotencyKey: newKey()'],
    ['client', 'error.response.status >= 500', 'error.response.status === 500'],
    ['client', 'TIMEOUT_MS = 15_000', 'TIMEOUT_MS = 9_000'],
    ['transactions', '@Lock(LockModeType.PESSIMISTIC_WRITE)', '@QueryHints(@QueryHint(name = "jakarta.persistence.lock.timeout", value = "3000"))'],
    ['transactions', '    driver-class-name: org.postgresql.Driver', '    driver-class-name: org.postgresql.Driver\n    hikari:\n      maximum-pool-size: 2'],
    ['transactions', ':5432/financeflow', ':5432/financeflow?options=-c%20lock_timeout=2000'],
    ['application', '        failureRateThreshold: 50', '        failureRateThreshold: 50\n        ignoreExceptions:\n          - java.util.concurrent.TimeoutException'],
    ['profiles', '${TRANSACTION_SERVICE_URL:', '${ACCOUNT_SERVICE_URL:'],
    ['profiles', '${TRANSACTION_SERVICE_URL:http://transaction-service:', '${TRANSACTION_SERVICE_URL:http://account-service:'],
    ['application', 'Path=/api/auth/**', 'Path=/api/**'],
    ['application', '                - Path=/api/auth/**', '                - Method=POST'],
    ['application', '\nlogging:', '\nspring.cloud.circuitbreaker.resilience4j.enabled: false\nlogging:'],
    ['profiles', '  cloud:\n', '  cloud:\n    circuitbreaker:\n      resilience4j:\n        disable-time-limiter: true\n']
  ]) refuses(edit(name, from, to))
  refuses({ ...files, java:[...files.java, 'class Limits { CircuitBreakerConfig fast; }'] })
  refuses({ ...files, profiles:[...files.profiles, files.profiles[0]+'\nresilience4j:\n  timelimiter:\n'] })
  const spaced = gatewayLimits(edit('application', '        failureRateThreshold: 50', '\n        # half\n        failureRateThreshold: 50'))
  assert.match(edit('application', '        failureRateThreshold: 50', '\n        # half\n        failureRateThreshold: 50').application.split('\n')[spaced.breakerEnd - 1], /failureRateThreshold/)
  // Harmless edits pass.
  for (const [name, from, to] of [
    ['application', '                - name: CircuitBreaker\n                  args:', '                - name: CircuitBreaker\n\n                  args: # both'],
    ['transactions', '    driver-class-name: org.postgresql.Driver', '    driver-class-name: org.postgresql.Driver\n    hikari:\n      pool-name: payments'],
  ]) assert.doesNotThrow(() => gatewayLimits(edit(name, from, to)), to)
  assert.doesNotThrow(() => gatewayLimits({ ...files, profiles:[...files.profiles, 'logging:\n  level:\n    root: WARN\n'] }))
  assert.doesNotThrow(() => gatewayLimits({ ...files, java:[...files.java, '// CircuitBreakerConfig lives in application.yml'] }))
})

test('two identical errors before December 25, 2026, and only the first one paid', () => {
  const r = run(EXAMPLES['Before Dec 25'])
  assert.equal(r.path, 'gateway/_,12,4,0.11.16')
  assert.deepEqual(told(r), [
    ['0:00', 'closed', 'late', '0:10', 'paid'],
    ['0:11', 'open', 'refused', '0:11', null],
    ['0:16', 'testing', 'ok', '0:16', 'paid']
  ])
  assert.equal(headline(r), '2 errors. 2 payments.')
  assert.equal(summary(r), 'Jo taps Pay 3 times. Taps 1 and 2 get “Transaction service is temporarily unavailable.” Tap 1 paid anyway. Tap 2 never reached the bank, because the gateway had shut.')
  assert.deepEqual(bands(r), [{ state:'closed', from:0, to:10 }, { state:'open', from:10, to:15 }, { state:'testing', from:15, to:31 }])
  // At the error nothing has left Checking yet.
  assert.deepEqual([10, 12, 12.5, 16].map(t => frameAt(r, t).checking), [50000, 50000, 44000, 38000])
  assert.deepEqual(frameAt(r, 10).seen, [false, false, false, false, false])
  assert.match(explain(r, r.taps[0]), /gives up at 0:10, but the bank doesn’t\. At 0:12\.5 the transfer pays \$60\. Jo never sees that reply\.$/)
  assert.match(explain(r, r.taps[1]), /The gateway is shut for 5 seconds because too many payments timed out, other customers’ included\..*never sent\.$/)
  assert.match(explain(r, r.taps[2]), /Tap 1 already paid, so this is another \$60\.$/)
})

test('one key turns the later payment into a copy, as the app does today', () => {
  const r = run()
  assert.equal(r.path, 'gateway/'+EXAMPLES['Same words'])
  assert.equal(headline(r), '2 errors. 1 payment.')
  assert.equal(r.taps[2].receipt.status, 'repeat')
  assert.equal(r.taps[2].receipt.ref, r.taps[0].receipt.ref)
  assert.match(summary(r), /With one key, Jo paid once\.$/)
  // Even when two taps time out, the bank runs both and pays one.
  const both = run('A,20,0,0.2')
  assert.equal(headline(both), '2 errors. 1 payment.')
  assert.match(summary(both), /Tap 1 paid anyway\. Tap 2 reached the bank, where the retry key turned it into a copy\./)
  assert.match(explain(both, both.taps[1]), /finds the retry key already used and returns receipt #1, so nothing more is paid/)
})

test('other customers can close the gateway before Jo pays', () => {
  const r = run(EXAMPLES['Never sent'])
  assert.deepEqual(told(r).map(t => t[2]), ['refused','refused','ok'])
  assert.equal(headline(r), '2 errors. 1 payment.')
  assert.equal(summary(r), 'Jo taps Pay 3 times. Taps 1 and 2 get “Transaction service is temporarily unavailable.” They never reached the bank, because the gateway had shut. With one key, Jo paid once.')
  const slow = run(EXAMPLES['Slow bank'])
  assert.deepEqual(told(slow).map(t => t.slice(1)), [['closed','late','0:10','paid'], ['closed','ok','0:12.5','repeat']])
  assert.equal(headline(slow), '1 error. 1 payment.')
  // Four slow calls are one short of the minimum.
  assert.equal(run('_,12,4,11').errors, 0)
  assert.equal(run('_,12,5,11').errors, 1)
})

test('the breaker tests the bank with three calls and opens again if they time out', () => {
  // Jo's tap at 0:18 is the fourth, one more than the test allows.
  const r = run('_,20,5,15.16.17.18')
  assert.deepEqual(r.taps.map(t => [t.breaker, t.status]), [['testing','ok'], ['testing','ok'], ['testing','ok'], ['testing','refused']])
  assert.match(explain(r, r.taps[3]), /only lets a few payments through to test the bank, and every place is taken/)
  assert.deepEqual([15, 16, 17].map(t => frameAt(r, t).left), [2, 1, 0])
  assert.equal(frameAt(r, 20.5).breaker, 'closed')
  const again = run('_,29,5,15.16.17')
  assert.equal(frameAt(again, 27).breaker, 'open')
  assert.equal(again.payments, 3)
  const shut = run('_,29,5,15.16.17.28')
  assert.match(explain(shut, shut.taps[3]), /The gateway is shut for 5 seconds because more payments timed out while it tested the bank\./)
  // Payments sent before the first shutdown can time out during the test, with no test payment sent.
  const before = run('_,29,5,6.7.8.19')
  assert.deepEqual(before.taps.map(t => [t.breaker, t.status]), [['closed','late'], ['closed','late'], ['closed','late'], ['open','refused']])
  assert.match(explain(before, before.taps[3]), /The gateway is shut for 5 seconds because more payments timed out while it tested the bank\./)
  // A good answer can be the fifth call and shut it, long after the last timeout.
  const good = run('_,29,2,6.27.29.30')
  assert.deepEqual(good.taps.map(t => [t.breaker, t.status]), [['closed','late'], ['closed','ok'], ['closed','ok'], ['open','refused']])
  assert.match(explain(good, good.taps[3]), /because too many payments timed out, other customers’ included\./)
  // A call that times out hands its place in the test back.
  assert.deepEqual([24, 25, 26].map(t => frameAt(again, t).left), [0, 1, 2])
  // Opening again keeps the test's window of three, so a late answer pushes an old one out.
  const { seen, size } = frameAt(run('_,29,5,15.16.17.25'), 29.5)
  assert.deepEqual([seen, size], [[false, false, true], 3])
  // A time limit that runs out as the breaker starts testing counts while it's still open.
  const tied = run('_,20,4,0.5.16.17')
  assert.deepEqual(tied.taps.map(t => !!t.tied), [false, true, false, false])
  assert.deepEqual(frameAt(tied, 15).seen, [])
})

test('a mostly healthy window stays closed', () => {
  const gate = breaker(limits)
  for (const ok of [true, true, true, false, false]) gate.record(ok)
  assert.equal(gate.state, 'closed')
  gate.record(false)
  assert.equal(gate.state, 'open')
  assert.equal(gate.allow(), false)
  gate.test()
  assert.deepEqual([gate.allow(), gate.allow(), gate.allow(), gate.allow()], [true, true, true, false])
})

test('any run keeps the replies, the ledger and the link consistent', () => {
  const roll = dice(12)
  for (let i = 0; i < 1500; i++) {
    const r = anyRun(roll), code = r.path.slice('gateway/'.length)
    assert.deepEqual(readGateway(code), r.settings)
    const sent = r.taps.filter(t => t.sent)
    assert.equal(r.payments, r.settings.key === 'A' ? Math.min(1, sent.length) : sent.length, code)
    assert.equal(r.frames.at(-1).checking, 50000 - 6000 * r.payments)
    for (const tap of r.taps) {
      assert.ok(tap.replied - tap.at <= limits.timeout && tap.replied >= tap.at)
      assert.equal(tap.status === 'late', tap.sent && tap.settled - tap.at > limits.timeout)
      assert.equal(tap.sent, tap.status !== 'refused')
      assert.ok(!/undefined|null|NaN/.test(explain(r, tap)+summary(r)+headline(r)), code)
    }
  }
})

test('invalid links fall back to the example', () => {
  for (const code of ['', '_', '_,12,4', 'B,12,4,0', '_,30,4,0', '_,12,6,0', '_,12,4,31', '_,12,4,5.5', '_,12,4,6.5', '_,12,4,', '_,12,4,0.1.2.3.4']) {
    assert.deepEqual(readGateway(code), readGateway(), code)
  }
  assert.equal(readGateway('A,0,0,'+LAST).taps[0], LAST)
  assert.throws(() => timedOut({ key:'A', lock:1, others:0, taps:Array.from({ length:MAX_TAPS + 1 }, (_, i) => i) }))
})

test('the generated test sends the same taps and expects the same replies', () => {
  const body = gatewayJunit([run(EXAMPLES['Before Dec 25']), run('_,20,4,0.5.16.17')], 'a'.repeat(40))
  assert.match(body, /RUNS = 2;/)
  assert.match(body, /UNAVAILABLE = "Transaction service is temporarily unavailable";/)
  assert.match(body, /replay\(null, 12\.5, 4, 2, "HALF_OPEN",\n +late\(0, "CLOSED", 12\.5\), \/\/ paid at 0:12\.5\n +refused\(11, "OPEN"\), \/\/ never sent\n +answered\(16, "HALF_OPEN", 16\)\); \/\/ paid at 0:16\n/)
  assert.match(body, /late\(5, "CLOSED", 20\.5\)\.early\(\),/)
  assert.throws(() => gatewayJunit([run()], 'main'))
  // The suite covers every kind of reply and a breaker that recovers.
  assert.deepEqual([...new Set(gatewayRuns.flatMap(r => r.taps.map(t => t.breaker+' '+t.status)))].sort(),
    ['closed late','closed ok','open refused','testing late','testing ok','testing refused'])
  assert.ok(gatewayRuns.some(r => bands(r).map(b => b.state).join() === 'closed,open,testing,closed'))
})
