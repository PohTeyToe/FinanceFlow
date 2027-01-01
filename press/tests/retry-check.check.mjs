// The checker people download, as they get it: one built file, alone in a folder, against small APIs with known faults.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const wait = ms => new Promise(done => setTimeout(done, ms))
// Nothing here comes from FinanceFlow. Each fault is written out, the way somebody might really build it.
// `take(amount, late)` moves money, now or later. `before` can answer instead, and gets how many payments came so far.
async function api(fault = {}) {
  const keys = new Map(), busy = new Set(), seen = []
  let cents = (fault.opening ?? 1000) * 100, ids = 0
  const start = cents
  const take = (amount, late = typeof fault.lag === 'function' ? fault.lag(seen.length) : fault.lag) => late ? setTimeout(() => { cents -= Math.round(amount * 100) }, late) : (cents -= Math.round(amount * 100))
  const server = createServer(async (req, res) => {
    const answer = (status, body = '', headers) => { res.writeHead(status, { 'Content-Type':'application/json', ...headers }); res.end(typeof body === 'string' ? body : JSON.stringify(body)); return true }
    if (req.method === 'GET') return seen.length >= fault.signOut ? answer(401) : answer(200, `{"data":[{"money":${fault.stuck ? start / 100 : fault.float ? cents / 100 + 1e-12 : (cents / 100).toFixed(2)}}]}`)
    let text = ''
    for await (const chunk of req) text += chunk
    const body = JSON.parse(text), key = fault.inBody ? body.meta.key : req.headers['idempotency-key'], amount = Number(body.amount)
    seen.push({ key, body, text, headers:req.headers, url:req.url })
    const number = seen.length, before = fault.before?.({ number, key, amount, answer, res, take, keys })
    if (before) return
    const pay = () => {
      take(amount + (fault.fee?.(number) ?? 0))
      return { data:{ id:fault.sameId ? 'pay' : ++ids }, amount }
    }
    if (fault.noKeys) return answer(201, pay())
    if (fault.conflict && busy.has(key)) return answer(409, { error:'Still working on it' })
    busy.add(key)
    const found = keys.get(key)
    if (found) {
      if (found.amount !== amount && !fault.keyAlone) return answer(422, { error:'Different request' })
      return answer(200, fault.freshId ? { data:{ id:++ids } } : found)
    }
    const read = cents
    if (fault.slow) await wait(60)
    const receipt = pay()
    if (fault.lost) cents = read - Math.round(amount * 100)
    keys.set(key, receipt)
    answer(201, receipt)
    busy.delete(key)
  })
  await new Promise(done => server.listen(0, '127.0.0.1', done))
  return { url:'http://127.0.0.1:'+server.address().port, seen, spent:() => Math.round(start - cents) / 100, close:() => { server.closeAllConnections(); server.close() } }
}

const dir = mkdtempSync(join(tmpdir(), 'retry-check-'))
copyFileSync('dist/retry-check.mjs', join(dir, 'retry-check.mjs'))
test.after(() => rmSync(dir, { recursive:true, force:true }))
let files = 0
async function check(url, { settings = {}, args = [], env = {}, raw } = {}) {
  const name = 'settings-'+(++files)+'.json'
  writeFileSync(join(dir, name), raw ?? JSON.stringify({ url:url+'/pay', receipt:'data.id', body:{ to:'cafe', amount:1 }, ...settings }))
  const child = spawn(process.execPath, ['retry-check.mjs', name, ...args], { cwd:dir, env:{ ...process.env, ...env } })
  let out = '', err = ''
  child.stdout.on('data', chunk => { out += chunk })
  child.stderr.on('data', chunk => { err += chunk })
  const code = await new Promise(done => child.on('close', done))
  return { code, out, err, json:() => JSON.parse(out) }
}
async function against(fault, options, look) {
  const bank = await api(fault)
  try { await look(await check(bank.url, (typeof options === 'function' ? options(bank) : options) ?? {}), bank) } finally { bank.close() }
}
const balance = (bank, settle = 0.4) => ({ settings:{ settle, balance:{ url:bank.url+'/money', at:'data.0.money' } } })
const slower = bank => balance(bank, 1.2)
const quiet = ({ code, out, err }) => `${code} ${out} ${err}`

