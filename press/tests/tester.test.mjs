import test from 'node:test'
import assert from 'node:assert/strict'
import { everyBank, outs } from './tester-fixtures.mjs'
import { EXAMPLES, readTester, story, testBank } from '../src/tester.js'
import { CHECKS, FIXES, SAYS, isResult, judge, worst } from '../src/tester-rules.js'
import { readJson, SAMPLE, another, isHere, pick, place, readSettings } from '../src/tester-settings.js'

// Worked out by hand from what each part does, not from the code.
const expected = {
  '':'kkk', k:'kkk', c:'kkm', ck:'kkm', l:'kek', lc:'kem', lk:'ktk', lck:'ktm',
  r:'eee', rc:'eee', lr:'eee', lrc:'eee', rk:'ttt', rck:'ttt', lrk:'ttt', lrck:'ttt'
}

test('every bank gets the result its missing parts call for', () => {
  assert.deepEqual(Object.fromEntries(everyBank.map(bank => [bank.out, bank.result])), expected)
  assert.equal(outs.length, 16)
  for (const bank of everyBank) {
    // Money only moves twice where a check says so, and never where it says anything else.
    for (const { letter, moved } of bank.checks) assert.equal(moved > 1, letter === 't', bank.out)
    assert.deepEqual(readTester(bank.path.split('/')[1]), { out:bank.out })
  }
})

test('the later try and the changed amount are what the Java says they are', () => {
  const statuses = (out, check) => testBank(out).checks.find(c => c.check === check).events.map(e => e.status)
  assert.deepEqual(statuses('', 'race'), ['paid', ...Array(5).fill('repeat')])
  assert.deepEqual(statuses('l', 'race'), ['paid', ...Array(4).fill('error'), 'repeat'])
  assert.deepEqual(statuses('', 'edit'), ['paid', 'conflict'])
  assert.deepEqual(statuses('c', 'edit'), ['paid', 'repeat'])
  assert.deepEqual(testBank('lrk').checks[2].events.map(e => e.wallet), [44000, 37900])
  assert.throws(() => testBank('kl'), RangeError)
})

test('a link opens a bank or a result, and nothing else', () => {
  assert.deepEqual(readTester('0'), { out:'' })
  assert.deepEqual(readTester('money.ktm'), { counted:'money', result:'ktm' })
  for (const code of ['', 'kl', 'll', 'api.kkk', 'money.', 'money.kkkk', 'money.kkx', 'money.kkn', 'money.mkk', 'money.dkk', 'receipts.tkk', 'receipts.nkk', 'x', 'lk/2']) assert.deepEqual(readTester(code), { out:'lk' }, code)
  for (const code of Object.values(EXAMPLES)) assert.equal(testBank(readTester(code).out).path, 'tester/'+code)
})

test('every result there is has words for it, and receipts alone never say what was paid', () => {
  for (const counted of ['money', 'receipts']) {
    const letters = Object.values(CHECKS).map(check => [...check[counted]])
    for (const a of letters[0]) for (const b of letters[1]) for (const c of letters[2]) {
      const result = a+b+c
      assert.ok(isResult(counted, result))
      const { title, reason } = story({ counted, result })
      assert.equal(title === 'It passes.', result === 'kkk')
      assert.equal(/twice|two payments/.test(title), result.includes('t'), title)
      if (counted === 'receipts') assert.ok(/Nobody counted the money/.test(reason) && !/[Pp]aid|[Pp]ays/.test(title), title)
    }
    for (const [check, rules] of Object.entries(CHECKS)) for (const letter of rules[counted]) {
      assert.ok(SAYS[counted][check][letter])
      if (counted === 'receipts') assert.ok(!/[Pp]aid|pay/.test(SAYS[counted][check][letter]))
      assert.equal(!!FIXES[check][letter], letter !== 'k')
    }
  }
})

