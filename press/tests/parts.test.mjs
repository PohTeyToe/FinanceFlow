import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { EXAMPLES, PARTS, builds, everyBuild, readParts, story, tally, tapPay } from '../src/parts.js'
import { checkParts } from '../engine/parts.mjs'
import { powerFiles } from '../engine/power.mjs'
import { OPENING } from '../src/tape.js'

const play = code => tapPay(readParts(code))
const second = code => play(code).taps[1]

test('each part catches the second tap at its own place', () => {
  assert.deepEqual([second('0t6000').status, second('0t6000').end, second('0t6000').ref], ['repeat', 'r', 1])
  // The database refuses the row, and the balances it came with.
  const refused = play('lt6000')
  assert.deepEqual([refused.taps[1].end, refused.wallet, refused.till, refused.taps[1].rows], ['k', 44000, 6000, 2])
  assert.equal(second('ra6000').status, 'error')
  // Taps that come one after the other never need the line.
  assert.equal(second('la6000').status, 'repeat')
  const twice = play('lkt6000')
  assert.deepEqual([twice.wallet, twice.till, twice.payments, twice.taps[1].rows], [38000, 12000, 2, 4])
  assert.deepEqual([second('ra30000').status, play('ra30000').wallet], ['short', 20000])
})

test('one missing part never pays twice, and it takes the database’s rule and one more', () => {
  for (const amount of [1, 6000, 25000]) {
    const runs = everyBuild(amount)
    assert.equal(runs.length, 16)
    assert.equal(new Set(runs.map(run => run.path)).size, 16)
    assert.deepEqual(runs.filter(run => run.payments > 1).map(run => run.path),
      ['lkt', 'rkt', 'lrkt', 'rka', 'lrka'].map(code => 'parts/'+code+amount))
    assert.equal(tally(runs), '16 ways to build it. Jo pays twice in 5.')
  }
  assert.equal(tally(everyBuild(25001)), '16 ways to build it. Jo never pays twice.')
  assert.deepEqual([...builds].sort(), ['', 'k', 'l', 'lk', 'lr', 'lrk', 'r', 'rk'])
})

test('every run adds up, opens from its link and says only what happened', () => {
  for (const amount of [1, 6000, 25000, 25001, 30000, OPENING]) for (const run of everyBuild(amount)) {
    const { settings:{ out, together }, taps:[first, tap], wallet, till, payments, path } = run, code = path.split('/')[1]
    assert.deepEqual(play(code), run)
    assert.equal(first.status, 'paid', code)
    assert.equal(wallet + till, OPENING, code)
    assert.deepEqual([till, tap.rows], [payments * amount, payments * 2], code)
    // Nothing is stopped by a part that isn't there.
    assert.ok(!(tap.end in PARTS) || !out.includes(tap.end), code)
    const { title, reason } = story(run), text = title+' '+reason, looked = !out.includes('r')
    assert.doesNotMatch(text, /undefined|null|NaN/, code)
    for (const [claim, holds] of [
      [/paid twice|nothing in the database stopped/, payments === 2 && out.includes('k')], [/paid once|got a copy/, tap.status === 'repeat'],
      [/an error|The database refused/, tap.status === 'error' && !out.includes('k')], [/told no/, tap.status === 'short'],
      [/Nobody looked/, !looked], [/Both taps looked/, looked && together && out.includes('l')],
      [/waited in line/, together && !out.includes('l')], [/It came later/, !together && out === 'l'],
      [/never reached/, out === 'k' && tap.end === 'r'], [/never needed the two/, out.length === 2 && tap.end === 'r']
    ]) if (claim.test(text)) assert.ok(holds, code+': '+text)
  }
})

test('after an error, asking only finds the payment while the search is in', () => {
  for (const amount of [1, 6000, 25000]) for (const { settings:{ out }, taps:[, tap], asked, path } of everyBuild(amount))
    assert.equal(asked, tap.status !== 'error' ? null : out.includes('r') ? 'cancelled' : 'repeat', path)
  assert.deepEqual(everyBuild(6000).filter(run => run.asked === 'cancelled').map(run => run.path.slice(6)), ['rt6000', 'lrt6000', 'ra6000', 'lra6000'])
})

test('invalid links fall back to the first example', () => {
  for (const code of ['', 't6000', '0x6000', 'klt6000', 'llt6000', '0lt6000', 'lt0', 'lt50001', 'lt060', 'lt6000,1'])
    assert.equal(play(code).path, 'parts/'+EXAMPLES['All three'], code)
  for (const bad of [{ out:'x' }, { out:'kl' }, { amount:0 }, { amount:null }, { amount:OPENING + 1 }])
    assert.throws(() => tapPay({ ...readParts(), ...bad }))
})

test('the build stops when one of the three parts changes', () => {
  const files = powerFiles()
  checkParts(files)
  const inCode = (path, from, to) => {
    assert.ok(files.code.some(file => file.path.endsWith(path) && file.text.includes(from)), from)
    const code = files.code.map(file => file.path.endsWith(path) ? { ...file, text:file.text.replace(from, to) } : file)
    return { ...files, code, service:code.find(file => file.path.endsWith('/TransactionService.java')).text }
  }
  const repository = '/repository/TransactionRepository.java', service = '/service/TransactionService.java'
  assert.ok(files.schema.includes('idempotency_key VARCHAR(64) UNIQUE'))
  for (const [i, changed] of [
    inCode(repository, 'pg_advisory_xact_lock(:key)', 'pg_try_advisory_xact_lock(:key)'),
    inCode(repository, '    Optional<Transaction> findByIdempotencyKey', '    @Query("SELECT t FROM Transaction t WHERE 1 = 0")\n    Optional<Transaction> findByIdempotencyKey'),
    inCode('/model/Transaction.java', 'name = "idempotency_key", unique = true', 'name = "idempotency_key"'),
    inCode('/exception/GlobalExceptionHandler.java', '    @ExceptionHandler(Exception.class)', '    @ExceptionHandler(DataIntegrityViolationException.class)\n    void taken() {}\n\n    @ExceptionHandler(Exception.class)'),
    inCode(service, 'requireSameRequest(request, MoneyMove.from(receipt.get()));\n', ''),
    { ...files, schema:files.schema.replace('idempotency_key VARCHAR(64) UNIQUE', 'idempotency_key VARCHAR(64)') },
    { ...files, schema:files.schema+'\nALTER TABLE transactions DROP CONSTRAINT transactions_idempotency_key_key;' }
  ].entries()) assert.throws(() => checkParts(changed), /Review the Parts model/, 'change '+i)
  checkParts({ ...files, schema:files.schema+'\n-- ALTER TABLE transactions comes later' })
})

// Every stylesheet loads at once, so a bare class here would restyle another experiment that uses the same name.
test('the Parts styles touch nothing but Parts', () => {
  const css = readFileSync(new URL('../src/parts.css', import.meta.url), 'utf8').replace(/\/\*[^]*?\*\//g, '')
  const selectors = [...css.matchAll(/([^{}]+)\{/g)].map(found => found[1].trim()).filter(selector => !selector.startsWith('@'))
  assert.ok(selectors.length > 50)
  for (const selector of selectors.flatMap(list => list.split(/,(?![^(]*\))/))) assert.match(selector, /^\s*[#.]parts-/)
})
