import test from 'node:test'
import assert from 'node:assert/strict'
import { gatewayLimits } from '../engine/gateway.mjs'
import { gatewayFiles } from '../engine/gateway-files.mjs'
import limits from '../engine/target/gateway.json' with { type: 'json' }
import { EXAMPLES, LAST, MAX_TAPS, SAYS, bands, breaker, clock, explain, frameAt, headline, idle, readGateway, summary, timedOut } from '../src/gateway.js'
import { gatewayJunit } from '../src/gateway-export.js'
import { anyRun, dice, gatewayRuns } from './gateway-fixtures.mjs'

const run = code => timedOut(readGateway(code))
const told = r => r.calls.map(c => [clock(c.at), c.breaker, c.status, clock(c.replied), c.receipt?.status ?? null])
const phone = r => r.shows.map(show => clock(show.at)+' '+show.state)
const files = gatewayFiles()

test('the limits and every message come from FinanceFlow’s own files', () => {
  const { breakerStart, breakerEnd, fallbackStart, fallbackEnd, appStart, appEnd, ...rest } = limits
  assert.deepEqual(rest, { timeout:10, wait:5, window:10, minimum:5, trial:3, rate:50,
    message:'Transaction service is temporarily unavailable', says:{
      waiting:'Waiting for the bank to confirm your %s.', silent:'We can’t reach the bank to check your %s.',
      made:'Your %s went through.', cancelled:'Your %s wasn’t made. No money moved.' } })
  assert.equal(SAYS.silent, 'We can’t reach the bank to check your $60.00 transfer.')
  const yml = files.application.split('\n')
  assert.match(yml[breakerStart - 1], /transactionServiceCircuitBreaker:/)
  assert.match(yml[breakerEnd - 1], /failureRateThreshold: 50/)
  assert.match(files.fallback.split('\n')[fallbackStart - 1], /@RequestMapping\(value = "\/transaction"/)
  assert.equal(files.fallback.split('\n')[fallbackEnd - 1], '    }')
  assert.equal(files.profiles.length, 2)
  const app = files.payments.split('\n')
  assert.match(app[appStart - 1], /^export function transact\(/)
  assert.equal(app[appEnd - 1], '}')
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
    // A payment goes out once. After that the app only asks.
    ['payments', 'if (!pending.length && submission', 'if (submission'],
    ['payments', 'submission && clicked === withdrawals', 'submission'],
    ['payments', 'const clicked = withdrawals;', 'const clicked = 0;'],
    ['payments', 'if (!decision && stillSignedIn()) decision = await ask(sent);', ''],
    ['payments', 'if (!decision && stillSignedIn()) decision = await ask(sent);', 'if (!decision && stillSignedIn()) decision = await ask(sent, original);'],
    ['payments', 'if (!decision && stillSignedIn()) decision = await ask(sent);', 'if (!decision && stillSignedIn()) decision = await ask(sent);\n      if (!decision) decision = await ask(sent);'],
    ['client', 'function signOut() {', 'api.interceptors.response.use(undefined, (error) => api(error.config));\nfunction signOut() {'],
    ['payments', "(original ? action : 'settle')", 'action'],
    ['payments', "headers: { 'Idempotency-Key': key }", "headers: { 'Idempotency-Key': newKey() }"],
    ['payments', "receipt.status === 'COMPLETED'", 'receipt.status'],
    ['payments', '\n      && receipt.amount === amount', ''],
    ['payments', "=== 'REFUSED'", "!== 'UNKNOWN'"],
    ['payments', '  return exclusive(async () => {', '  setTimeout(() => transact(userId, publish), 1000);\n  return exclusive(async () => {'],
    ['notice', 'if (sent || queued) return;', 'if (queued) return;'],
    ['notice', "window.addEventListener('focus', check);", ''],
    ['notice', "We can’t reach the bank to check your", 'Try again to finish your'],
    ['notice', "window.addEventListener('offline', offline);", "window.addEventListener('offline', offline);\n    setInterval(check, 5000);"],
    ['notice', '    check();\n', '    check();\n    window.setTimeout(check, 5000);\n'],
    ['page', 'if (!pending) return <TransferForm', 'if (true) return <TransferForm'],
    ['client', 'error.response?.status !== 401', 'error.response?.status < 401'],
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
  // The bank has to answer a question from its records, and only once per key.
  refuses(edit('transactions', 'Cancelled before it was made', 'Not found'))
  refuses(edit('transactions', 'pg_advisory_xact_lock', 'pg_try_advisory_xact_lock'))
  const lock = 'transactionRepository.lockRequest(Long.parseUnsignedLong(scopedKey, 0, 16, 16));', find = 'var receipt = transactionRepository.findByIdempotencyKey(scopedKey);'
  refuses(edit('transactions', lock, ''))
  refuses(edit('transactions', '        return lockAndFindDecision(request, scopedKey)\n                .orElseThrow', '        lockAndCheck(request, userId);\n        return lockAndFindDecision(request, scopedKey)\n                .orElseThrow'))
  refuses(edit('transactions', lock+'\n        '+find, find+'\n        '+lock))
  refuses(edit('transactions', '            var result = lockAndFindDecision(request, scopedKey);', '            lockAndCheck(request, userId);\n            var result = lockAndFindDecision(request, scopedKey);'))
  refuses(edit('transactions', '@Valid @RequestBody DepositRequest request,\n            @RequestHeader(value = "Idempotency-Key"', '@Valid @RequestBody DepositRequest request,\n            @RequestHeader(value = "X-Retry-Key"'))
  for (const name of ['deposit', 'withdraw', 'transfer']) refuses(edit('transactions', 'transactionService.'+name+'(request, user.userId(), idempotencyKey)', 'transactionService.'+name+'(request, user.userId())'))
  // Harmless edits pass.
  for (const [name, from, to] of [
    ['application', '                - name: CircuitBreaker\n                  args:', '                - name: CircuitBreaker\n\n                  args: # both'],
    ['transactions', '    driver-class-name: org.postgresql.Driver', '    driver-class-name: org.postgresql.Driver\n    hikari:\n      pool-name: payments'],
  ]) assert.doesNotThrow(() => gatewayLimits(edit(name, from, to)), to)
  assert.doesNotThrow(() => gatewayLimits({ ...files, profiles:[...files.profiles, 'logging:\n  level:\n    root: WARN\n'] }))
  assert.doesNotThrow(() => gatewayLimits({ ...files, java:[...files.java, '// CircuitBreakerConfig lives in application.yml'] }))
})

test('two identical errors before December 25, 2026, and only the first one paid', () => {
  const r = run(EXAMPLES['Paid twice'])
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
  assert.match(explain(r, r.calls[0]), /gives up at 0:10, but the bank doesn’t\. At 0:12\.5 the transfer pays \$60\. Jo never sees that reply\.$/)
  assert.match(explain(r, r.calls[1]), /The gateway is shut for 5 seconds because too many calls timed out, other customers’ included\..*never sent\.$/)
  assert.match(explain(r, r.calls[2]), /Tap 1 already paid, so this is another \$60\.$/)
})

test('today’s app sends a payment once and then only asks', () => {
  const r = run()
  assert.equal(r.path, 'gateway/'+EXAMPLES['Same words'])
  assert.deepEqual(r.calls.map(c => [c.number, !!c.asks, !!c.auto, c.key]), [[1,false,false,'A'], [1,true,true,'A'], [2,true,false,'A'], [3,true,false,'A']])
  assert.deepEqual(told(r), [
    ['0:00', 'closed', 'late', '0:10', 'paid'],
    ['0:10', 'open', 'refused', '0:10', null],
    ['0:11', 'open', 'refused', '0:11', null],
    ['0:16', 'testing', 'ok', '0:16', 'repeat']
  ])
  assert.deepEqual(phone(r), ['0:00 ready', '0:00 waiting', '0:10 silent', '0:11 checking', '0:11 silent', '0:16 checking', '0:16 made'])
  assert.equal(headline(r), '1 payment. Jo knows.')
  assert.equal(summary(r), 'The gateway gives up on Jo’s payment, but the bank still makes it. The app asks what happened and gets the receipt.')
  assert.match(explain(r, r.calls[1]), /by itself.*never reaches the bank\. The app shows a Check now button\.$/)
  assert.match(explain(r, r.calls[3]), /^Jo taps Check now at 0:16\. The bank finds the payment and returns receipt #1\. Asking never moves money\.$/)
})

test('a question waits for the payment it asks about, and Jo can’t send a second one meanwhile', () => {
  const slow = run(EXAMPLES['Slow bank'])
  assert.deepEqual(told(slow).map(t => t.slice(1)), [['closed','late','0:10','paid'], ['closed','ok','0:12.5','repeat']])
  assert.match(explain(slow, slow.calls[1]), /The question waits until the payment is done at 0:12\.5\./)
  const busy = run('Q,29,2,0.2')
  assert.deepEqual(told(busy).map(t => t[2]), ['late','late'])
  assert.equal(headline(busy), '1 payment. Jo can’t tell.')
  assert.match(summary(busy), /Until one does, Jo can’t pay again by mistake\.$/)
  assert.equal(busy.taps[1].idle, 'waiting')
  assert.match(idle(busy.taps[1]), /no Pay button\. Nothing is sent\.$/)
  // Once the app says it went through, the extra taps do nothing.
  assert.deepEqual(run('Q,3,5,0.5.9').taps.map(tap => tap.idle), [undefined,'made','made'])
})

test('a payment that never arrived is cancelled, and only then can Jo pay again', () => {
  const r = run(EXAMPLES['Never sent'])
  assert.deepEqual(r.calls.map(c => [c.key, !!c.asks, c.status, c.receipt?.status ?? null]), [
    ['A',false,'refused',null], ['A',true,'refused',null], ['A',true,'ok','cancelled'], ['B',false,'late','paid'], ['B',true,'ok','repeat']])
  assert.deepEqual(phone(r).slice(2), ['0:11 silent', '0:16 checking', '0:16 cancelled', '0:17 waiting', '0:29.5 made'])
  assert.equal(headline(r), '1 payment. Jo knows.')
  assert.match(explain(r, r.calls[2]), /writes down a cancellation\. No money moves, and if the payment still turns up late, the bank refuses it\.$/)
})

test('the first fix sent the same key again, so the later tap got a copy', () => {
  const r = run('A,12,4,0.11.16')
  assert.equal(headline(r), '2 errors. 1 payment.')
  assert.equal(r.calls[2].receipt.status, 'repeat')
  assert.equal(r.calls[2].receipt.ref, r.calls[0].receipt.ref)
  assert.match(summary(r), /With one key, Jo paid once\.$/)
  // Even when two taps time out, the bank runs both and pays one.
  const both = run('A,20,0,0.2')
  assert.equal(headline(both), '2 errors. 1 payment.')
  assert.match(summary(both), /Tap 1 paid anyway\. Tap 2 reached the bank, where the retry key turned it into a copy\./)
  assert.match(explain(both, both.calls[1]), /waits for the first one with key A/)
  assert.match(explain(both, both.calls[1]), /finds the retry key already used and returns receipt #1, so nothing more is paid/)
  assert.equal(summary(run('A,29,5,11.12')), 'Jo taps Pay 2 times. Taps 1 and 2 get “Transaction service is temporarily unavailable.” They never reached the bank, because the gateway had shut.')
})

test('other customers can close the gateway before Jo pays', () => {
  // Four slow calls are one short of the minimum.
  assert.equal(run('_,12,4,11').errors, 0)
  assert.equal(run('_,12,5,11').errors, 1)
})

test('the breaker tests the bank with three calls and opens again if they time out', () => {
  // Jo's tap at 0:18 is the fourth, one more than the test allows.
  const r = run('_,20,5,15.16.17.18')
  assert.deepEqual(r.calls.map(t => [t.breaker, t.status]), [['testing','ok'], ['testing','ok'], ['testing','ok'], ['testing','refused']])
  assert.match(explain(r, r.calls[3]), /only lets a few calls through to test the bank, and every place is taken/)
  assert.deepEqual([15, 16, 17].map(t => frameAt(r, t).left), [2, 1, 0])
  assert.equal(frameAt(r, 20.5).breaker, 'closed')
  const again = run('_,29,5,15.16.17')
  assert.equal(frameAt(again, 27).breaker, 'open')
  assert.equal(again.payments, 3)
  const shut = run('_,29,5,15.16.17.28')
  assert.match(explain(shut, shut.calls[3]), /The gateway is shut for 5 seconds because more calls timed out while it tested the bank\./)
  // Payments sent before the first shutdown can time out during the test, with no test payment sent.
  const before = run('_,29,5,6.7.8.19')
  assert.deepEqual(before.calls.map(t => [t.breaker, t.status]), [['closed','late'], ['closed','late'], ['closed','late'], ['open','refused']])
  assert.match(explain(before, before.calls[3]), /The gateway is shut for 5 seconds because more calls timed out while it tested the bank\./)
  // A good answer can be the fifth call and shut it, long after the last timeout.
  const good = run('_,29,2,6.27.29.30')
  assert.deepEqual(good.calls.map(t => [t.breaker, t.status]), [['closed','late'], ['closed','ok'], ['closed','ok'], ['open','refused']])
  assert.match(explain(good, good.calls[3]), /because too many calls timed out, other customers’ included\./)
  // A call that times out hands its place in the test back.
  assert.deepEqual([24, 25, 26].map(t => frameAt(again, t).left), [0, 1, 2])
  // Opening again keeps the test's window of three, so a late answer pushes an old one out.
  const { seen, size } = frameAt(run('_,29,5,15.16.17.25'), 29.5)
  assert.deepEqual([seen, size], [[false, false, true], 3])
  // A time limit that runs out as the breaker starts testing counts while it's still open.
  const tied = run('_,20,4,0.5.16.17')
  assert.deepEqual(tied.calls.map(t => !!t.tied), [false, true, false, false])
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
    const r = anyRun(roll), code = r.path.slice('gateway/'.length), { key } = r.settings
    assert.deepEqual(readGateway(code), r.settings)
    const pays = r.calls.filter(c => !c.asks), sent = pays.filter(c => c.sent)
    assert.equal(r.payments, key === '_' ? sent.length : key === 'A' ? Math.min(1, sent.length) : new Set(sent.map(c => c.key)).size, code)
    assert.equal(r.frames.at(-1).checking, 50000 - 6000 * r.payments)
    if (key === 'Q') {
      // Every payment has its own key and goes out once. The next one waits for a cancellation.
      assert.equal(new Set(pays.map(c => c.key)).size, pays.length)
      assert.ok(r.payments <= 1, code)
      for (const pay of pays.slice(0, -1)) assert.ok(!pay.sent && r.calls.some(c => c.payment === pay && c.receipt?.status === 'cancelled'), code)
      assert.equal(headline(r).endsWith('Jo knows.'), r.shows.at(-1).state !== 'silent', code)
    } else assert.ok(r.calls.length === r.taps.length && !r.calls.some(c => c.asks))
    for (const tap of r.taps) assert.ok(tap.idle ? idle(tap) : tap.call.at === tap.at, code)
    for (const call of r.calls) {
      assert.ok(call.replied - call.at <= limits.timeout && call.replied >= call.at)
      assert.equal(call.status === 'late', call.sent && call.settled - call.at > limits.timeout)
      assert.equal(call.sent, call.status !== 'refused')
      assert.ok(!/undefined|null|NaN/.test(explain(r, call)+summary(r)+headline(r)), code)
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

test('the generated test sends the same calls and expects the same replies', () => {
  const body = gatewayJunit([run(EXAMPLES['Paid twice']), run('_,20,4,0.5.16.17'), run(EXAMPLES['Never sent'])], 'a'.repeat(40))
  assert.match(body, /RUNS = 3;/)
  assert.match(body, /UNAVAILABLE = "Transaction service is temporarily unavailable";/)
  assert.match(body, /replay\(12\.5, 4, 2, "HALF_OPEN",\n +pay\(null, 0, "CLOSED", 503, 10, 12\.5, 1\), \/\/ paid at 0:12\.5\n +pay\(null, 11, "OPEN", 503, 11, -1, 0\), \/\/ never sent\n +pay\(null, 16, "HALF_OPEN", 201, 16, 16, 3\)\); \/\/ paid at 0:16\n/)
  assert.match(body, /pay\(null, 5, "CLOSED", 503, 15, 20\.5, 2\)\.early\(\),/)
  assert.match(body, /asks\("A", 11, "OPEN", 503, 11, -1, 0\), \/\/ never sent\n +check\("A", 16, "HALF_OPEN", 400, 16, 16, 0\), \/\/ cancelled\n +pay\("B", 17, .+\n +asks\("B", 27, "HALF_OPEN", 201, 29\.5, 29\.5, 4\)\)/)
  assert.throws(() => gatewayJunit([run()], 'main'))
  // The suite covers every kind of reply, every answer to a question and a breaker that recovers.
  assert.deepEqual([...new Set(gatewayRuns.flatMap(r => r.calls.map(c => c.breaker+' '+c.status)))].sort(),
    ['closed late','closed ok','open refused','testing late','testing ok','testing refused'])
  assert.deepEqual([...new Set(gatewayRuns.flatMap(r => r.calls.filter(c => c.asks).map(c => c.receipt?.status ?? c.status)))].sort(), ['cancelled','refused','repeat'])
  assert.ok(gatewayRuns.some(r => bands(r).map(b => b.state).join() === 'closed,open,testing,closed'))
})
