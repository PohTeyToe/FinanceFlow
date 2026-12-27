// Runs FinanceFlow's own front-end services (axios, interceptors and all) through the shared
// examples of today's app. The local server answers with the Java session methods on the timeline's clock.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { authenticate } from '../engine/target/machine.js'
import auth from '../engine/target/auth.json' with { type: 'json' }
import { SAYS, SLOT, clock } from '../src/session.js'
import { sessionRuns } from './session-fixtures.mjs'

// What each action asks the gateway for once Jo is signed in.
const ASKS = {
  i:[], o:['/api/auth/logout'], r:['/api/auth/me'], p:['/api/transactions/transfer'],
  c:['/api/accounts','/api/analytics/summary','/api/transactions']
}

const CHECKING = '5eed0000-0000-4000-8000-000000000001', CAFE = '5eed0000-0000-4000-8000-000000000002'
const press = fileURLToPath(new URL('..', import.meta.url))

function bank() {
  const state = { minute:0, lose:false, asks:0, tape:[], ops:[], transfers:0, asked:[], served:[], tried:[], keys:[] }
  const call = op => {
    state.tape.push(state.minute+op)
    state.ops.push(op)
    const [status, token] = authenticate(state.tape.join(','), auth.accessMinutes, auth.refreshMinutes).split(';').at(-1).split(',')
    return status === 'ok' ? { accessToken:'until-'+(state.minute + auth.accessMinutes), refreshToken:token, user:{} } : null
  }
  const json = (res, status, body = {}) => { res.writeHead(status, { 'Content-Type':'application/json' }); res.end(JSON.stringify(body)) }
  // Answer a refresh only once every request of the step has been turned away, as overlapping requests are.
  const refresh = async (token, res) => {
    while (state.asked.length % state.asks) await new Promise(resolve => setTimeout(resolve, 5))
    await new Promise(resolve => setTimeout(resolve, 50))
    const reply = call('R'+token)
    if (!reply) json(res, 401)
    else if (state.lose) res.destroy()
    else json(res, 200, reply)
  }
  const server = createServer(async (req, res) => {
    let text = ''
    for await (const chunk of req) text += chunk
    const body = text ? JSON.parse(text) : {}, path = req.url.split('?')[0]
    if (path === '/api/auth/login') return json(res, 200, call('I'))
    if (path === '/api/auth/refresh') return refresh(body.refreshToken, res)
    state.asked.push(path)
    const key = req.headers['idempotency-key']
    if (key) state.tried.push(key)
    const until = /^Bearer until-(\d+)$/.exec(req.headers.authorization ?? '')?.[1]
    if (until === undefined || state.minute >= +until) return json(res, 401)
    state.served.push(path)
    if (path === '/api/auth/logout') { call('O'); return json(res, 204) }
    if (path === '/api/transactions/transfer') {
      state.transfers++
      state.keys.push(key)
      return json(res, 201, { id:'receipt', status:'COMPLETED', transactionType:'TRANSFER_OUT', accountId:body.fromAccountId, recipientAccountId:body.toAccountId, amount:body.amount })
    }
    json(res, 200, [])
  })
  return { state, server }
}

