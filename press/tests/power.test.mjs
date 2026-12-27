import test from 'node:test'
import assert from 'node:assert/strict'
import { EXAMPLES, MAX_CUTS, explain, headline, label, powerCuts, readPower, story } from '../src/power.js'
import { checkPower, powerFiles } from '../engine/power.mjs'
import { OPENING } from '../src/tape.js'

const play = code => powerCuts(readPower(code))
const end = run => [run.end.jo, run.end.cafe, run.end.out, run.end.in]

test('a cut before the save leaves nothing and a retry pays once', () => {
  const run = play('tA6000,5'), [first, second] = run.tries
  assert.deepEqual(first.lines.map(l => l.id), ['tap','look','out','in','jo','cafe','save','reply'])
  assert.deepEqual(first.lines.map(l => l.state), ['done','done','lost','lost','lost','lost','never','never'])
  assert.deepEqual(first.after, { jo:50000, cafe:0, out:0, in:0 })
  assert.equal(second.status, 'paid')
  assert.deepEqual(end(run), [44000, 6000, 1, 1])
  assert.equal(headline(run), 'Jo paid once.')
  assert.deepEqual(story(run, first), { title:'Not paid. No answer.', reason:'All four lines are gone. They were never saved. Should Jo try again?' })
  assert.equal(story(run, second).title, 'Jo paid once.')
})

test('a cut after the save keeps the payment, and only the key stops a second one', () => {
  const same = play('tA6000,6')
  assert.deepEqual(same.tries.map(t => t.status), ['paid','repeat'])
  assert.deepEqual(end(same), [44000, 6000, 1, 1])
  assert.equal(same.tries[1].ref, 1)
  const none = play('t_6000,6')
  assert.deepEqual(end(none), [38000, 12000, 2, 2])
  assert.equal(headline(none), 'Jo paid twice.')
  assert.equal(headline(play('t_6000,666')), 'Jo paid four times.')
})

test('saving line by line can lose money, and the key then hides it', () => {
  const run = play('eA6000,4')
  assert.deepEqual(run.tries.map(t => t.status), ['paid','repeat'])
  assert.deepEqual(end(run), [44000, 0, 1, 1])
  assert.equal(headline(run), '$60 is missing.')
  assert.match(explain(run), /never reached the Cafe’s\. Key A finds the line on Jo’s statement, so the bank never finishes the payment/)
  // The retry without a key does reach the Cafe, and an unanswered retry gets no receipt.
  assert.equal(play('e_6000,4').end.cafe, 6000)
  for (const code of ['e_6000,4', 'eA6000,40']) assert.doesNotMatch(explain(play(code)), /never rose|every retry/, code)
  assert.match(explain(play('e_30000,25')), /the Cafe’s shows one payment\. Jo couldn’t afford the last try\./)
  assert.equal(headline(play('eA6000,2')), 'Nobody got paid.')
  assert.equal(play('eA6000,2').tries[1].receiptBalance, 44000)
  assert.match(explain(play('eA6000,2')), /^The line on Jo’s statement was saved, but no balance changed\./)
  assert.match(explain(play('eA6000,3')), /^Both statement lines were saved, but no balance changed\./)
  assert.deepEqual(end(play('e_6000,4')), [38000, 6000, 2, 2])
  assert.match(explain(play('e_6000,3')), /^The balances moved once, but both statements show two payments\.$/)
  assert.match(explain(play('e_6000,2')), /Jo’s statement shows two payments and the Cafe’s shows one payment/)
})

