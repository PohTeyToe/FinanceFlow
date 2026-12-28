// Against a disposable, running FinanceFlow stack. Only drop or delay traffic after it leaves the UI.
// Every receipt, cancellation, balance and ledger entry comes from the real bank.
const { test, expect } = require('@playwright/test')
const { randomUUID } = require('node:crypto')
const site = 'http://localhost:3000'
const api = site + '/api'
const settle = api + '/transactions/settle'
const button = (page, name) => page.getByRole('button', { name, exact: true })
const wait = page => page.getByText(/Waiting for the bank/)
const unknown = page => page.getByText(/can’t reach the bank/)
const refused = page => page.getByText(/wasn’t made. No money moved/)
const open = page => page.evaluate(() => JSON.parse(localStorage.unansweredTransfers).open)
const transfer = api + '/transactions/transfer'

test.afterEach(async ({ page }, info) => {
  if (info.status !== 'passed') await page.screenshot({ path: 'pictures/error-' + info.title + '.png' }).catch(() => {})
})

async function picture(page, name) {
  await page.waitForTimeout(300)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  const notice = page.locator('main > [role=alert]').first()
  if (await notice.isVisible()) {
    const header = await page.locator('header').boundingBox()
    const box = await notice.boundingBox()
    expect(box.y).toBeGreaterThanOrEqual(header.y + header.height)
    expect(box.y + box.height).toBeLessThanOrEqual(page.viewportSize().height)
  }
  await page.screenshot({ path: 'pictures/' + name + '.png', animations: 'disabled' })
}

async function person(request, firstName = 'Robin') {
  const email = randomUUID() + '@example.com'
  const password = 'river-demo-123'
  const registration = await request.post(api + '/auth/register', { data: { firstName, lastName: 'Example', email, password } })
  expect(registration.status()).toBe(201)
  const { accessToken, user, expiresIn } = await registration.json()
  const headers = { Authorization: 'Bearer ' + accessToken }
  async function account(accountName, accountType, initialDeposit) {
    const response = await request.post(api + '/accounts', { headers, data: { accountName, accountType, initialDeposit } })
    expect(response.status()).toBe(201)
    return (await response.json()).id
  }
  const checking = await account('Everyday Checking', 'CHECKING', 5000)
  const savings = await account('Rainy Day', 'SAVINGS', 0)
  async function verify(id, balance, count) {
    const a = await request.get(api + '/accounts/' + id, { headers })
    expect((await a.json()).balance).toBe(balance)
    const history = await request.get(api + '/transactions?accountId=' + id, { headers })
    expect((await history.json()).totalElements).toBe(count)
  }
  /** The accounts in the order the bank lists them. */
  async function listed() {
    const accounts = await request.get(api + '/accounts', { headers })
    return (await accounts.json()).map(account => account.id)
  }
  async function login(page, landing = 'Welcome back, ' + firstName) {
    await page.locator('input[name=email]').fill(email)
    await page.locator('input[name=password]').fill(password)
    await button(page, 'Sign In').click()
    await expect(page.getByText(landing)).toBeVisible()
  }
  async function close(id) {
    expect((await request.delete(api + '/accounts/' + id, { headers })).ok()).toBe(true)
  }
  async function drain() {
    const reply = await request.post(api + '/transactions/withdraw', {
      headers: { ...headers, 'Idempotency-Key': randomUUID() }, data: { accountId: checking, amount: 4950 },
    })
    expect(reply.status()).toBe(201)
  }
  async function renew() {
    const session = await request.post(api + '/auth/login', { data: { email, password } })
    headers.Authorization = 'Bearer ' + (await session.json()).accessToken
  }
  return { id: user.id, checking, savings, verify, listed, login, close, drain, expiresIn, renew }
}

async function navigate(page, name) {
  if (page.viewportSize().width === 390) {
    await button(page, 'Menu').click()
    await page.getByRole('menuitem', { name, exact: true }).click()
  } else {
    await button(page, name).click()
  }
  await expect(page).toHaveURL(new RegExp('/' + name.toLowerCase() + '$'))
}

async function prepare(page, action = 'transfer', amount = 40, source = /Everyday Checking/) {
  const pick = async (field, name) => {
    await page.getByRole('combobox', { name: field }).click()
    await page.getByRole('option', { name }).click()
  }
  if (action === 'transfer') {
    await pick('From Account', source)
    await pick('To Account', /Rainy Day/)
    await button(page, 'Continue').click()
    await page.getByRole('spinbutton').fill(String(amount))
    await button(page, 'Continue').click()
    return button(page, 'Confirm Transfer')
  }
  const label = action === 'deposit' ? 'Deposit' : 'Withdraw'
  await button(page, label).click()
  await pick('Account', source)
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('spinbutton').fill(String(amount))
  return button(dialog, label)
}

async function start(page, request, width, action = 'transfer') {
  page.setDefaultTimeout(7000)
  await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
  const owner = await person(request)
  await page.goto(site + '/login')
  await owner.login(page)
  await expect(page.getByText('$5,000.00', { exact: true }).first()).toBeVisible()
  await navigate(page, action === 'transfer' ? 'Transfer' : 'Transactions')
  return owner
}

async function logout(page) {
  await page.locator('header .avatar:visible, header .mobile-menu:visible').click()
  await page.getByRole('menuitem', { name: 'Logout' }).click()
  await expect(button(page, 'Sign In')).toBeVisible()
}