test('the rules say fine only when the answers show it', () => {
  const reply = (status, receipt = null) => ({ status, receipt }), ok = id => reply(201, id), busy = reply(409)
  const cases = [
    ['again', [ok(1), ok(1)], null, 'k'], ['again', [ok(1), ok(2)], null, 'd'], ['again', [ok(1), ok(2)], 2, 't'], ['again', [ok(1), ok(2)], 1, 'n'],
    ['again', [ok(1), ok(1)], 2, 't'], ['again', [ok(1), ok(1)], 0, 'b'], ['again', [ok(1), busy, busy], null, 'e'], ['again', [ok(1), busy, ok(1)], null, 'k'], ['again', [ok(1), reply(0)], 1, 'e'],
    ['again', [reply(500), ok(1)], null, 'b'], ['again', [ok(1), reply(401)], null, 'b'], ['again', [ok(1), reply(202)], 1, 'b'], ['again', [reply(500), reply(500)], 2, 't'],
    ['race', [ok(1), busy, busy, ok(1)], null, 'k'], ['race', [reply(425), ok(1), ok(1)], 1, 'k'], ['race', [busy, busy, ok(1)], 1, 'b'], ['race', [reply(302), reply(302), ok(1)], 1, 'b'],
    ['race', [ok(1), reply(429), ok(1)], null, 'b'], ['race', [ok(1), reply(503), ok(1)], null, 'b'], ['race', [ok(1), reply(429), ok(2)], null, 'd'], ['race', [ok(1), reply(500), ok(1)], null, 'e'],
    ['race', [ok(1), reply(400), ok(1)], null, 'e'], ['race', [ok(1), busy, busy], null, 'e'], ['race', [ok(1), ok(2), ok(1)], 1, 'n'], ['race', [ok(1), reply(101), ok(1)], null, 'b'],
    ['edit', [ok(1), reply(422)], null, 'k'], ['edit', [ok(1), busy, busy], 1, 'k'], ['edit', [ok(1), busy, ok(1)], 1, 'm'], ['edit', [ok(1), reply(422)], 2, 't'], ['edit', [ok(1), ok(1)], null, 'm'], ['edit', [ok(1), ok(2)], null, 'd'],
    ['edit', [ok(1), ok(2)], 1, 'm'], ['edit', [ok(1), reply(500)], 1, 'e'], ['edit', [ok(1), reply(403)], 1, 'b'], ['edit', [ok(1), reply(202)], null, 'b'], ['edit', [ok(1), reply(204)], 1, 'b'], ['edit', [ok(1), reply(425)], 1, 'b']
  ]
  for (const [check, replies, moved, letter] of cases) assert.equal(judge(check, replies, moved), letter, JSON.stringify([check, replies, moved]))
  // No round hides another.
  for (const [letters, letter] of [['kkkkk','k'], ['kbkdk','d'], ['bdt','t'], ['kebk','b'], ['ke','e'], ['','b']]) assert.equal(worst([...letters]), letter)
})

test('settings are read strictly, with a reason for each no', () => {
  const body = { from:'a', amount:'1.00', meta:{ list:[{ id:7 }] } }, good = { url:'http://localhost:1/pay', body }
  assert.deepEqual(readSettings(good), { url:'http://localhost:1/pay', method:'POST', headers:{}, key:'Idempotency-Key', body, amount:'amount', receipt:'id', settle:3, timeout:30 })
  readSettings(SAMPLE)
  for (const [change, reason] of [
    [{ url:'localhost:8080' }, /http/], [{ url:'nope' }, /full address/], [{ url:'http://me:pw@localhost/' }, /password/], [{ method:'GET' }, /POST/],
    [{ headers:{ 'a b':'x' } }, /header/], [{ headers:{ a:1 } }, /header/], [{ body:[] }, /JSON object/], [{ body:{ amount:0 } }, /above 0/],
    [{ body:{ amount:'1e3' } }, /above 0/], [{ amount:'total' }, /at total/], [{ amount:'' }, /amount is/], [{ key:'two words' }, /key goes/], [{ key:'body.' }, /key goes/],
    [{ key:'body.from.id' }, /room/], [{ balance:{} }, /balance/], [{ balance:{ url:'ftp://x', at:'b' } }, /http/], [{ timeout:0 }, /120/], [{ settle:0 }, /60/], [{ headers:{ 'accept-encoding':'gzip' } }, /Leave out/], [{ headers:{ A:'“x”' } }, /curly/], [{ rounds:1 }, /rounds/]
  ]) assert.throws(() => readSettings({ ...good, ...change }), reason, JSON.stringify(change))
  for (const raw of [null, [], 'x', 1]) assert.throws(() => readSettings(raw), /one JSON object/)
  assert.equal(pick(body, 'meta.list.0.id'), 7)
  assert.equal(pick(body, 'constructor.name'), undefined)
  assert.equal(pick(null, 'id'), undefined)
  assert.deepEqual(place({ a:{} }, 'a.b.c', 1), { a:{ b:{ c:1 } } })
  assert.deepEqual([1, 0.1, '1.00', '0.01', '5'].map(another), [2, 0.2, '2.00', '0.02', '10'])
  assert.deepEqual(['http://localhost:1/', 'http://127.0.0.1/', 'http://[::1]/', 'https://bank.localhost/', 'http://127.0.0.1.example.com/', 'https://localhost.example.com/', 'http://10.0.0.1/', 'http://0.0.0.0/'].map(isHere),
    [true, true, true, true, false, false, false, false])
})

test('long numbers keep every digit', () => {
  const text = '{"to":1234567890123456789,"rate":0.1234567890123456789,"amount":1.50,"list":[{"a":null}]}'
  assert.equal(JSON.stringify(place(readJson(text), 'list.0.key', 'x')), text.replace('1.50', '1.5').replace('null}', 'null,"key":"x"}'))
  assert.throws(() => readJson('{'), SyntaxError)
})