test('one transaction never loses money, whatever gets cut', () => {
  const cuts = ['']
  for (let i = 0; i < cuts.length; i++) if (cuts[i].length < MAX_CUTS) for (let c = 0; c <= 6; c++) cuts.push(cuts[i]+c)
  assert.equal(cuts.length, 400)
  for (const list of cuts) for (const mode of ['t','e']) for (const key of ['A','_']) for (const amount of [1, 6000, 20000, 50000]) {
    const code = mode+key+amount+(list && ','+list), run = play(code)
    // A shared link opens the same run.
    assert.deepEqual(play(run.path.split('/')[1]), run, code)
    assert.equal(run.tries.at(-1).cut, null)
    assert.ok(run.end.jo >= 0 && run.missing >= 0, code)
    if (mode === 't') {
      assert.equal(run.missing, 0, code)
      assert.equal(run.end.out, run.times, code)
      assert.equal(run.end.in, run.times, code)
      if (key === 'A') assert.equal(run.times, 1, code)
    }
    for (const t of run.tries) {
      assert.equal(t.lines.filter(l => l.state === 'lost').length > 0, mode === 't' && t.written > 0 && t.cut > 1 && t.cut < 6, code)
      const { title, reason } = story(run, t)
      assert.doesNotMatch(title+reason, /undefined|NaN/, code)
      // The headline agrees with the balances under it.
      if (t.cut !== null) assert.equal(/^Not paid/.test(title), t.after.cafe === 0 && t.after.jo === OPENING, code)
      // And no sentence claims something this try didn't do.
      const answered = t.cut === null, kept = t.lines.filter(l => l.write && l.state === 'done').length, lost = t.lines.filter(l => l.state === 'lost').length
      for (const [claim, holds] of [
        [/never reached the Cafe’s/, run.missing > 0], [/returns a receipt|finds receipt #1/, answered && t.status === 'repeat'],
        [/never saved/, lost > 0], [/whole payment is saved/, kept === 4], [/rest never happened/, kept > 0 && kept < 4],
        [/hadn’t written anything|nothing new to write/, kept + lost === 0], [/trying again is a new payment/, answered && key === '_'],
        [/Trying again pays once/, answered && run.times === 1 && run.tries.slice(0, -1).every(other => other.after.jo === OPENING)],
      ]) if (claim.test(reason)) assert.ok(holds, code+': '+reason)
      assert.equal(/can’t afford|couldn’t afford/.test(reason), answered && t.status === 'short', code)
      for (const line of t.lines) assert.equal(label(line, t, run.settings).length, 2)
    }
    assert.ok(explain(run) && headline(run) && !/undefined|NaN/.test(explain(run)+headline(run)), code)
  }
})

test('a cut past the end of a shorter try lands on its last line', () => {
  assert.equal(play('tA6000,666').path, 'power/tA6000,611')
  assert.equal(play('eA6000,6').path, 'power/eA6000,5')
  assert.equal(play('t_30000,66').path, 'power/t_30000,61')
})

test('invalid links fall back to the first example', () => {
  for (const code of ['x6000', 'tB6000', 'tA0', 'tA50001', 'tA6000,7', 'tA6000,5555', 'tA6000,', '']) {
    assert.equal(play(code).path, 'power/'+EXAMPLES['Before the save'], code)
  }
  const good = readPower()
  for (const bad of [{ key:'B' }, { amount:OPENING + 1 }, { amount:null }, { cuts:[7] }, { cuts:[1,1,1,1] }, { together:'t' }]) {
    assert.throws(() => powerCuts({ ...good, ...bad }))
  }
})

test('the build stops when a transfer stops being one saved transaction', () => {
  const files = powerFiles()
  checkPower(files)
  const swap = (name, from, to) => {
    assert.ok(files[name].includes(from), from)
    return { ...files, [name]:files[name].replace(from, to) }
  }
  const inCode = (path, from, to) => ({ ...files, code:files.code.map(file => file.path.endsWith(path) ? { ...file, text:file.text.replace(from, to) } : file) })
  const broken = [
    swap('service', '\n@Transactional(noRollbackFor = MoneyRefusedException.class)\n', '\n'),
    swap('service', '(noRollbackFor = MoneyRefusedException.class)', '(noRollbackFor = RuntimeException.class)'),
    swap('service', '    public TransactionDto transfer(', '    @Transactional(propagation = Propagation.NEVER)\n    public TransactionDto transfer('),
    swap('service', '            entityManager.flush();\n', ''),
    swap('service', '            var result = lockAndFindDecision(request, scopedKey);', '            lockAndCheck(request, userId);\n            var result = lockAndFindDecision(request, scopedKey);'),
    swap('service', '            entityManager.flush();\n', '            transactionRepository.findByIdempotencyKey(scopedKey);\n            entityManager.flush();\n'),
    swap('service', '        MoneyRefusal previous = entityManager.find(', '        transactionRepository.count();\n        MoneyRefusal previous = entityManager.find('),
    { ...files, service:files.service.replaceAll('@Transactional', '@Other') },
    swap('service', '        accountRepository.save(source);', '        accountRepository.saveAndFlush(source);'),
    swap('service', '            transactionRepository.save(entry(destination,', '            transactionRepository.saveAndFlush(entry(destination,'),
    inCode('/repository/AccountRepository.java', '    @Lock(LockModeType.PESSIMISTIC_WRITE)\n', ''),
    inCode('/repository/AccountRepository.java', /(findByIdWithLock[\s\S]*)@Lock\(LockModeType\.PESSIMISTIC_WRITE\)/, '$1'),
    inCode('/model/Transaction.java', 'GenerationType.UUID', 'GenerationType.IDENTITY'),
    inCode('/model/Account.java', '    private String accountNumber;', '    @Version private long version;'),
    swap('service', 'if (fromId.compareTo(toId) < 0)', 'if (fromId.compareTo(toId) > 0)'),
    swap('service', '            Optional<Account> from;\n', '            accountRepository.findByIdWithLock(toId);\n            Optional<Account> from;\n'),
    swap('compose', 'SPRING_DATASOURCE_URL: jdbc:postgresql://postgres:5432/financeflow', 'SPRING_DATASOURCE_URL: jdbc:postgresql://postgres:5432/financeflow?options=-c%20synchronous_commit%3Doff'),
    { ...files, settings:[...files.settings, { path:'application-x.yml', text:'hibernate.order_updates: true' }] },
    swap('compose', '    image: postgres:19-alpine\n    container_name: financeflow-postgres\n', '    image: postgres:19-alpine\n    container_name: financeflow-postgres\n    command: postgres -c fsync=off\n'),
    swap('schema', 'CREATE TABLE IF NOT EXISTS transactions', 'CREATE UNLOGGED TABLE IF NOT EXISTS transactions')
  ]
  for (const [i, changed] of broken.entries()) assert.throws(() => checkPower(changed), /Review the Power cut model/, 'change '+i)
  // Comments and line breaks don't count.
  checkPower(swap('service', '        accountRepository.save(source);', '        accountRepository\n            .save(\n                source); // Jo’s'))
  checkPower(swap('compose', 'jdbc:postgresql://postgres:5432/financeflow', '"jdbc:postgresql://postgres:5432/financeflow"'))
  checkPower(inCode('/model/Account.java', '    private String accountNumber;', '    // no @Version here\n    private String accountNumber;'))
  checkPower({ ...files, schema:files.schema+'\n-- no TRIGGER here' })
})