function scenario(action, width) {
  const tag = action + '-' + width
  const moving = action === 'transfer'
  const deposit = action === 'deposit'
  const balance = deposit ? 5040 : 4960
  const destination = moving ? 'Transfer' : 'Transactions'
  const endpoint = api + '/transactions/' + action
  test(tag, async ({ page, request, context }) => {
    const owner = await start(page, request, width, action)
    const sent = []
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('request', req => { if (req.url() === endpoint) sent.push(req.headers()['idempotency-key']) })
    const send = await prepare(page, action)
    const received = Promise.withResolvers()
    const release = Promise.withResolvers()
    await page.route(endpoint, async route => {
      const reply = await route.fetch()
      received.resolve(reply)
      await release.promise
      await route.abort('connectionreset')
    }, { times: 1 })
    await page.route(settle, route => route.abort('failed'))
    await send.click()
    const real = await received.promise
    expect(real.status()).toBe(201)
    const receipt = await real.json()
    expect(receipt.balanceAfter).toBe(balance)
    await expect(wait(page)).toBeVisible()
    await expect(button(page, 'Back')).toHaveCount(0)
    await expect(page.getByRole('spinbutton')).toHaveCount(0)
    await picture(page, tag + '-1-slow')
    await navigate(page, 'Dashboard')
    await expect(wait(page)).toBeVisible()
    await navigate(page, destination)
    await expect(wait(page)).toBeVisible()
    release.resolve()
    await expect(unknown(page)).toBeVisible()
    await picture(page, tag + '-2-missing')
    await owner.verify(owner.checking, balance, 1)
    await navigate(page, 'Accounts')
    await expect(unknown(page)).toBeVisible()
    await navigate(page, 'Analytics')
    await expect(unknown(page)).toBeVisible()
    await navigate(page, 'Transactions')
    await expect(button(page, 'Deposit')).toBeDisabled()
    await expect(button(page, 'Withdraw')).toBeDisabled()
    await navigate(page, 'Transfer')
    await expect(page.getByRole('combobox')).toHaveCount(0)
    await page.reload()
    await expect(unknown(page)).toBeVisible()
    await page.evaluate(() => {
      const now = Date.now()
      Date.now = () => now + 172800000
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await expect(unknown(page)).toBeVisible()
    expect((await open(page))[0].key).toBe(sent[0])
    await logout(page)
    await owner.login(page)
    await expect(unknown(page)).toBeVisible()
    await picture(page, tag + '-3-signed-in-again')
    await navigate(page, destination)
    await page.unroute(settle)
    const response = page.waitForResponse(reply => reply.url() === settle && reply.status() === 201)
    await button(page, 'Check now').click()
    const checked = await response
    expect(await checked.json()).toEqual(receipt)
    expect(checked.request().headers()['idempotency-key']).toBe(sent[0])
    await expect(page.getByText(moving ? /\$40.00 has been transferred/ : /went through/)).toBeVisible()
    await picture(page, tag + '-4-receipt')
    expect(sent).toHaveLength(1)
    expect(await open(page)).toEqual([])
    await owner.verify(owner.checking, balance, 1)
    if (moving) {
      await owner.verify(owner.savings, 40, 1)
      await button(page, 'Make Another Transfer').click()
    }
    const offline = await prepare(page, action, 15)
    await context.setOffline(true)
    await offline.click()
    await expect(page.getByText(/You’re offline/)).toBeVisible()
    await picture(page, tag + '-5-offline')
    await context.setOffline(false)
    await expect(refused(page)).toBeVisible()
    await picture(page, tag + '-6-cancelled')
    await owner.verify(owner.checking, balance, 1)
    const stale = await prepare(page, action, 20, deposit ? /Rainy Day/ : /Everyday Checking/)
    if (deposit) await owner.close(owner.savings)
    else await owner.drain()
    const refusal = page.waitForResponse(reply => reply.url() === endpoint)
    await stale.click()
    const result = await refusal
    expect(result.status()).toBe(deposit ? 404 : 400)
    expect((await result.json()).outcome).toBe('REFUSED')
    await expect(refused(page)).toBeVisible()
    await picture(page, tag + '-7-refused')
    await owner.verify(owner.checking, deposit ? balance : 10, deposit ? 1 : 2)
    expect(await open(page)).toEqual([])
    expect(new Set(sent).size).toBe(sent.length)
    expect(errors).toEqual([])
  })
}

scenario('deposit', 1280)
scenario('withdraw', 1280)
scenario('transfer', 1280)
scenario('deposit', 390)
scenario('withdraw', 390)
scenario('transfer', 390)

test('a late 429 cannot erase a paid transfer or let a second tab send', async ({ page, request, context }) => {
  const owner = await start(page, request, 1280)
  const other = await context.newPage()
  await other.goto(site + '/transfer')
  const a = await prepare(page)
  const b = await prepare(other)
  const sends = []
  const checks = []
  context.on('request', req => {
    if (req.url() === transfer) sends.push(req.headers()['idempotency-key'])
    if (req.url() === settle) checks.push(req.headers()['idempotency-key'])
  })
  // Queue both confirms from the same revision before either tab can write.
  await page.evaluate(() => new Promise(ready => {
    navigator.locks.request('financeflow-money', () => new Promise(release => {
      window.unlock = release
      ready()
    }))
  }))
  const paid = Promise.withResolvers()
  const release = Promise.withResolvers()
  await context.route(transfer, async route => {
    const receipt = await route.fetch()
    paid.resolve(receipt)
    await release.promise
    await route.fulfill({ status: 429, json: { message: 'Too many requests' } })
  })
  await context.route(settle, route => route.abort('connectionreset'))
  await Promise.all([a.click(), b.click()])
  await page.evaluate(() => window.unlock())
  expect((await paid.promise).status()).toBe(201)
  await expect(wait(other)).toBeVisible()
  expect(checks).toHaveLength(0)
  release.resolve()
  await expect(unknown(page)).toBeVisible()
  await expect(unknown(other)).toBeVisible()
  expect((await open(page))[0].key).toBe(sends[0])
  await picture(other, 'tabs-late-429')
  await context.unroute(settle)
  await button(other, 'Check now').click()
  await expect(unknown(page)).toHaveCount(0)
  await expect(page.getByText(/went through/)).toBeVisible()
  expect(await open(page)).toEqual([])
  expect(sends).toHaveLength(1)
  expect(new Set(checks)).toEqual(new Set(sends))
  await owner.verify(owner.checking, 4960, 1)
})

test('a confirmation prepared in another tab is retired when the first tab settles', async ({ page, request, context }) => {
  const owner = await start(page, request, 390)
  const other = await context.newPage()
  await other.setViewportSize(page.viewportSize())
  await other.goto(site + '/transfer')
  const stale = await prepare(other)
  await expect(stale).toBeVisible()
  await page.route(transfer, async route => {
    await route.fetch()
    await route.abort('failed')
  })
  await context.route(settle, route => route.abort('failed'))
  await (await prepare(page)).click()
  await expect(unknown(other)).toBeVisible()
  await expect(stale).toHaveCount(0)
  await context.unroute(settle)
  await button(page, 'Check now').click()
  await expect(other.getByText(/went through/)).toBeVisible()
  await expect(stale).toHaveCount(0)
  await expect(other.getByRole('combobox', { name: 'From Account' })).toHaveText('')
  await picture(other, 'tabs-resolved-elsewhere')
  await owner.verify(owner.checking, 4960, 1)
})

test('a lost receipt is still returned after closing the source', async ({ page, request }) => {
  const owner = await start(page, request, 390)
  const sent = Promise.withResolvers()
  const release = Promise.withResolvers()
  await page.route(transfer, async route => {
    const reply = await route.fetch()
    sent.resolve(reply)
    await release.promise
    await route.abort('failed')
  })
  await (await prepare(page, 'transfer', 5000)).click()
  expect((await sent.promise).status()).toBe(201)
  await owner.close(owner.checking)
  release.resolve()
  await expect(page.getByText(/\$5,000.00 has been transferred/)).toBeVisible()
  await owner.verify(owner.savings, 5000, 1)
  await picture(page, 'closed-account-receipt')
})

// Hold a genuine reply at the browser boundary. The bank has already decided.
async function hold(page, url, drop = false) {
  const arrived = Promise.withResolvers()
  const release = Promise.withResolvers()
  await page.route(url, async route => {
    const response = await route.fetch()
    arrived.resolve(response)
    await release.promise
    if (drop) await route.abort('connectionreset')
    else await route.fulfill({ response })
  }, { times: 1 })
  return { arrived: arrived.promise, release: release.resolve }
}

const receiptHistory = url => url.pathname === '/api/transactions' && url.searchParams.has('endDate')
const receiptHeading = page => page.getByRole('heading', { name: 'Transfer Successful!' })

async function confirmedTransfer(page) {
  await expect(receiptHeading(page)).toBeVisible()
  await expect(page.getByText('$40.00 has been transferred from Everyday Checking to Rainy Day.')).toBeVisible()
}

async function checkingEntries(page) {
  await expect(page.getByText('Checking both accounts…')).toBeVisible()
  await confirmedTransfer(page)
  await expect(button(page, 'Make Another Transfer')).toHaveCount(0)
  await expect(page.getByText('Moved once')).toHaveCount(0)
}

test('a slow lookup keeps the confirmed transfer and amount visible until both entries arrive', async ({ page, request }) => {
  const owner = await start(page, request, 1440)
  const send = await prepare(page)
  const lookup = await hold(page, receiptHistory)
  await send.click()
  expect((await lookup.arrived).status()).toBe(200)
  await checkingEntries(page)
  await picture(page, 'confirmed-during-lookup')
  lookup.release()
  await expect(page.getByText('Moved once')).toBeVisible()
  await confirmedTransfer(page)
  await expect(button(page, 'Make Another Transfer')).toBeVisible()
  await owner.verify(owner.checking, 4960, 1)
  await owner.verify(owner.savings, 40, 1)
})

test('a failed lookup and a keyboard recheck keep the confirmed transfer on screen', async ({ page, request }) => {
  const owner = await start(page, request, 390)
  const send = await prepare(page)
  // Lose the initial lookup and its automatic retry. The bank's decision
  // and both entries remain intact.
  await page.route(receiptHistory, route => route.abort('connectionreset'), { times: 2 })
  await send.click()
  await checkingEntries(page)
  const check = button(page, 'Check entries')
  await expect(check).toBeVisible()
  await confirmedTransfer(page)
  await expect(page.getByText('Moved once')).toHaveCount(0)
  const read = await hold(page, receiptHistory)
  await check.press('Enter')
  expect((await read.arrived).status()).toBe(200)
  await expect(check).toBeFocused()
  await expect(check).toHaveAttribute('aria-disabled', 'true')
  await checkingEntries(page)
  await picture(page, 'confirmed-during-recheck')
  read.release()
  await expect(receiptHeading(page)).toBeFocused()
  await expect(page.getByText('Moved once')).toBeVisible()
  await confirmedTransfer(page)
  await owner.verify(owner.checking, 4960, 1)
  await owner.verify(owner.savings, 40, 1)
})

test('a ledger that never answers cannot hide confirmation or offer another transfer during lookup', async ({ page, request }) => {
  // Both GETs reach the browser's 15-second timeout. Leave the payment alone.
  test.setTimeout(55000)
  const owner = await start(page, request, 390)
  const send = await prepare(page)
  let reads = 0
  await page.route(receiptHistory, () => { reads++ })
  await send.click()
  await checkingEntries(page)
  await expect.poll(() => reads, { timeout: 23000 }).toBe(2)
  await checkingEntries(page)
  await expect(button(page, 'Check entries')).toBeVisible({ timeout: 20000 })
  await confirmedTransfer(page)
  await expect(page.getByText('Checking both accounts…')).toHaveCount(0)
  await expect(page.getByText('Moved once')).toHaveCount(0)
  await owner.renew()
  await owner.verify(owner.checking, 4960, 1)
  await owner.verify(owner.savings, 40, 1)
})

test('Robin returns to a paid transfer after Sam signs in', async ({ page, request, context }) => {
  const robin = await start(page, request, 1280)
  const sam = await person(request, 'Sam')
  const other = await context.newPage()
  await other.goto(site + '/dashboard')
  await expect(other.getByText(/Welcome back, Robin/)).toBeVisible()
  const lost = await hold(page, transfer, true)
  const delayedCheck = await hold(page, settle)
  await (await prepare(page)).click()
  expect((await lost.arrived).status()).toBe(201)
  lost.release()
  expect((await delayedCheck.arrived).status()).toBe(201)
  const pending = await open(page)
  expect(pending[0].userId).toBe(robin.id)
  await logout(other)
  await expect(button(page, 'Sign In')).toBeVisible()
  const calls = []
  page.on('request', req => { if (req.url().startsWith(api)) calls.push(req.url()) })
  await sam.login(other)
  delayedCheck.release()
  await page.bringToFront()
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect(page.getByText(/Robin|\$4,960|wasn’t made|can’t reach the bank/)).toHaveCount(0)
  await expect(other.getByText(/Robin|wasn’t made|can’t reach the bank/)).toHaveCount(0)
  await picture(page, 'tabs-logged-out')
  await picture(other, 'tabs-switched')
  expect(calls).toEqual([])
  expect(await open(page)).toEqual(pending)
  await logout(other)
  const answer = page.waitForResponse(r => r.url() === settle)
  await robin.login(page, 'Transfer Successful!')
  expect((await (await answer).json()).amount).toBe(40)
  await expect(page.getByText(/\$40.00 has been transferred/)).toBeVisible()
  expect(await open(page)).toEqual([])
  await robin.verify(robin.checking, 4960, 1)
  await sam.verify(sam.checking, 5000, 0)
  await picture(page, 'tabs-robin-returned')
})

test('Sam owns the unanswered transfer after a switch and reload', async ({ page, request, context }) => {
  const robin = await start(page, request, 390)
  const stale = await prepare(page)
  const sam = await person(request, 'Sam')
  const other = await context.newPage()
  await other.goto(site + '/login')
  await sam.login(other)
  await expect(button(page, 'Sign In')).toBeVisible()
  await expect(stale).toHaveCount(0)
  await navigate(other, 'Transfer')
  await other.route(settle, route => route.abort('failed'))
  const lost = await hold(other, transfer, true)
  await (await prepare(other)).click()
  expect((await lost.arrived).status()).toBe(201)
  lost.release()
  await expect(unknown(other)).toBeVisible()
  expect((await open(other))[0].userId).toBe(sam.id)
  await expect(page.getByText(/Robin|Sam|went through|can’t reach the bank/)).toHaveCount(0)
  await other.unroute(settle)
  await other.reload()
  await expect(other.getByText(/\$40.00 has been transferred/)).toBeVisible()
  expect(await open(other)).toEqual([])
  await robin.verify(robin.checking, 5000, 0)
  await sam.verify(sam.checking, 4960, 1)
  await picture(other, 'tabs-sam-returned')
})

test('a slow transfer stays in progress across pages and tabs', async ({ page, request, context }) => {
  const robin = await start(page, request, 390)
  const other = await context.newPage()
  await other.goto(site + '/transfer')
  const checks = []
  context.on('request', req => { if (req.url() === settle) checks.push(req.url()) })
  const slow = await hold(page, transfer)
  await (await prepare(page)).click()
  expect((await slow.arrived).status()).toBe(201)
  await navigate(page, 'Dashboard')
  await navigate(page, 'Transfer')
  await expect(wait(page)).toBeVisible()
  await expect(wait(other)).toBeVisible()
  await expect(unknown(other)).toHaveCount(0)
  await expect(page.getByText(/your balances will be/)).toHaveCount(0)
  await expect(button(page, 'Confirm Transfer')).toHaveCount(0)
  await picture(other, 'tabs-ordinary-slow')
  expect(checks).toEqual([])
  slow.release()
  await expect(page.getByText(/\$40.00 has been transferred/)).toBeVisible()
  await expect(other.getByText(/went through/)).toBeVisible()
  await robin.verify(robin.checking, 4960, 1)
  await button(page, 'Make Another Transfer').click()
  await (await prepare(page)).click()
  await expect(page.getByText(/\$40.00 has been transferred/)).toBeVisible()
  await robin.verify(robin.checking, 4920, 2)
})

test('a refusal while away explains why on return', async ({ page, request }) => {
  const robin = await start(page, request, 390)
  const send = await prepare(page, 'transfer', 100)
  await robin.drain()
  const slow = await hold(page, transfer)
  await send.click()
  expect((await slow.arrived).status()).toBe(400)
  await navigate(page, 'Dashboard')
  slow.release()
  await expect(refused(page)).toBeVisible()
  await navigate(page, 'Transfer')
  await expect(page.getByText(/There wasn’t enough money/)).toBeVisible()
  await picture(page, 'away-refusal')
  await robin.verify(robin.checking, 50, 1)
})

test('full browser storage prevents a send', async ({ page, request }) => {
  const robin = await start(page, request, 390)
  const send = await prepare(page)
  const calls = []
  page.on('request', req => { if ([transfer, settle].includes(req.url())) calls.push(req.url()) })
  await page.evaluate(() => {
    const write = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key === 'unansweredTransfers') throw new DOMException('Full', 'QuotaExceededError')
      write.call(this, key, value)
    }
  })
  await send.click()
  await expect(page.getByText(/browser couldn’t save the request/)).toBeVisible()
  await expect(refused(page)).toHaveCount(0)
  await picture(page, 'storage-full')
  expect(calls).toEqual([])
  await robin.verify(robin.checking, 5000, 0)
})

