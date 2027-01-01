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
async function api(fault = {}) {
  const keys = new Map(), busy = new Set(), seen = []
  let money = 1000, shown = 1000, ids = 0
  const server = createServer(async (req, res) => {
    const answer = (status, body, headers) => { res.writeHead(status, { 'Content-Type':'application/json', ...headers }); res.end(typeof body === 'string' ? body : JSON.stringify(body)) }
    if (req.method === 'GET') return answer(200, { data:[{ money:fault.stuck ? 1000 : shown.toFixed(2) }] })
    let text = ''
    for await (const chunk of req) text += chunk
    const body = JSON.parse(text), key = fault.inBody ? body.meta.key : req.headers['idempotency-key'], amount = Number(body.amount)
    seen.push({ key, body, headers:req.headers, url:req.url })
    const number = seen.length
    if (fault.before?.(number, answer, res)) return
    const pay = () => {
      money -= amount
      const now = money
      setTimeout(() => { shown = now }, fault.lag ?? 0)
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
    if (fault.slow) await wait(60)
    if (!fault.slow || fault.conflict || !keys.has(key) || fault.race) {
      const receipt = pay()
      keys.set(key, receipt)
      answer(201, receipt)
    } else answer(200, keys.get(key))
    busy.delete(key)
  })
  await new Promise(done => server.listen(0, '127.0.0.1', done))
  return { url:'http://127.0.0.1:'+server.address().port, seen, spent:() => 1000 - money, close:() => { server.closeAllConnections(); server.close() } }
}

const dir = mkdtempSync(join(tmpdir(), 'retry-check-'))
copyFileSync('dist/retry-check.mjs', join(dir, 'retry-check.mjs'))
test.after(() => rmSync(dir, { recursive:true, force:true }))
let files = 0
async function check(url, { settings = {}, args = [], env = {}, raw } = {}) {
  const name = 'settings-'+(++files)+'.json'
  writeFileSync(join(dir, name), raw ?? JSON.stringify({ url:url+'/pay', receipt:'data.id', body:{ to:'cafe', amount:2 }, ...settings }))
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
const all = { concurrency:6 }
const balance = bank => ({ settings:{ balance:{ url:bank.url+'/money', at:'data.0.money' } } })

test('the downloaded checker', all, async t => {
  const faults = {
    'a sound API':[{}, 'kkk'], 'one that says still working':[{ slow:true, conflict:true }, 'kkk'],
    'one that never looks':[{ noKeys:true }, 'ttt'], 'one that looks, then pays':[{ slow:true, race:true }, 'ktk'],
    'one that goes by the key alone':[{ keyAlone:true }, 'kkm']
  }
  await Promise.all(Object.entries(faults).flatMap(([name, [fault, result]]) => [null, balance].map(money => t.test(name+(money ? ', with its balance' : ''), () => against(fault, money, ({ code, out }, bank) => {
    assert.equal(code, result === 'kkk' ? 0 : 1, out)
    assert.ok(out.includes('#tester/api.'+result), out)
    assert.ok(bank.seen.length === 36 && new Set(bank.seen.map(r => r.key)).size === 9)
    if (result === 'kkk') assert.equal(bank.spent(), 2 * 9)
    // The shared link says nothing about where it ran.
    assert.ok(!out.match(/https:\S+/)[0].includes('127.0.0.1'))
  })))))
  await Promise.all([
    t.test('a new number for the same payment only shows up with a balance', async () => {
      await against({ freshId:true }, balance, ({ out }) => assert.ok(out.includes('#tester/api.nn'), out))
      await against({ freshId:true }, {}, ({ out }) => assert.ok(out.includes('#tester/api.tt'), out))
    }),
    t.test('a balance that lags still counts', () => against({ noKeys:true, lag:700 }, balance, ({ code, out }) => { assert.equal(code, 1); assert.ok(out.includes('api.ttt'), out) })),
    t.test('a balance that never moves, a wrong place or the same number twice stops it after two payments', async () => {
      await against({ stuck:true }, balance, ({ code, err }, bank) => { assert.equal(code, 2); assert.match(err, /didn’t change/); assert.equal(bank.seen.length, 2) })
      await against({}, bank => ({ settings:{ balance:{ url:bank.url, at:'total' } } }), ({ code, err }, bank) => { assert.equal(code, 2); assert.match(err, /no number at total/); assert.equal(bank.seen.length, 0) })
      await against({}, { settings:{ receipt:'nope' } }, ({ code, err }, bank) => { assert.equal(code, 2); assert.match(err, /no receipt number at nope/); assert.equal(bank.seen.length, 2) })
      await against({ sameId:true, noKeys:true }, {}, ({ code, err }, bank) => { assert.equal(code, 2); assert.match(err, /same receipt number/); assert.equal(bank.seen.length, 2) })
    }),
    t.test('keys go in the body, amounts keep their form and the sign-in comes from the environment', () => against({ inBody:true },
      { settings:{ key:'body.meta.key', body:{ amount:'2.50' }, headers:{ Authorization:'Bearer ${PRESS_TOKEN}' } }, env:{ PRESS_TOKEN:'made-up\n' }, args:['--json'] }, ({ code, out, json }, bank) => {
        assert.equal(code, 0, out)
        assert.equal(json().result, 'kkk')
        assert.ok(!out.includes('made-up') && bank.seen.every(r => r.headers.authorization === 'Bearer made-up' && !r.headers['idempotency-key']))
        assert.deepEqual([...new Set(bank.seen.map(r => r.body.amount))], ['2.50', '3.50'])
      })),
    t.test('a secret that can’t be a header isn’t repeated', () => against({}, { settings:{ headers:{ A:'${PRESS_TOKEN}' } }, env:{ PRESS_TOKEN:'hid\nden' } }, ({ code, out, err }) => {
      assert.equal(code, 2); assert.match(err, /PRESS_TOKEN/); assert.ok(!(out+err).includes('hid'))
    })),
    t.test('a sign-in that runs out is not a pass', () => against({ before:(n, answer) => n === 36 && !answer(401, { error:'\u001b[31mExpired' }) }, {}, ({ code, out }) => {
      assert.equal(code, 2); assert.match(out, /Can’t tell. HTTP 401/); assert.ok(!out.includes('\u001b') && !out.includes('#tester'), out)
    })),
    t.test('trouble after a double payment doesn’t hide it', () => against({ noKeys:true, before:(n, answer) => n > 4 && !answer(429, {}) }, {}, ({ code, out }) => { assert.equal(code, 1); assert.match(out, /Paid twice/) })),
    t.test('silence, a cut line and an endless answer all end', async () => {
      const limits = { settings:{ timeout:1 } }
      await against({ before:() => true }, limits, ({ code, err }, bank) => { assert.equal(code, 2); assert.match(err, /No answer in 1 seconds/); assert.equal(bank.seen.length, 2) })
      await against({ before:(n, answer, res) => { res.destroy(); return true } }, limits, ({ code }) => assert.equal(code, 2))
      await against({ before:(n, answer) => { answer(201, '{"data":{"id":"'+'x'.repeat(2e6)+'"}}'); return true } }, limits, ({ code, err }) => { assert.equal(code, 2); assert.match(err, /over 1 MB/); assert.ok(err.length < 500) })
      await against({ before:(n, answer) => n === 4 }, limits, ({ code, out }) => { assert.equal(code, 1); assert.match(out, /second try got an error/) })
    }),
    t.test('it never follows a redirect', () => against({ before:(n, answer) => { answer(307, {}, { Location:'/elsewhere' }); return true } }, {}, ({ code, err }, bank) => {
      assert.equal(code, 2); assert.match(err, /HTTP 307/); assert.ok(bank.seen.every(r => r.url === '/pay'))
    })),
    t.test('another computer has to be a test system, the balance’s too', async () => {
      for (const settings of [{ url:'https://bank.example.com/pay' }, { balance:{ url:'http://10.1.2.3/', at:'x' } }]) await against({}, { settings }, ({ code, err }, bank) => {
        assert.equal(code, 2); assert.match(err, /--test-server/); assert.equal(bank.seen.length, 0)
      })
    }),
    t.test('wrong files and words get a plain answer', async () => {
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
    })
  ])
})
