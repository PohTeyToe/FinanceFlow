import test from 'node:test'
import assert from 'node:assert/strict'
import { EXAMPLES, canMove, cancelledAt, crossing, everyOrder, readLocks, steps, story, tally } from '../src/locks.js'
import { checkLocks } from '../engine/locks.mjs'
import { powerFiles } from '../engine/power.mjs'
import { OPENING } from '../src/tape.js'

const play = code => crossing(readLocks(code))
const events = run => run.moments.slice(1).map(m => m.who+m.event).join(' ')
const saved = run => [run.end.saved.j, run.end.saved.s]

test('today the second payment waits in line and both pay', () => {
  const run = play(EXAMPLES['Taking turns'])
  assert.equal(events(run), 'jl sw jl jp sl sp')
  assert.deepEqual(run.moments[2].holder, { j:'j', s:null })
  assert.equal(run.moments[2].s.waits, 'j')
  assert.equal(run.moments[2].s.done, 0)
  // Sam's payment gets the lock and the new balance as soon as Jo's is saved.
  assert.deepEqual(run.moments[4].holder, { j:'s', s:null })
  assert.equal(run.moments[4].s.read.j, 44000)
  assert.deepEqual(saved(run), [48000, 52000])
  assert.deepEqual([run.end.j.ref, run.end.s.ref], [1, 2])
})

test('with its own account first, each holds what the other needs', () => {
  const stuck = play(EXAMPLES.Stuck)
  assert.equal(events(stuck), 'jl sl jw sd')
  assert.deepEqual([stuck.end.holder, stuck.end.j.waits, stuck.end.s.waits], [{ j:'j', s:'s' }, 's', 'j'])
  assert.ok(!canMove(stuck.end, 'j') && !canMove(stuck.end, 's'))
  // The one that closed the circle is cancelled, and the other one gets its lock.
  const run = play(EXAMPLES.Stuck+'b')
  assert.equal(events(run), 'jl sl jw sd sc')
  assert.deepEqual(run.end.holder, { j:'j', s:'j' })
  assert.deepEqual([run.end.j.done, run.end.j.waits, run.end.s.done], [2, null, 0])
  assert.deepEqual(saved(run), [OPENING, OPENING])
  // Paying again with the same key is a new payment, because nothing of the first one was saved.
  const again = play('o6000.4000,jsjsbjsss')
  assert.equal(events(again), 'jl sl jw sd sc jp sl sl sp')
  assert.deepEqual(saved(again), [48000, 52000])
  assert.ok(again.stuck && !again.wrong)
  assert.equal(events(play('o6000.4000,jssjb')), 'jl sl sw jd jc')
})

test('without locks a payment can vanish, or money can', () => {
  for (const [tape, balances, title] of [
    ['jsjsjs', [54000, 46000], 'Jo’s payment is gone.'], ['jjsssj', [44000, 56000], 'Sam’s payment is gone.'],
    ['jsssjj', [44000, 52000], '$40 is missing.'], ['jjsjss', [54000, 52000], '$60 from nowhere.'],
    ['jjjsss', [48000, 52000], 'Both paid. Lucky.']
  ]) {
    const run = play('n6000.4000,'+tape)
    assert.deepEqual(saved(run), balances, tape)
    assert.equal(story(run, 6).title, title)
    assert.ok(run.end.j.ref && run.end.s.ref, 'both have a receipt')
  }
})

test('every order: only today’s way never goes wrong', () => {
  for (const [jo, sam] of [[6000, 4000], [1, 1], [50000, 50000], [1, 50000], [12345, 1]]) {
    const all = order => everyOrder({ order, jo, sam })
    assert.equal(tally({ order:'t' }, all('t')), '6 ways it can go. None get stuck.')
    assert.equal(tally({ order:'o' }, all('o')), '8 ways it can go. 4 get stuck.')
    assert.equal(tally({ order:'n' }, all('n')), '20 ways it can go. 18 go wrong.')
    assert.ok(all('t').every(run => run.finished && !run.wrong))
    assert.ok(all('o').every(run => run.finished !== run.stuck && !run.wrong))
  }
})