test('an expired token and a clock three days behind keep the paid key', async ({ page, request, context }) => {
  const robin = await start(page, request, 1280)
  const other = await context.newPage()
  await other.goto(site + '/transfer')
  test.setTimeout(50000)
  test.skip(robin.expiresIn > 30, 'Start the disposable auth service with JWT_EXPIRATION=25000')
  const send = await prepare(page)
  // Let the actual token expire after commit but before the lost reply prompts a check.
  await page.waitForTimeout((robin.expiresIn - 8) * 1000)
  const lost = await hold(page, transfer, true)
  await send.click()
  expect((await lost.arrived).status()).toBe(201)
  await page.waitForTimeout(8500)
  await page.evaluate(() => {
    const now = Date.now()
    Date.now = () => now - 3 * 86400000
  })
  const refreshed = page.waitForResponse(r => r.url() === api + '/auth/refresh')
  lost.release()
  expect((await refreshed).status()).toBe(200)
  await robin.renew()
  await expect(page.getByText(/\$40.00 has been transferred/)).toBeVisible()
  await expect(other.getByText(/went through/)).toBeVisible()
  await robin.verify(robin.checking, 4960, 1)
  expect(await open(page)).toEqual([])
})

test('server error followed by a recorded refusal', async ({ page, request }) => {
  const robin = await start(page, request, 1280)
  const send = await prepare(page, 'transfer', 100)
  await robin.drain()
  await page.route(transfer, async route => {
    const response = await route.fetch()
    expect(response.status()).toBe(400)
    await route.fulfill({ status: 503, json: { message: 'Service unavailable' } })
  })
  const answer = page.waitForResponse(r => r.url() === settle)
  await send.click()
  expect((await (await answer).json()).outcome).toBe('REFUSED')
  await expect(page.getByText(/There wasn’t enough money/)).toBeVisible()
  await robin.verify(robin.checking, 50, 1)
  expect(await open(page)).toEqual([])
  await picture(page, 'server-error-refusal')
})