test('the downloaded checker', { concurrency:8 }, async t => {
  const faults = {
    'a sound API':[{}, 'kkk', 'kkk'], 'one that says still working':[{ slow:true, conflict:true }, 'kkk', 'kkk'],
    'one that never looks':[{ noKeys:true }, 'ttt', 'ddd'], 'one that looks, then pays':[{ slow:true }, 'ktk', 'kdk'],
    'one that goes by the key alone':[{ keyAlone:true }, 'kkm', 'kkm'],
    // Without the balance, a new number looks just like a second payment, and it says that nobody saw the money.
    'one with a new number on every answer':[{ freshId:true }, 'nnk', 'ddk']
  }
  const jobs = Object.entries(faults).flatMap(([name, [fault, paid, seen]]) => [null, balance].map(money => t.test(name+(money ? ', with its balance' : ''), () => against(fault, money, (run, bank) => {
    const result = money ? paid : seen
    assert.equal(run.code, result === 'kkk' ? 0 : 1, quiet(run))
    assert.ok(run.out.includes('#tester/'+(money ? 'money.' : 'receipts.')+result), quiet(run))
    assert.ok(bank.seen.length === 37 && new Set(bank.seen.map(r => r.key)).size === 10)
    if (!/[td]/.test(paid)) assert.equal(bank.spent(), 11)
    // The shared link says nothing about where it ran.
    assert.ok(!run.out.match(/https:\S+/)[0].includes('127.0.0.1'))
  }))))
  const it = (name, fault, options, look) => jobs.push(t.test(name, () => against(fault, options, look)))
  const ends = (code, pattern, sent) => (run, bank) => {
    assert.equal(run.code, code, quiet(run))
    assert.match(run.out+run.err, pattern)
    if (sent !== undefined) assert.equal(bank.seen.length, sent)
  }

  // Money that comes late, costs more or doesn't come.
  it('a second payment that leaves late still counts', { before:({ number, key, answer, take, keys }) => { if (number > 4 && number < 35 && keys.has(key) && !keys.get(key).late) { keys.get(key).late = true; take(1, 600) } } }, slower, ends(1, /money\.ktk/, 37))
  it('a balance that lags behind sound payments is fine', { lag:500 }, slower, ends(0, /money\.kkk/))
  it('a balance that lags too long can’t tell', { lag:900 }, balance, ends(2, /didn’t change in 0.4 seconds/, 1))
  it('a second payment that leaves after its check was over shows in the next one', { before:({ number, take }) => { if (number === 4) take(1, 700) } }, balance, ends(1, /Paid more than once/))
  it('sound payments that turn slow are not taken for double ones', { lag:number => number > 2 ? 650 : 0 }, balance, run => { ends(2, /no money moved in 0.4 seconds/)(run); assert.ok(!run.out.includes('#tester/')) })
  it('a fee that comes and goes can’t tell', { fee:number => number > 2 ? 0.01 : 0 }, balance, ends(2, /moved by 1.01, and one payment is 1/))
  it('a steady fee is fine', { fee:() => 0.3 }, balance, ends(0, /moved by 1.3 each time/))
  it('cents count on a balance of a billion', { opening:1000000000.02 }, bank => ({ settings:{ ...balance(bank).settings, body:{ amount:'0.01' } } }), (run, bank) => { ends(0, /money\.kkk/)(run); assert.equal(bank.spent(), 0.11); assert.equal(bank.seen.at(-1).body.amount, '0.02') })
  it('a balance that never moves stops it after one payment', { stuck:true }, balance, ends(2, /didn’t change/, 1))
  it('no balance at that place stops it before it pays', {}, bank => ({ settings:{ balance:{ url:bank.url, at:'total' } } }), ends(2, /no amount at total/, 0))

  // Answers that prove nothing.
  const second = (number, answer) => ({ before:args => args.number === number && answer(args) })
  it('a yes without a receipt isn’t a no', second(36, ({ answer, amount, take }) => { take(amount, 50); return answer(202) }), {}, ends(2, /Can’t tell. HTTP 202/))
  it('and its money still counts', second(36, ({ answer, amount, take }) => { take(amount, 50); return answer(202) }), balance, ends(1, /Paid more than the first amount/))
  for (const status of [302, 409, 425, 429]) it('five times '+status+' and a later receipt is no race', { before:({ number, answer }) => number > 4 && number < 35 && (number - 4) % 6 && answer(status) }, {}, ends(2, /Five at once\n  Can’t tell/))
  it('long receipt numbers don’t round to the same one', { before:({ number, answer }) => answer(201, '{"data":{"id":900719925474099'+(2000 + number)+'}}') }, {}, ends(1, /receipts\.ddd/))
  // A no is only about the key if a new key gets a yes.
  for (const [name, status] of [['too little money', 422], ['a payment limit', 400], ['a page that moved', 404], ['a sign-in page', 302], ['a crash', 500]]) {
    it(name+' is not the key being turned away', { before:({ amount, answer }) => amount > 1 && answer(status) }, {}, ends(2, /Can’t tell. (With a new key, 2 didn’t work either. )?HTTP /, 37))
  }
  it('a used key that pays and then says no is caught, also late', second(36, ({ answer, amount, take }) => { take(amount, 300); return answer(409) }), balance, ends(1, /money\.kkt/, 38))
  it('also when a new key gets nothing afterwards', { before:({ number, answer, amount, take }) => number > 35 && (number === 36 && take(amount), answer(409)) }, balance, ends(1, /Paid more than the first amount/, 38))
  it('someone who waits and hears no was told wrong', { before:({ number, answer }) => number > 5 && number < 9 && answer(402) }, {}, ends(1, /receipts\.kek/))
  it('a payment is never sent again after a 421', { before:({ answer }) => answer(421) }, {}, ends(2, /HTTP 421/, 1))
  it('the key itself is no receipt number', { before:({ key, answer }) => answer(201, { data:{ id:'req-'+key } }) }, {}, ends(2, /is the key it was sent/, 1))
  it('nor is the key in capitals without its dashes', { before:({ key, answer }) => answer(201, { data:{ id:key.toUpperCase().replaceAll('-', '') } }) }, {}, ends(2, /is the key it was sent/, 1))
  it('a receipt number that turns up under another key takes back every pass', { before:({ number, answer }) => answer(number === 36 ? 422 : 201, { data:{ id:'batch-'+Math.min(number, 3) } }) }, {}, run => { ends(2, /Two keys got the same receipt number/)(run); assert.ok(!/✓ (The|Five|A)/.test(run.out), run.out) })
  // Each key is counted by itself.
  it('a round without its money doesn’t make up for one that paid twice', { before:({ number, take }) => { if (number === 6) take(1); if (number === 11) take(-1) } }, balance, ends(1, /Paid more than once[^]*no money moved/))
  it('a fee that starts in the race can’t tell', { fee:number => number > 4 ? 0.2 : 0 }, balance, ends(2, /Five at once\n  Can’t tell. The balance moved by 1.2/))
  it('a used key that pays the old amount again is caught', { before:({ number, take }) => { if (number === 36) take(1) } }, balance, ends(1, /money\.kkt/))
  it('a used key that pays twice is caught', { before:({ number, take }) => { if (number === 36) take(4) } }, balance, ends(1, /money\.kkt/))
  it('a switch of protocols at the end loses nothing', { noKeys:true, before:({ number, res }) => number === 37 && res.socket.end('HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: x\r\n\r\n') }, { args:['--json'] }, run => { assert.equal(run.code, 1, quiet(run)); assert.equal(run.json().result, 'ddd') })
  it('and at the start it ends', { before:({ res }) => res.socket.end('HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: x\r\n\r\n') }, {}, ends(2, /HTTP 101/, 1))
  it('a balance with a long tail still counts', { float:true }, bank => ({ settings:{ ...balance(bank).settings, body:{ amount:0.1 } } }), ends(0, /money\.kkk/))
  it('a 409 that’s gone half a second later is fine', { before:({ number, answer }) => [4, 11].includes(number) && answer(409) }, {}, ends(0, /receipts\.kkk/))
  it('one that stays is not', { before:({ number, answer }) => [4, 5].includes(number) && answer(409) }, {}, ends(1, /second try got an error/))
  it('several receipts for one movement don’t say paid once', { slow:true, lost:true }, balance, ends(1, /The balance moved once, but there was more than one receipt number/))
  it('503 may be a rate limit', { before:({ number, answer }) => number === 6 && answer(503) }, {}, ends(2, /Can’t tell. HTTP 503/))
  it('a long account number arrives as it was written', {}, bank => ({ raw:`{"url":"${bank.url}/pay","receipt":"data.id","headers":{"content-type":"application/json"},"body":{"to":1234567890123456789,"amount":1}}` }), (run, bank) => {
    ends(0, /receipts\.kkk/)(run)
    assert.ok(bank.seen.every(r => r.text.includes('"to":1234567890123456789,') && r.headers['content-type'] === 'application/json'))
  })
  for (const encoding of ['utf-16le', 'utf-8']) it('a file from Windows works, '+encoding, {}, bank => ({ raw:Buffer.from('\ufeff'+JSON.stringify({ url:bank.url+'/pay', receipt:'data.id', body:{ amount:1 } }), encoding) }), ends(0, /kkk/))
  it('a receipt in the wrong place stops it', {}, { settings:{ receipt:'nope' } }, ends(2, /no receipt number at nope/, 1))
  it('so does the same number twice', { sameId:true, noKeys:true }, {}, ends(2, /same receipt number/, 2))
  it('a sign-in that runs out is not a pass', second(36, ({ answer }) => answer(401, '\u001b[31mExpired')), {}, run => { ends(2, /Can’t tell. HTTP 401/)(run); assert.ok(!run.out.includes('Expired') && !run.out.includes('#tester/')) })

  // A double payment that showed stays, whatever happens next.
  it('a rate limit doesn’t hide a double payment', { noKeys:true, before:({ number, answer }) => number > 4 && answer(429) }, {}, ends(1, /receipt of its own/))
  it('nor does losing the balance', { slow:true, signOut:10, before:({ number, answer }) => number > 10 && answer(401) }, balance, ends(1, /More than one receipt for one key/))

  it('keys go in the body, amounts keep their form and the sign-in stays private', { inBody:true, before:({ number, answer, res }) => number === 36 && answer(401, { you:'sent made-up-token' }) },
    { settings:{ key:'body.meta.key', body:{ amount:'2.50' }, headers:{ Authorization:'Bearer ${PRESS_TOKEN}' } }, env:{ PRESS_TOKEN:'made-up-token\n' }, args:['--json'] }, (run, bank) => {
      assert.equal(run.code, 2, quiet(run))
      const report = run.json()
      assert.equal(report.result, 'kkb')
      // Every answer is in there.
      assert.equal(report.control.length + report.checks.flatMap(check => [...check.rounds.flatMap(round => round.replies), ...(check.proof ? [check.proof] : [])]).length, 37)
      assert.ok(!run.out.includes('made-up') && bank.seen.every(r => r.headers.authorization === 'Bearer made-up-token' && !r.headers['idempotency-key']))
      assert.deepEqual([...new Set(bank.seen.map(r => r.body.amount))], ['2.50', '5.00'])
    })
  it('it shows what the API said only when asked', { before:({ answer }) => answer(400, { error:'No such\naccount' }) }, { args:['--show-answers'] }, ends(2, /HTTP 400. It said: {"error":"No such\\naccount"}/, 1))
  it('a secret that can’t be a header isn’t repeated', {}, { settings:{ headers:{ A:'${PRESS_TOKEN}' } }, env:{ PRESS_TOKEN:'hid\nden' } }, run => { ends(2, /PRESS_TOKEN/)(run); assert.ok(!quiet(run).includes('hid')) })

  const limits = { settings:{ timeout:1 } }
  it('silence ends', { before:() => true }, limits, ends(2, /No answer in 1 seconds/, 1))
  it('so does an answer that stops halfway', { before:({ res }) => { res.writeHead(201); res.write('{'); return true } }, limits, ends(2, /No answer in 1 seconds/, 1))
  it('and a cut line', { before:({ res }) => { res.destroy(); return true } }, limits, ends(2, /No answer \(/, 1))
  it('and one that’s too long', { before:({ answer }) => answer(201, '{"data":{"id":"'+'x'.repeat(2e6)+'"}}') }, limits, run => { ends(2, /over 256 KB/)(run); assert.ok(run.err.length < 500) })
  it('silence on the second try is not a pass', second(4, () => true), limits, ends(1, /second try got an error/))
  it('it never follows a redirect', { before:({ answer }) => answer(307, '', { Location:'/elsewhere' }) }, {}, (run, bank) => { ends(2, /HTTP 307/, 1)(run, bank); assert.equal(bank.seen[0].url, '/pay') })
  it('another computer has to be a test system', {}, { settings:{ url:'https://bank.example.com/pay' } }, ends(2, /--test-server/, 0))
  it('the balance’s too', {}, { settings:{ balance:{ url:'http://10.1.2.3/', at:'x' } } }, ends(2, /--test-server/, 0))
  jobs.push(t.test('wrong files and words get a plain answer', async () => {
    for (const [raw, reason] of [['{', /isn’t valid JSON/], ['[]', /one JSON object/], ['{"url":"http://localhost:1","body":{}}', /above 0/]]) {
      const { code, err } = await check('', { raw })
      assert.equal(code, 2); assert.match(err, reason)
    }
    const { code, err } = await check('http://127.0.0.1:1', { args:['--tset-server'] })
    assert.equal(code, 2); assert.match(err, /--tset-server/)
    assert.equal((await check('http://127.0.0.1:1')).code, 2)
    assert.equal((await check('', { args:['--sample'] })).json().key, 'Idempotency-Key')
    const help = await check('', { args:['--help'] })
    assert.ok(help.code === 0 && help.out.includes('${TOKEN}'))
  }))
  await Promise.all(jobs)
})
