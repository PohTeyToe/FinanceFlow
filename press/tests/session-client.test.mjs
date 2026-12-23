// Runs FinanceFlow's own front-end services (axios, interceptors and all) through the shared
// examples. The local server answers with the Java session methods on the timeline's clock.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { authenticate } from '../engine/target/machine.js'
import auth from '../engine/target/auth.json' with { type: 'json' }
import { SLOT, clock } from '../src/session.js'
import { sessionRuns } from './session-fixtures.mjs'

const press = fileURLToPath(new URL('..', import.meta.url))

function bank() {
  const state = { minute:0, lose:false, together:1, tape:[], ops:[], transfers:0, unexpected:[] }
  let waiting = []
  const call = op => {
    state.tape.push(state.minute+op)
    state.ops.push(op)
    const [status, token] = authenticate(state.tape.join(','), auth.accessMinutes, auth.refreshMinutes).split(';').at(-1).split(',')
    return status === 'ok' ? { accessToken:'until-'+(state.minute + auth.accessMinutes), refreshToken:token, user:{} } : null
  }
  const json = (res, status, body = {}) => { res.writeHead(status, { 'Content-Type':'application/json' }); res.end(JSON.stringify(body)) }
  // Answer refreshes only once every request of the step has asked for one, as overlapping requests do.
  const flush = () => {
    for (const { token, res } of waiting.splice(0)) {
      const reply = call('R'+token)
      if (!reply) json(res, 401)
      else if (state.lose) res.destroy()
      else json(res, 200, reply)
    }
  }
  const server = createServer(async (req, res) => {
    let text = ''
    for await (const chunk of req) text += chunk
    const body = text ? JSON.parse(text) : {}, path = req.url.split('?')[0]
    if (path === '/api/auth/login') return json(res, 200, call('I'))
    if (path === '/api/auth/refresh') {
      waiting.push({ token:body.refreshToken, res })
      if (waiting.length === state.together) flush()
      return
    }
    const until = /^Bearer until-(\d+)$/.exec(req.headers.authorization ?? '')?.[1]
    if (until === undefined || state.minute >= +until) return json(res, 401)
    if (path === '/api/auth/logout') { call('O'); return json(res, 204) }
    if (path === '/api/transactions/transfer') { state.transfers++; return json(res, 201) }
    if (!['/api/auth/me','/api/accounts','/api/analytics/summary'].includes(path)) state.unexpected.push(path)
    json(res, 200, [])
  })
  return { state, server }
}

test('the front end signs out, refreshes and pays exactly as the browser model says', async () => {
  const { state, server } = bank()
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  try {
    const { outputFiles:[{ text }] } = await build({
      stdin:{ resolveDir:press+'../frontend/src/services', contents:`
        export { authService } from './authService'
        export { accountService } from './accountService'
        export { analyticsService } from './analyticsService'
        export { transactionService } from './transactionService'` },
      bundle:true, write:false, platform:'node', format:'cjs', nodePaths:[press+'node_modules'],
      define:{ 'import.meta.env.VITE_API_URL':JSON.stringify('http://127.0.0.1:'+server.address().port+'/api') }
    })
    const device = () => {
      const saved = new Map(), window = { location:{ href:'/transfer' } }, module = { exports:{} }
      const localStorage = { getItem:k => saved.get(k) ?? null, setItem:(k, v) => saved.set(k, String(v)), removeItem:k => saved.delete(k) }
      new Function('require', 'module', 'exports', 'localStorage', 'window', text)(createRequire(import.meta.url), module, module.exports, localStorage, window)
      return { ...module.exports, saved, window }
    }
    const asBuilt = sessionRuns.filter(run => !run.settings.share)
    assert.ok(asBuilt.some(run => run.steps.some(s => s.status === 'overlap')))
    for (const run of asBuilt) {
      Object.assign(state, { tape:[], transfers:0 })
      const devices = { L:device(), P:device() }
      for (const step of run.steps) {
        const app = devices[step.device], label = run.path+' at '+clock(step.at)
        Object.assign(state, { minute:step.at * SLOT, lose:step.lost, together:step.act === 'c' ? 2 : 1, ops:[] })
        app.window.location.href = '/transfer'
        const sent = {
          // AuthContext saves the tokens after a sign-in and drops them after a sign-out.
          i:async () => { const r = await app.authService.login({}); app.saved.set('accessToken', r.accessToken); app.saved.set('refreshToken', r.refreshToken) },
          o:async () => { try { await app.authService.logout() } finally { app.saved.clear() } },
          r:() => app.authService.getCurrentUser(),
          c:() => Promise.allSettled([app.accountService.getAccounts(), app.analyticsService.getSummary()]),
          p:() => app.transactionService.transfer({})
        }
        // Without tokens the app is on the sign-in page and has nothing else to send.
        if (step.status !== 'idle') await sent[step.act]().catch(() => {})
        assert.deepEqual(state.ops, step.calls.map(c => c.op), label)
        assert.equal(+(app.saved.get('refreshToken') ?? 0), step.devices[step.device]?.token ?? 0, label)
        assert.equal(app.window.location.href, ['lost','refused','overlap'].includes(step.status) ? '/login' : '/transfer', label)
        assert.equal(state.transfers * 6000, 50000 - step.checking, label)
      }
    }
    assert.deepEqual(state.unexpected, [])
  } finally {
    server.closeAllConnections()
    server.close()
  }
})

test('the Dashboard still asks for the accounts and the summary at once', async () => {
  const { readFile } = await import('node:fs/promises')
  const page = await readFile(press+'../frontend/src/pages/Dashboard.tsx', 'utf8')
  assert.match(page, /= useAccounts\(\);/)
  assert.match(page, /= useAccountSummary\(\);/)
})