test('without Web Locks a second tab still waits for the original', async ({ page, request, context }) => {
  await context.addInitScript(() => Object.defineProperty(navigator, 'locks', { value: undefined }))
  const robin = await start(page, request, 1280)
  const delayed = await hold(page, transfer)
  const checks = []
  context.on('request', req => { if (req.url() === settle) checks.push(req.url()) })
  await (await prepare(page)).click()
  expect((await delayed.arrived).status()).toBe(201)
  const other = await context.newPage()
  await other.goto(site + '/transfer')
  await expect(wait(other)).toBeVisible()
  expect(checks).toEqual([])
  delayed.release()
  await expect(other.getByText(/went through/)).toBeVisible()
  expect(checks).toEqual([])
  await robin.verify(robin.checking, 4960, 1)
})

// These cases run against the same disposable gateway and bank as the payment scenarios.
async function expire(page, owner) {
  test.setTimeout(50000)
  test.skip(owner.expiresIn > 30, 'Start the disposable auth service with JWT_EXPIRATION=25000')
  await page.waitForTimeout((owner.expiresIn + 1) * 1000)
}

test('without Web Locks two tabs renewing together stay signed in', async ({ page, request, context }) => {
  await context.addInitScript(() => Object.defineProperty(navigator, 'locks', { value: undefined }))
  const owner = await start(page, request, 1280)
  const other = await context.newPage()
  await other.goto(site + '/dashboard')
  await expect(other.getByText(/Welcome back, Robin/)).toBeVisible()
  await expire(page, owner)
  const refresh = api + '/auth/refresh'
  const first = await hold(page, refresh)
  await page.goto(site + '/dashboard')
  expect((await first.arrived).status()).toBe(200)
  const second = other.waitForResponse(r => r.url() === refresh)
  await other.reload()
  expect((await second).status()).toBe(401)
  first.release()
  await expect(other.getByText(/Welcome back, Robin/)).toBeVisible()
  await expect(page.getByText(/Welcome back, Robin/)).toBeVisible()
})

