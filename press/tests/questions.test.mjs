import test from 'node:test'
import assert from 'node:assert/strict'
import { questions } from '../src/questions.js'
import { shelf } from '../src/shelf.js'
import { dollars } from '../src/tape.js'
import { powerCuts, readPower } from '../src/power.js'
import { crossing, everyOrder, readLocks, steps } from '../src/locks.js'
import { everyBuild, readParts, tapPay } from '../src/parts.js'
import { readTester, testBank } from '../src/tester.js'
import { pressAgain, readAgain } from '../src/again.js'
import { compareOperations, readComparison } from '../src/compare.js'
import { checkReceipt, readReceipts } from '../src/receipts.js'
import { readWallets, twoWallets } from '../src/wallets.js'
import { TIMEOUT, paid, readGateway, timedOut } from '../src/gateway.js'
import { clock as offerClock, readOffers, trackOffers } from '../src/offers.js'
import { PAYMENTS, readFib, tellFib } from '../src/fib.js'
import { readSession, trackSession } from '../src/session.js'
import { MONTHS, readMonths, time, trackMonths } from '../src/months.js'
import { readSpending, trackSpending } from '../src/spending.js'
import { compare, readRetry } from '../src/retry.js'
import { closeAccount, readClosed } from '../src/closed.js'
import { readPages, readStatement } from '../src/pages.js'
import { NAMES, cachedTotal, readCache } from '../src/cache.js'