test('the front end signs out, refreshes and pays exactly as the browser model says', { timeout:30000 }, async () => {
  const { state, server } = bank()
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  try {
    const { outputFiles:[{ text }] } = await build({
      stdin:{ resolveDir:press+'../frontend/src/services', contents:`
        export { authService } from './authService'
        export { accountService } from './accountService'
        export { analyticsService } from './analyticsService'
        export { transactionService } from './transactionService'
        export { readJournal, transact } from './unansweredTransactions'` },
      bundle:true, write:false, platform:'node', format:'cjs', nodePaths:[press+'node_modules'],
      define:{ 'import.meta.env.VITE_API_URL':JSON.stringify('http://127.0.0.1:'+server.address().port+'/api') }
    })
    const device = () => {
      const saved = new Map(), window = { location:{ href:'/transfer' } }, module = { exports:{} }
      const localStorage = { getItem:k => saved.get(k) ?? null, setItem:(k, v) => saved.set(k, String(v)), removeItem:k => saved.delete(k) }
      // One tab a device, so its locks are always free.
      const navigator = { locks:{ request:async (name, work) => work() } }
      new Function('require', 'module', 'exports', 'localStorage', 'window', 'navigator', text)(createRequire(import.meta.url), module, module.exports, localStorage, window, navigator)
      return { ...module.exports, saved, window }
    }
    const today = sessionRuns.filter(run => run.settings.share), seen = new Set(today.flatMap(run => run.steps.map(s => s.act+' '+s.status)))
    for (const kind of ['p swapped','p lost','p refused','c swapped','c lost','c refused','r swapped','r lost','r refused','o out','o lost']) assert.ok(seen.has(kind), kind)
    for (const run of today) {
      Object.assign(state, { tape:[], transfers:0 })
      const devices = { L:device(), P:device() }, used = new Set()
      for (const step of run.steps) {
        const app = devices[step.device], label = run.path+' at '+clock(step.at)
        Object.assign(state, { minute:step.at * SLOT, lose:step.lost, asks:ASKS[step.act].length, ops:[], asked:[], served:[], tried:[], keys:[] })
        app.window.location.href = '/transfer'
        let decision
        const sent = {
          // AuthContext saves the tokens after a sign-in and drops them after a sign-out.
          i:async () => { const r = await app.authService.login({}); app.saved.set('accessToken', r.accessToken); app.saved.set('refreshToken', r.refreshToken); app.saved.set('sessionUser', 'jo') },
          o:async () => { try { await app.authService.logout() } finally { for (const k of ['sessionUser','accessToken','refreshToken']) app.saved.delete(k) } },
          r:async () => [await app.authService.getCurrentUser()],
          // React Query asks once more after an error.
          c:() => Promise.allSettled([() => app.accountService.getAccounts(), () => app.analyticsService.getSummary(),
            () => app.transactionService.getTransactions({ size:5 })].map(ask => ask().catch(ask))).then(all => all.filter(r => r.status === 'fulfilled')),
          // The Transfer page's payment, with everything the app does until it has an answer.
          p:async () => {
            const request = { action:'transfer', data:{ fromAccountId:CHECKING, toAccountId:CAFE, amount:60 } }
            await app.transact('jo', (_, answer) => { decision = answer }, { request, revision:app.readJournal().revision })
            return decision?.receipt ? [decision.receipt] : []
          }
        }
        // Without tokens the app is on the sign-in page and has nothing else to send.
        const answered = step.status === 'idle' ? [] : await sent[step.act]().catch(() => []) ?? []
        const asks = step.status === 'idle' ? [] : ASKS[step.act]
        const through = ['ok','swapped','out'].includes(step.status) ? asks.length : 0
        assert.deepEqual([...new Set(state.asked)].sort(), asks, label)
        assert.equal(state.served.length, through, label)
        if ('rcp'.includes(step.act)) assert.equal(answered.length, through, label)
        assert.deepEqual(state.ops, step.calls.map(c => c.op), label)
        assert.equal(+(app.saved.get('refreshToken') ?? 0), step.devices[step.device]?.token ?? 0, label)
        const until = step.devices[step.device]?.until
        assert.equal(app.saved.get('accessToken'), until && 'until-'+until * SLOT, label)
        assert.equal(app.window.location.href, step.status === 'refused' && step.act !== 'p' || step.status === 'lost' && step.act === 'c' ? '/login' : '/transfer', label)
        // One payment has one key, even when it goes out again after a refresh.
        assert.equal(new Set(state.tried).size, asks[0]?.endsWith('/transfer') ? 1 : 0, label)
        assert.deepEqual(state.keys, step.paid ? state.tried.slice(-1) : [], label)
        if (step.paid) assert.ok(!used.has(state.keys[0]) && used.add(state.keys[0]), label)
        // A payment that couldn't renew the sign-in comes back as the form, with the reason. Nothing stays open.
        if (step.act === 'p' && asks.length) {
          assert.equal(decision.reason, step.paid ? undefined : SAYS.payment, label)
          assert.equal(!!decision.draft, !step.paid, label)
          assert.deepEqual(app.readJournal().open, [], label)
        }
        assert.equal(state.transfers * 6000, 50000 - step.checking, label)
      }
    }
  } finally {
    server.closeAllConnections()
    server.close()
  }
})

test('the pages still do what the experiments say around those requests', async () => {
  const { readFile } = await import('node:fs/promises')
  const page = await readFile(press+'../frontend/src/pages/Dashboard.tsx', 'utf8')
  assert.match(page, /= useAccounts\(\);/)
  assert.match(page, /= useAccountSummary\(\);/)
  assert.match(page, /= useTransactions\(\{ size: 5 \}\);/)
  // The balances load again after any answer about a payment.
  assert.match(await readFile(press+'../frontend/src/hooks/useTransactions.ts', 'utf8'), /invalidateQueries\(\{ queryKey: \['accounts'\] \}\)/)
  // What Cached total says it does today: a live balance, with this month's figures from the saved summary.
  assert.match(page, /const totalBalance = accounts\?\.reduce\(\(sum, account\) => sum \+ account\.balance, 0\) \|\| 0;/)
  assert.match(page, /const totalExpenses = summary\?\.thisMonthSpending \|\| 0;/)
  // Signed out relies on these: the Dashboard's one retry, and a reload that keeps its tokens when the server is silent.
  assert.match(await readFile(press+'../frontend/src/App.tsx', 'utf8'), /\bretry: 1,/)
  const context = await readFile(press+'../frontend/src/context/AuthContext.tsx', 'utf8')
  assert.equal(context.split("localStorage.removeItem('refreshToken')").length, 2)
  assert.match(context, /if \(active\) setSessionUnavailable\(!!localStorage\.getItem\('accessToken'\)\);/)
  const route = await readFile(press+'../frontend/src/components/common/ProtectedRoute.tsx', 'utf8')
  assert.match(route, /if \(sessionUnavailable\) return <SignInUnavailable \/>;/)
  assert.ok(route.includes(SAYS.reload) && route.includes('<Button onClick={retrySession}>Try again</Button>'))
})