test('logout after expiry clears the refreshed session', async ({ page, request }) => {
  const owner = await start(page, request, 1280)
  await expire(page, owner)
  const refreshed = page.waitForResponse(r => r.url() === api + '/auth/refresh')
  await logout(page)
  expect((await refreshed).status()).toBe(200)
  await page.goto(site + '/dashboard')
  await expect(button(page, 'Sign In')).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('accessToken'))).toBeNull()
})

test('late logout leaves a new person signed in', async ({ page, request, context }) => {
  await start(page, request, 1280)
  const sam = await person(request, 'Sam')
  const other = await context.newPage()
  await other.goto(site + '/login')
  const delayed = await hold(page, api + '/auth/logout')
  const leaving = logout(page)
  await delayed.arrived
  await sam.login(other)
  delayed.release()
  await leaving
  await other.reload()
  await expect(other.getByText('Welcome back, Sam')).toBeVisible()
})

test('a slow receipt reaches a new sign-in in the same tab', async ({ page, request }) => {
  const owner = await start(page, request, 390)
  const slow = await hold(page, transfer)
  await (await prepare(page)).click()
  expect((await slow.arrived).status()).toBe(201)
  await logout(page)
  await owner.login(page)
  await expect(wait(page)).toContainText('$40.00')
  slow.release()
  await expect(page.getByText(/Your \$40.00 transfer went through/)).toBeVisible()
  await expect(wait(page)).toHaveCount(0)
  await navigate(page, 'Transactions')
  await expect(button(page, 'Deposit')).toBeEnabled()
  await expect(button(page, 'Withdraw')).toBeEnabled()
  expect(await open(page)).toEqual([])
  await owner.verify(owner.checking, 4960, 1)
  await picture(page, 'returned-slow-receipt')
})