const yes = value => value ? 'Yes' : 'No'
// The answer each question has, read from the run it opens. Every claim in its text is checked on the way.
const settled = {
  power(code) {
    const run = powerCuts(readPower(code)), [first] = run.tries
    assert.equal(first.lines.filter(l => l.write && l.state === 'lost').length, 4)
    return { path:run.path, answer:yes(first.after.cafe) }
  },
  locks(code) {
    const run = crossing(readLocks(code)), { settings, moments } = run
    // Both go for Jo's account first, and the other one waits in this run.
    assert.deepEqual(['j','s'].map(who => steps(settings, who).slice(0, 2)), [['Lock Jo’s account','Lock Sam’s account'], ['Lock Jo’s account','Lock Sam’s account']])
    assert.ok(run.finished && moments.some(m => m.event === 'w'))
    // Not just in this run. In no order do they get stuck.
    return { path:run.path, answer:yes(everyOrder(settings).some(other => other.stuck)) }
  },
  parts(code) {
    const run = tapPay(readParts(code)), { out, together } = run.settings
    // The line and the database's rule are the two that are out, and both taps come at once.
    assert.deepEqual([out, together, run.payments], ['lk', true, 2])
    // Not just in this run. No bank with one part out pays twice, and not every bank with two out does.
    const twice = everyBuild(6000).filter(other => other.payments > 1).map(other => other.settings.out)
    assert.ok(!twice.includes('lr') && everyBuild(6000).some(other => other.settings.out === 'lr'))
    return { path:run.path, answer:[,'One','Two','Three'][Math.min(...twice.map(gone => gone.length))] }
  },
  tester(code) {
    const run = testBank(readTester(code).out), [again, race] = run.checks
    assert.deepEqual([again.letter, again.moved], ['k', 1])
    // All five at once, and not the later try.
    assert.deepEqual(race.events.map(e => e.status), ['paid','paid','paid','paid','paid','repeat'])
    return { path:run.path, answer:yes(race.moved > 1) }
  },
  again(code) {
    const run = pressAgain(readAgain(code)), lost = run.lanes.find(lane => lane.world === 'lost')
    // The bank did the first one and Jo only heard about the second.
    assert.deepEqual(lost.steps.map(step => [step.status, step.heard]), [['opened', false], ['opened', true]])
    assert.ok(lost.end.accounts.every(account => account.cents === 10000))
    return { path:run.path, answer:[,'One','Two'][lost.end.accounts.length] }
  },
  compare(code) {
    const runs = compareOperations(readComparison(code)), names = { transfer:'Transfer', withdraw:'Withdrawal', deposit:'Deposit' }
    for (const { events } of runs) assert.deepEqual(events.map(e => e.key), ['A','A'])
    return { path:runs[0].path, answer:runs.filter(r => r.events.filter(e => e.status === 'paid').length > 1).map(r => names[r.operation]).join() || 'None' }
  },
  receipts(code) {
    const run = checkReceipt(readReceipts(code)), [first, second, copy] = run.events
    assert.deepEqual([first.amount, second.amount, copy.status, copy.ref], [6000, 40000, 'repeat', first.ref])
    assert.deepEqual([first.wallet, copy.wallet], [44000, 4000])
    return { path:run.path, answer:yes(copy.wallet >= first.wallet) }
  },
  wallets(code) {
    const run = twoWallets(readWallets(code)), [first, money, retry] = run.events
    assert.deepEqual([first.status, first.amount, money.from, money.amount, retry.key], ['short', 6000, 'Sam', 12000, first.key])
    return { path:run.path, answer:yes(run.paid) }
  },
  gateway(code) {
    const run = timedOut(readGateway(code)), [first] = run.calls
    assert.deepEqual([first.at, first.replied, TIMEOUT], [0, 10, 10])
    assert.notEqual(first.status, 'ok')
    assert.equal(first.settled - first.replied, 2.5)
    assert.ok(run.calls.some(call => call.asks && call.status === 'ok' && call.receipt.ref === first.receipt.ref))
    return { path:run.path, answer:yes(paid(first)) }
  },
  fib(code) {
    const run = tellFib(readFib(code)), [line] = run.reads
    assert.deepEqual([line.place, line.cents, line.receipt, PAYMENTS.c.cents], ['c', 1600, 'Cafe', 6000])
    // Caught would mean sent back, taken out or marked as wrong.
    return { path:run.path, answer:yes(run.sentBack || line.removed || run.notes.some(note => note.decision === 'BLOCKED')) }
  },
  confirm(code) {
    const run = trackOffers(readOffers(code)), [, said, no] = run.steps
    assert.deepEqual([said.op, said.answer, no.op], ['y', 'x', 'n'])
    assert.deepEqual([said, no].map(s => offerClock(s.at)), ['12:01', '12:02'])
    return { path:run.path, answer:yes(no.payments) }
  },
  session(code) {
    const run = trackSession(readSession(code))
    assert.deepEqual(run.steps.map(s => s.status).slice(0, 3), ['in', 'lost', 'refused'])
    assert.ok(run.steps[1].kept !== run.steps[1].held.token)
    return { path:run.path, answer:yes(run.steps.slice(2).find(s => s.status !== 'refused').act === 'i') }
  },
  month(code) {
    const run = trackMonths(readMonths(code)), [payment] = run.payments
    assert.deepEqual([run.city, time(payment.slot), MONTHS[payment.jo]], ['Toronto', '8:00 PM', 'December'])
    assert.equal(run.summary.spending, payment.amount)
    assert.equal(time(run.flip), '7:00 PM')
    return { path:run.path, answer:MONTHS[run.summary.month] }
  },
  spending(code) {
    const run = trackSpending(readSpending(...code.split('/')))
    assert.deepEqual([50000 - run.wallet, run.savings], [46000, 40000])
    assert.equal(run.events[2].status, 'repeat')
    return { path:run.path, answer:dollars(run.spent) }
  },
  retry(code) {
    const [first, retry] = readRetry(code), run = compare(first, retry)
    assert.deepEqual([first.note, retry.note, retry.key], ['Lunch', 'Dinner', first.key])
    return { path:run.path, answer:run.events[1].receiptNote }
  },
  closed(code) {
    const run = closeAccount(readClosed(code))
    assert.ok(run.closed)
    return { path:run.path, answer:yes(run.retry.ref === run.first.ref && run.retry.status === 'repeat') }
  },
  pages(code) {
    const run = readStatement(readPages(code))
    assert.equal(run.paid, 2)
    assert.deepEqual(run.again.map(row => row.note), ['Books'])
    assert.ok(run.missed.includes(run.retry))
    return { path:run.path, answer:['Never','Once','Twice'][run.seen] }
  },
  cache(code) {
    const run = cachedTotal(readCache(code)), [look, pay, again] = run.steps
    assert.deepEqual([look.name, pay.name, again.name, pay.amount], ['look1', 'pay', 'look2', 6000])
    assert.equal(again.at - pay.at, 1) // half a minute
    assert.deepEqual([look.shown.total, again.live.total], [50000, 44000])
    return { path:run.path, answer:dollars(again.shown.total) }
  }
}

test('every question has the answer its run gives', () => {
  assert.deepEqual(Object.keys(settled).sort(), Object.keys(questions).sort())
  for (const view of Object.keys(shelf)) assert.ok(questions[view], view)
  for (const [view, { right, run, answers }] of Object.entries(questions)) {
    const { path, answer } = settled[view](run)
    assert.equal(answer, right, view)
    assert.ok(answers.includes(right), view)
    // The code is the run's own, so the link in the address bar stays the same once it opens.
    assert.equal(path, view+'/'+run)
  }
})

test('a question fits on one screen and gets a short answer', () => {
  for (const [view, { ask, set, answers, so, why }] of Object.entries(questions)) {
    assert.ok(so.split(' ').length <= 7 && why.split(' ').length <= 26, view)
    const words = [ask, set, ...answers].join(' ').split(/\s+/).length
    assert.ok(words <= 40, view+' has '+words)
  }
})