test('any steps leave a state that adds up, and a link opens the same run', () => {
  const tapes = ['']
  for (let i = 0; i < tapes.length; i++) if (tapes[i].length < 8) for (const who of 'js') tapes.push(tapes[i]+who)
  assert.equal(tapes.length, 511)
  const short = tapes.filter(tape => tape.length < 5)
  for (const first of short.filter(tape => tape.length === 4)) for (const then of short) tapes.push(first+'b'+then)
  for (const tape of tapes) for (const order of 'ton') {
    const run = crossing({ order, jo:6000, sam:4000, tape }), code = run.path.split('/')[1]
    if (run.settings.tape) assert.deepEqual(play(code), run, code)
    // One letter per moment, so going back to a step cuts the letters there.
    assert.equal(run.settings.tape.length, run.moments.length - 1, code)
    // One cancelled payment at most. After that the other one has everything it needs.
    assert.ok(run.moments.filter(m => m.event === 'c').length <= 1, code)
    for (const [i, m] of run.moments.entries()) {
      if (order !== 'n') assert.equal(m.saved.j + m.saved.s, 2 * OPENING, code)
      else assert.deepEqual(m.holder, { j:null, s:null })
      if (i && m.event !== 'd' && !m.j.ref && !m.s.ref) assert.ok(canMove(m, 'j') || canMove(m, 's'), code)
      for (const who of 'js') {
        const p = m[who], account = p.waits
        assert.ok(p.done >= 0 && p.done <= 3 && (p.done === 3) === !!p.ref, code)
        if (account) assert.ok(m.holder[account] && m.holder[account] !== who, code)
      }
      const { title, reason } = story(run, i), text = title+' '+reason, other = m.who === 'j' ? 's' : 'j'
      const circle = m.event === 'w' && crossing({ order, jo:6000, sam:4000, tape:run.settings.tape.slice(0, i)+other }).end.event === 'd'
      assert.doesNotMatch(text, /undefined|null|NaN/, code)
      // No sentence claims something that didn't happen.
      for (const [claim, holds] of [
        [/ waits\.$/, m.event === 'w'], [/got stuck|Both wait/, m.j.waits && m.s.waits], [/gets an error/, m.event === 'c'],
        [/Nothing has been paid/, !m.j.ref && !m.s.ref], [/next it needs/, circle], [/until it saves/, !circle],
        [/Nothing stops/, !m[other]?.ref], [/already saved/, m[other]?.ref], [/still has to pay again/, m[other]?.done === 0 && cancelledAt(run, i, other)],
        [/Both paid/, m.j.ref && m.s.ref], [/goes on/, m[other]?.done > 0], [/is next/, m[other]?.done === 0 && !cancelledAt(run, i, other)],
        [/has both locks/, m.holder.j === m.who && m.holder.s === m.who], [/read both\./, m[m.who]?.done === 2],
        [/is missing|from nowhere/, m.saved.j + m.saved.s !== 2 * OPENING], [/payment is gone/, run.wrong && m.saved.j + m.saved.s === 2 * OPENING]
      ]) if (claim.test(title) || claim.test(reason)) assert.ok(holds, code+' at '+i+': '+text)
    }
  }
})

test('the three steps name what each payment does', () => {
  const settings = readLocks('o6000.4000')
  assert.deepEqual(steps(settings, 's'), ['Lock Sam’s account', 'Lock Jo’s account', 'Move $40 and save'])
  assert.deepEqual(steps({ ...settings, order:'t' }, 's'), ['Lock Jo’s account', 'Lock Sam’s account', 'Move $40 and save'])
  assert.deepEqual(steps({ ...settings, order:'n' }, 'j'), ['Read Jo’s balance', 'Read Sam’s balance', 'Move $60 and save'])
})

test('invalid links fall back to the first example', () => {
  for (const code of ['', 'x6000.4000', 't0.1', 't50001.1', 't1.50001', 't6000', 't6000.4000,', 't6000.4000,jx', 't6000.4000,jjjjjjjjj', 'o6000.4000,jsb', 'o6000.4000,jsjsbb'])
    assert.equal(play(code).path, 'locks/'+EXAMPLES['Taking turns'], code)
  const good = readLocks()
  for (const bad of [{ order:'x' }, { jo:0 }, { sam:null }, { tape:'x' }, { tape:'jsjsjsjsj' }]) assert.throws(() => crossing({ ...good, ...bad }))
})

test('the build stops when PostgreSQL or FinanceFlow would treat a waiting payment differently', () => {
  const files = powerFiles()
  checkLocks(files)
  const inCode = (path, from, to) => {
    assert.ok(files.code.some(file => file.path.endsWith(path) && file.text.includes(from)), from)
    return { ...files, code:files.code.map(file => file.path.endsWith(path) ? { ...file, text:file.text.replace(from, to) } : file) }
  }
  const handler = '/exception/GlobalExceptionHandler.java'
  for (const [i, changed] of [
    inCode('/service/TransactionService.java', '\n@Slf4j\n', '\n@Slf4j\n@Retryable\n'),
    inCode(handler, '    @ExceptionHandler(Exception.class)', '    @ExceptionHandler(CannotAcquireLockException.class)\n    void busy() {}\n\n    @ExceptionHandler(Exception.class)'),
    inCode(handler, 'HttpStatus.INTERNAL_SERVER_ERROR, "An unexpected error occurred"', 'HttpStatus.CONFLICT, "Try again"'),
    { ...files, settings:[...files.settings, { path:'application-x.yml', text:'jakarta.persistence.lock.timeout: 500' }] },
    { ...files, settings:[...files.settings, { path:'application-x.yml', text:'spring.transaction.default-timeout: 1s' }] },
    { ...files, compose:files.compose.replace('environment:', 'environment:\n      SPRING_TRANSACTION_DEFAULT_TIMEOUT: 1s') },
    { ...files, settings:[...files.settings, { path:'application-x.yml', text:'hikari.transaction-isolation: TRANSACTION_SERIALIZABLE' }] },
    { ...files, schema:files.schema+"\nALTER DATABASE financeflow SET deadlock_timeout = '10s';" }
  ].entries()) assert.throws(() => checkLocks(changed), /Review the Locks model/, 'change '+i)
  // The order of the locks is Power cut's to check.
  assert.throws(() => checkLocks({ ...files, service:files.service.replace('if (fromId.compareTo(toId) < 0)', 'if (true)') }), /Review the Power cut model/)
  checkLocks({ ...files, schema:files.schema+'\n-- no deadlock_timeout here' })
  checkLocks(inCode(handler, 'Unexpected error: ', 'Something broke; see the stack trace: '))
})