test('a 401 on the original refreshes and sends the same transfer once', async ({ page, request, context }) => {
  const owner = await start(page, request, 1280)
  const send = await prepare(page)
  const attempts = []
  const renewals = []
  context.on('request', r => { if (r.url() === api + '/auth/refresh') renewals.push(r.url()) })
  page.on('response', r => {
    if ([transfer, settle].includes(r.url())) attempts.push([r.status(), r.request().headers()['idempotency-key'], r.request().postData()])
  })
  await expire(page, owner)
  // Production access tokens last an hour. The cached balance will be stale too.
  await page.evaluate(() => {
    const now = Date.now()
    Date.now = () => now + 3600000
  })
  // A second tab checks the same expired sign-in while the rotation is underway.
  const renewal = await hold(page, api + '/auth/refresh')
  await send.click()
  expect((await renewal.arrived).status()).toBe(200)
  const other = await context.newPage()
  const check = other.waitForResponse(r => r.url() === api + '/auth/me')
  await other.goto(site + '/dashboard')
  expect((await check).status()).toBe(401)
  renewal.release()
  await expect(other.getByText('Welcome back, Robin')).toBeVisible()
  await expect(page.getByText(/\$40.00 has been transferred/)).toBeVisible()
  expect(attempts.map(a => a[0])).toEqual([401, 201])
  expect(renewals).toHaveLength(1)
  expect(attempts[0][1]).toBeTruthy()
  expect(attempts[1].slice(1)).toEqual(attempts[0].slice(1))
  await owner.renew()
  await owner.verify(owner.checking, 4960, 1)
})

for (const action of ['transfer', 'deposit', 'withdraw']) {
  test(action + ' stays filled after sign-in refresh fails', async ({ page, request }) => {
    const owner = await start(page, request, 390, action)
    const submit = await prepare(page, action)
    const checks = []
    page.on('request', r => { if (r.url() === settle) checks.push(r.url()) })
    await page.evaluate(() => {
      const now = Date.now()
      Date.now = () => now + 3600000
      localStorage.setItem('accessToken', 'expired')
    })
    await page.route(api + '/auth/refresh', route => route.fulfill({ status: 503 }), { times: 1 })
    const rejected = page.waitForResponse(r => r.url() === api + '/transactions/' + action)
    await submit.click()
    expect((await rejected).status()).toBe(401)
    const form = action === 'transfer' ? page : page.getByRole('dialog')
    await expect(form.getByText(/couldn’t renew your sign-in/)).toContainText('$40.00')
    await expect(page.getByText(/couldn’t renew your sign-in/)).toHaveCount(1)
    await expect(submit).toBeEnabled()
    expect(checks).toEqual([])
    expect(await open(page)).toEqual([])
    await owner.verify(owner.checking, 5000, 0)
    await picture(page, 'refresh-failed-' + action)
    await submit.click()
    await expect(page.getByText(action === 'transfer' ? /has been transferred/ : /went through/)).toBeVisible()
    await owner.verify(owner.checking, action === 'deposit' ? 5040 : 4960, 1)
  })
}

test('unreadable saved data is set aside and a usable entry survives', async ({ page, request }) => {
  const owner = await start(page, request, 390)
  const lost = await hold(page, transfer, true)
  await page.route(settle, route => route.abort())
  await (await prepare(page)).click()
  expect((await lost.arrived).status()).toBe(201)
  lost.release()
  await expect(unknown(page)).toBeVisible()
  const original = await page.evaluate(() => {
    const saved = JSON.parse(localStorage.unansweredTransfers)
    saved.open.push(null, { action: 'withdraw' })
    return (localStorage.unansweredTransfers = JSON.stringify(saved))
  })
  await page.unroute(settle)
  await page.reload()
  await expect(page.getByText(/check recent transactions/i)).toBeVisible()
  await expect(page.getByText(/\$40.00 has been transferred/)).toBeVisible()
  expect(await page.evaluate(text => Object.values(localStorage).includes(text), original)).toBe(true)
  await picture(page, 'saved-data-damaged')
  await button(page, 'Make Another Transfer').click()
  await expect(page.getByRole('combobox', { name: 'From Account' })).toBeEnabled()
  await owner.verify(owner.checking, 4960, 1)
})

test('a check shows progress and going offline hides Check now', async ({ page, request, context }) => {
  const owner = await start(page, request, 390, 'deposit')
  const lost = await hold(page, api + '/transactions/deposit', true)
  await page.route(settle, route => route.abort())
  await (await prepare(page, 'deposit')).click()
  expect((await lost.arrived).status()).toBe(201)
  lost.release()
  await expect(unknown(page)).toContainText('$40.00')
  await context.setOffline(true)
  await expect(page.getByText(/You’re offline/)).toContainText('$40.00')
  await expect(button(page, 'Check now')).toHaveCount(0)
  await context.setOffline(false)
  await expect(button(page, 'Check now')).toBeEnabled()
  await page.unroute(settle)
  const delayed = await hold(page, settle)
  await button(page, 'Check now').click()
  expect((await delayed.arrived).status()).toBe(201)
  await expect(page.getByText(/Checking with the bank/)).toContainText('$40.00')
  await picture(page, 'checking')
  delayed.release()
  await expect(page.getByText(/Your \$40.00 deposit went through/)).toContainText('Everyday Checking')
  await owner.verify(owner.checking, 5040, 1)
})

for (const fallback of [false, true]) {
  test('a new person waits for another tab using ' + (fallback ? 'IndexedDB' : 'Web Locks'), async ({ page, request, context }) => {
    if (fallback) await context.addInitScript(() => Object.defineProperty(navigator, 'locks', { value: undefined }))
    const robin = await start(page, request, 1280)
    const sam = await person(request, 'Sam')
    const other = await context.newPage()
    await other.goto(site + '/login')
    const held = await hold(page, transfer)
    await (await prepare(page)).click()
    expect((await held.arrived).status()).toBe(201)
    await sam.login(other)
    await navigate(other, 'Transactions')
    await (await prepare(other, 'deposit', 70)).click()
    await expect(other.getByText(/Waiting for the other tab/)).toContainText('$70.00')
    await expect(other.getByText(/\$40.00 transfer|couldn’t save/)).toHaveCount(0)
    await picture(other, 'waiting-' + (fallback ? 'indexeddb' : 'web-locks'))
    held.release()
    await expect(other.getByText(/Your \$70.00 deposit went through/)).toBeVisible()
    expect((await open(other)).map(item => item.userId)).toEqual([robin.id])
    await robin.verify(robin.checking, 4960, 1)
    await sam.verify(sam.checking, 5070, 1)
  })
}

test('signing out withdraws a payment still waiting for another tab', async ({ page, request, context }) => {
  await start(page, request, 1280)
  const sam = await person(request, 'Sam')
  const other = await context.newPage()
  await other.goto(site + '/login')
  const held = await hold(page, transfer)
  await (await prepare(page)).click()
  expect((await held.arrived).status()).toBe(201)
  await sam.login(other)
  await navigate(other, 'Transactions')
  await (await prepare(other, 'deposit', 70)).click()
  await expect(other.getByText(/Waiting for the other tab/)).toContainText('$70.00')
  await logout(other)
  await sam.login(other)
  await navigate(other, 'Transactions')
  // This payment queues behind the withdrawn one, so its receipt proves the first had its turn.
  await (await prepare(other, 'deposit', 30)).click()
  await expect(other.getByText(/Waiting for the other tab/)).toContainText('$30.00')
  held.release()
  await expect(other.getByText(/Your \$30.00 deposit went through/)).toBeVisible()
  await sam.verify(sam.checking, 5030, 1)
})

test('a payment freed while sign-out waits for the server is not sent', async ({ page, request, context }) => {
  await start(page, request, 1280)
  const sam = await person(request, 'Sam')
  const other = await context.newPage()
  await other.goto(site + '/login')
  const held = await hold(page, transfer)
  await (await prepare(page)).click()
  expect((await held.arrived).status()).toBe(201)
  await sam.login(other)
  await navigate(other, 'Transactions')
  await (await prepare(other, 'deposit', 70)).click()
  await expect(other.getByText(/Waiting for the other tab/)).toContainText('$70.00')
  let deposits = 0
  other.on('request', sent => { if (sent.url() === api + '/transactions/deposit') deposits++ })
  const leaving = await hold(other, api + '/auth/logout')
  await button(other, 'Profile and settings').click()
  await other.getByRole('menuitem', { name: 'Logout' }).click()
  await leaving.arrived
  held.release()
  // The deposit queued for this lock first, so its turn is over once we get it.
  await other.evaluate(() => navigator.locks.request('financeflow-money', () => {}))
  expect(deposits).toBe(0)
  leaving.release()
  await expect(button(other, 'Sign In')).toBeVisible()
  await sam.verify(sam.checking, 5000, 0)
})

test('sign-in outage on reload preserves the URL and the pending notice', async ({ page, request }) => {
  const owner = await start(page, request, 390)
  const lost = await hold(page, transfer, true)
  await page.route(settle, route => route.abort())
  await (await prepare(page)).click()
  expect((await lost.arrived).status()).toBe(201)
  lost.release()
  await expect(unknown(page)).toBeVisible()
  await page.route(api + '/auth/me', route => route.fulfill({ status: 503 }))
  await page.reload()
  await expect(page.getByText(/can’t verify your sign-in/)).toContainText('$40.00 transfer')
  await expect(page).toHaveURL(site + '/transfer')
  await expect(page.getByText(/Robin|Everyday Checking/)).toHaveCount(0)
  await picture(page, 'sign-in-unavailable')
  await page.unroute(api + '/auth/me')
  await page.unroute(settle)
  await button(page, 'Try again').click()
  await expect(page.getByText(/\$40.00 has been transferred/)).toBeVisible()
  await owner.verify(owner.checking, 4960, 1)
})

for (const event of ['pageshow', 'visibilitychange']) {
  test(event + ' checks the open key after the page returns', async ({ page, request }) => {
    const owner = await start(page, request, 1280)
    const lost = await hold(page, transfer, true)
    await page.route(settle, route => route.abort())
    await (await prepare(page)).click()
    expect((await lost.arrived).status()).toBe(201)
    lost.release()
    await expect(unknown(page)).toBeVisible()
    const [{ key }] = await open(page)
    await page.unroute(settle)
    const reply = page.waitForResponse(r => r.url() === settle)
    await page.evaluate(type => (type === 'pageshow' ? window : document).dispatchEvent(new Event(type)), event)
    expect((await reply).request().headers()['idempotency-key']).toBe(key)
    await expect(page.getByText(/\$40.00 has been transferred/)).toBeVisible()
    await owner.verify(owner.checking, 4960, 1)
  })
}

/* ---- the first page in two tabs ---- */
const press = page => page.locator('.send')
// On an empty quay Send opens the form.
const fresh = async (page, amount) => {
  await page.goto(site + '/dashboard')
  await press(page).click()
  await page.locator('.slip input').fill(amount)
}
async function pair(page, request) {
  page.setDefaultTimeout(7000)
  await page.setViewportSize({ width: 1440, height: 900 })
  const owner = await person(request)
  await page.goto(site + '/login')
  await owner.login(page)
  await expect(page.locator('.purse.near')).toContainText('$5,000.00')
  return owner
}

test('a form that was open before another tab paid never pays, however often somebody presses', async ({ page, request, context }) => {
  const owner = await pair(page, request)
  const other = await context.newPage()
  for (const tab of [page, other]) await fresh(tab, '27.5')
  const keys = new Set()
  context.on('request', req => { if (req.url() === transfer) keys.add(req.headers()['idempotency-key']) })
  await page.route(transfer, async route => {
    const reply = await route.fetch()
    await new Promise(resolve => setTimeout(resolve, 3700))
    await route.fulfill({ response: reply })
  })
  await press(page).click()
  await other.waitForTimeout(600)
  for (let i = 0; i < 34; i++) {
    await press(other).click()
    await other.waitForTimeout(140)
  }
  await expect(page.locator('.say')).toContainText('You paid once.')
  await expect(other.locator('.count')).toContainText('1 payment')
  expect(keys.size).toBe(1)
  await owner.verify(owner.checking, 4972.5, 1)
  await owner.verify(owner.savings, 27.5, 1)
  // A form opened after that is a new one.
  await button(other, 'New payment').click()
  await other.locator('.slip input').fill('10')
  await press(other).click()
  await expect(other.locator('.purse.near')).toContainText('$4,962.50')
  await owner.verify(owner.checking, 4962.5, 2)
})

test('a tab opened after the bank was paid shows what the bank says, before and after the reply', async ({ page, request, context }) => {
  await pair(page, request)
  await fresh(page, '40')
  const slow = await hold(page, transfer)
  await press(page).click()
  await slow.arrived
  const other = await context.newPage()
  await other.goto(site + '/dashboard')
  const holds = async () => {
    await expect(other.locator('.purse.near')).toContainText('$4,960.00')
    await expect(other.locator('.purse.far')).toContainText('$40.00')
    await expect(other.locator('.office')).toContainText('$5,000.00')
  }
  await holds()
  slow.release()
  await expect(other.locator('.count')).toContainText('1 payment')
  await other.waitForTimeout(500)
  await holds()
  await expect(page.locator('.purse.near')).toContainText('$4,960.00')
})

test('a form out of the browser’s history never comes to life', async ({ page, request, context }) => {
  const owner = await pair(page, request)
  const formless = async () => {
    await expect(press(page)).toBeVisible()
    await page.waitForTimeout(500)
    await expect(page.locator('.slip')).toHaveCount(0)
    await expect(page).not.toHaveURL(/see=/)
    // Here Send only opens a new form.
    await press(page).click()
    await expect(page.locator('.slip')).toBeVisible()
  }
  await fresh(page, '40')
  await press(page).click()
  await expect(page.locator('.count')).toContainText('1 payment')
  await page.reload()
  await expect(press(page)).toBeVisible()
  await page.goForward()
  await formless()
  await owner.verify(owner.checking, 4960, 1)
  // A payment changes both rows, and the list keeps its order all the same.
  expect(await owner.listed()).toEqual([owner.checking, owner.savings])
  // That form is left for another page, and another tab pays meanwhile.
  await button(page, 'Accounts').click()
  await expect(page).toHaveURL(/accounts$/)
  const other = await context.newPage()
  await fresh(other, '10')
  await press(other).click()
  await expect(other.locator('.count')).toContainText('1 payment')
  await page.goBack()
  await formless()
  await owner.verify(owner.checking, 4950, 2)
})

test('the first page says that a transfer from the Transfer page came first', async ({ page, request, context }) => {
  // It hears of the other payment too late, as when both are pressed at the same moment.
  await page.addInitScript(() => window.addEventListener('storage', event => event.stopImmediatePropagation(), true))
  const owner = await pair(page, request)
  const other = await context.newPage()
  other.setDefaultTimeout(7000)
  await other.goto(site + '/transfer')
  const confirm = await prepare(other)
  await fresh(page, '27.5')
  const slow = await hold(other, transfer)
  await confirm.click()
  await slow.arrived
  await press(page).click()
  await page.waitForTimeout(500)
  slow.release()
  await expect(page.locator('.say')).toContainText('Another came first.')
  await expect(page.locator('.say')).toContainText('This one wasn’t sent.')
  await expect(page.locator('.count')).toContainText('not sent')
  await expect(page.locator('main')).not.toContainText(/No money moved|0 payments/)
  await expect(page.locator('.purse.near')).toContainText('$4,960.00')
  await owner.verify(owner.checking, 4960, 1)
})
