// Run against the packaged demo, with every backend request accounted for.
const { test, expect } = require('@playwright/test')
const { gzipSync } = require('node:zlib')
const { readFileSync } = require('node:fs')
const url = 'http://127.0.0.1:5307/'
const button = (page, name) => page.getByRole('button', { name, exact: true })

async function accessible(page) {
  await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') })
  const violations = await page.evaluate(async () => {
    const result = await window.axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
    })
    return result.violations.map(v => [v.id, v.nodes.slice(0, 2).map(n => [n.target, n.failureSummary])])
  })
  expect.soft(violations).toEqual([])
}

for (const width of [1440, 390]) {
  test('offline before sending restores the unchanged balance at ' + width, async ({ page, context }) => {
    await page.setViewportSize({ width, height: 844 })
    await page.goto(url)
    await page.getByRole('button', { name: /Try a lost reply/ }).click()
    await page.getByRole('checkbox').uncheck()
    await button(page, 'Continue').click()
    await button(page, 'Continue').click()
    await context.setOffline(true)
    await button(page, 'Confirm Transfer').click()
    await expect(page.getByText(/You’re offline/)).toBeVisible()
    await expect(button(page, 'Check now')).toHaveCount(0)
    await context.setOffline(false)
    await expect(page.getByText(/wasn’t made. No money moved/)).toBeVisible()
    await button(page, 'FinanceFlow').click()
    await expect(page.locator('.ledger-row.account').first()).toContainText('$9,977.83')
    await expect(page.locator('.ledger-row.account').nth(1)).toContainText('$7,415.96')
  })

  test('harbour, lost reply and receipt at ' + width, async ({ browser }) => {
    const mobile = width === 390
    const page = await browser.newPage({
      viewport: { width, height: mobile ? 844 : 900 }, hasTouch: mobile,
      colorScheme: mobile ? 'dark' : 'light', reducedMotion: 'reduce',
    })
    const requests = []
    page.on('request', req => { if (/^https?:/.test(req.url())) requests.push(req.url()) })
    await page.goto(url)
    await expect(page.getByRole('slider')).toBeVisible()
    await page.evaluate(() => document.fonts.ready)
    const resources = new Set(requests.map(u => new URL(u).pathname))
    let bytes = 0
    for (const path of resources) {
      const file = readFileSync('../frontend/dist-demo' + (path === '/' ? '/index.html' : path))
      bytes += path.endsWith('.woff2') ? file.length : gzipSync(file).length
    }
    console.log('First screen, gzip plus WOFF2, bytes:', bytes)
    await accessible(page)
    const tug = await page.locator('.float').boundingBox()
    const rail = await page.locator('.rail').boundingBox()
    const y = tug.y + tug.height / 2
    // Grabbing off-centre must keep the selected day until the pointer moves.
    await page.mouse.move(tug.x + tug.width * .7, y)
    await page.mouse.down()
    await expect(page.getByRole('slider')).toHaveAttribute('aria-valuenow', '89')
    await page.mouse.move(tug.x + tug.width * .7 - rail.width * (54 / 89), y, { steps: 8 })
    await page.mouse.up()
    await expect(page.getByRole('slider')).toHaveAttribute('aria-valuenow', '35')
    await page.getByRole('slider').press('End')
    await page.getByRole('slider').press('ArrowLeft')
    await expect(page.getByRole('slider')).toHaveAttribute('aria-valuenow', '88')
    await page.getByRole('slider').press('End')
    for (const name of ['Low tide', 'High tide', 'Today']) {
      await button(page, name).click()
      const { balance, water, ticks, boat, offset } = await page.evaluate(() => {
        const box = selector => document.querySelector(selector).getBoundingClientRect()
        const amount = text => Number(text.replace(/[^\d.]/g, '')) * (text.includes('k') ? 1000 : 1)
        const basin = box('.basin'), boat = box('.float'), water = box('.water'), rail = box('.rail')
        const selected = Number(document.querySelector('.tide-track').getAttribute('aria-valuenow'))
        return {
          balance: amount(document.querySelector('.balance').textContent), water: water.height,
          ticks: Array.from(document.querySelectorAll('.gauge span'), el => {
            const rect = el.getBoundingClientRect()
            return [amount(el.textContent), basin.bottom - rect.top - rect.height / 2]
          }),
          boat: boat.top + boat.height * .84 - water.top,
          offset: boat.left + boat.width * .53 - rail.left - rail.width * selected / 89,
        }
      })
      expect(Math.abs(boat)).toBeLessThan(1)
      expect(Math.abs(offset)).toBeLessThan(1)
      for (const [value, height] of ticks) expect(Math.abs(height - value * water / balance)).toBeLessThan(1)
    }
    const accounts = page.getByRole('combobox', { name: 'Balance for' })
    await accounts.selectOption({ index: 1 })
    await expect(page.locator('.balance')).toHaveText('$9,977.83')
    await accounts.selectOption({ index: 3 })
    await expect(page.locator('.balance')).toHaveText('-$1,267.28')
    await accounts.selectOption({ index: 0 })
    await page.getByRole('button', { name: /Try a lost reply/ }).click()
    await expect(page.getByRole('checkbox')).toBeChecked()
    await button(page, 'Continue').click()
    await button(page, 'Continue').click()
    await expect(button(page, 'Confirm Transfer')).toBeInViewport({ ratio: 1 })
    await accessible(page)
    await button(page, 'Confirm Transfer').click()
    await expect(page.getByText(/can’t reach the bank/)).toBeVisible()
    // WebKit counts the ticket's rounded corners as clipped pixels. Check
    // every edge of the illustration against the viewport independently.
    const crossing = page.locator('.fog')
    await expect(crossing).toBeVisible()
    const rect = await crossing.boundingBox()
    expect(rect.x).toBeGreaterThanOrEqual(0)
    expect(rect.y).toBeGreaterThanOrEqual(0)
    expect(rect.x + rect.width).toBeLessThanOrEqual(page.viewportSize().width)
    expect(rect.y + rect.height).toBeLessThanOrEqual(page.viewportSize().height)
    await expect(crossing.locator('.port').first()).toContainText('Everyday Checking')
    await expect(crossing.locator('.port').last()).toContainText('Rainy Day Savings')
    await expect(button(page, 'Check now')).toBeInViewport({ ratio: 1 })
    await accessible(page)
    await button(page, 'Check now').click()
    await expect(page.getByText('Transfer Successful!')).toBeVisible()
    await expect(page.getByText('Moved once')).toBeVisible()
    const proof = page.locator('.proof-row')
    await expect(proof).toHaveCount(2)
    for (const value of ['$9,977.83', '-$40.00', '$9,937.83']) await expect(proof.first()).toContainText(value)
    for (const value of ['$7,415.96', '+$40.00', '$7,455.96']) await expect(proof.last()).toContainText(value)
    await page.getByText('View transactions').click()
    await expect(page.locator('.entries li').first()).toContainText('-$40.00')
    await expect(page.locator('.entries li').nth(1)).toContainText('+$40.00')
    await expect(page.locator('.entries li').nth(2)).not.toContainText('$40.00')
    await accessible(page)
    for (const name of ['Accounts', 'Analytics']) {
      if (mobile) {
        await button(page, 'Menu').click()
        await page.getByRole('menuitem', { name, exact: true }).click()
      } else await button(page, name).click()
      await expect(page.locator(name === 'Analytics' ? '.ring' : '.account-entry').first()).toBeVisible()
      await accessible(page)
    }
    expect(requests.filter(r => !r.startsWith(url) || r.includes('/api/'))).toEqual([])
    page.once('dialog', dialog => dialog.accept())
    await button(page, 'Start over').click()
    await expect(page.locator('.ledger-row.account').first()).toContainText('$9,977.83')
    await page.close()
  })
}

for (const [timezoneId, day] of [['America/Toronto', '2027-01-01'], ['Asia/Tokyo', '2027-01-02']]) {
  test('date filters keep a transfer on its displayed day in ' + timezoneId, async ({ browser }) => {
    const page = await browser.newPage({ timezoneId })
    await page.clock.setFixedTime(new Date('2027-01-02T03:15:00Z'))
    await page.goto(url)
    await page.locator('.try-lost').click()
    await page.getByRole('checkbox').uncheck()
    await button(page, 'Continue').click()
    await button(page, 'Continue').click()
    await button(page, 'Confirm Transfer').click()
    await page.getByText('View transactions').click()
    await button(page, 'Filters').click()
    await page.getByLabel('Start Date').fill(day)
    await page.getByLabel('End Date').fill(day)
    await expect(page.locator('.entries li').first()).toContainText('-$40.00')
    await expect(page.locator('.entries li').nth(1)).toContainText('+$40.00')
    await expect(page.locator('.entries li').first()).toContainText('Jan ' + day.slice(-2) + ', 2027')
    await expect(page.locator('.entries')).not.toContainText('Oakline Pharmacy')
    await page.close()
  })
}

test('a vertical swipe from the water scrolls without moving the boat', async ({ browser, browserName }) => {
  test.skip(browserName === 'firefox', 'This driver exposes taps only')
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  await page.goto(url)
  const track = page.getByRole('slider')
  await expect(track).toHaveAttribute('aria-valuenow', '89')
  const rect = await track.boundingBox()
  // Playwright's high-level touchscreen only has tap. Send a native sequence
  // through each engine's input protocol so the browser decides pan vs drag.
  const session = browserName === 'chromium'
    ? await page.context().newCDPSession(page)
    : page._connection.toImpl(page).delegate._pageProxySession
  const touch = (type, x, y) => session.send('Input.dispatchTouchEvent', {
    type, touchPoints: x === undefined ? [] : [{ id: 1, x: Math.round(x), y: Math.round(y) }],
  })
  const y = rect.y + 65
  await touch('touchStart', 180, y)
  for (let i = 1; i <= 10; i++) await touch('touchMove', 180 + i, y - i * 15)
  await touch('touchEnd')
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(40)
  await expect(track).toHaveAttribute('aria-valuenow', '89')
  await expect(page.locator('.balance')).toHaveText('$16,126.51')
  await page.close()
})

test('the chosen account follows every action and keyboard focus survives Back', async ({ page }) => {
  await page.goto(url)
  const choose = page.getByRole('combobox', { name: 'Balance for' })
  await button(page, 'Low tide').click()
  await button(page, 'Back to today').press('Enter')
  await expect(choose).toBeFocused()
  for (const action of ['Deposit', 'Withdraw', 'Transfer money']) {
    await choose.selectOption({ index: 2 })
    await button(page, action).click()
    if (action === 'Transfer money') break
    const picker = page.getByRole('dialog').getByRole('combobox', { name: 'Account' })
    await expect(picker).toContainText('Rainy Day Savings')
    if (action === 'Withdraw') await expect(picker).toContainText('$7,415.96')
    await button(page, 'Cancel').click()
    await button(page, 'FinanceFlow').click()
  }
  await expect(page.getByRole('combobox', { name: 'From Account' })).toContainText('Rainy Day Savings')
  await page.getByRole('combobox', { name: 'To Account' }).click()
  await page.getByRole('option', { name: /Everyday Checking/ }).click()
  await button(page, 'Continue').click()
  await page.getByRole('spinbutton').fill('6.48')
  await button(page, 'Continue').click()
  for (const name of ['How much?', 'Choose your accounts']) {
    await button(page, 'Back').press('Enter')
    await expect(page.getByRole('heading', { name })).toBeFocused()
  }
})

test('a retired Analytics file leaves navigation and Reload available', async ({ page }) => {
  await page.route(/\/Analytics-[\w-]+\.js$/, route => route.abort(), { times: 1 })
  await page.goto(url)
  await button(page, 'Analytics').click()
  await expect(button(page, 'Dashboard')).toBeVisible()
  await button(page, 'Reload').click()
  await expect(page.locator('.periods')).toBeVisible()
  await page.locator('.periods button').nth(1).click()
  await expect(page.locator('.periods button').nth(1)).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.savings-caption h2')).not.toContainText('Last')
})

test('a reset in another tab cancels the old payment, reply and journal', async ({ page, context }) => {
  await page.goto(url)
  await page.locator('.try-lost').click()
  await button(page, 'Continue').click()
  await button(page, 'Continue').click()
  const other = await context.newPage()
  await other.goto(url)
  await expect(other.locator('.trace')).toBeVisible()
  await button(page, 'Confirm Transfer').click()
  const ledger = () => page.evaluate(() => {
    const data = JSON.parse(localStorage.getItem('harbour.bank.v2'))
    return Object.values(data.people)[0].transactions.filter(row => row.referenceNumber.startsWith('DEMO-')).length
  })
  await expect.poll(ledger).toBe(2)
  const reloaded = page.waitForEvent('load')
  other.once('dialog', dialog => dialog.accept())
  await button(other, 'Start over').click()
  await reloaded
  for (const tab of [page, other]) {
    await expect(tab.locator('.trace')).toBeVisible()
    await expect(tab.locator('.balance')).toHaveText('$16,126.51')
    await expect(button(tab, 'Check now')).toHaveCount(0)
  }
  expect(await ledger()).toBe(0)
  expect(await page.evaluate(() => localStorage.getItem('harbour.unansweredTransfers'))).toBeNull()
})

test('the sample explains a broken bank and copes with unavailable storage', async ({ page }) => {
  await page.goto(url)
  await expect(page.locator('.trace')).toBeVisible()
  await page.evaluate(() => localStorage.setItem('harbour.bank.v2', '[]'))
  await page.reload()
  await expect(page.getByText(/couldn’t read your saved demo/)).toBeVisible()
  await expect(page.locator('.trace')).toBeVisible()
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', { get() { throw new Error('Blocked') } })
  })
  await page.reload()
  await expect(page.getByText(/Storage is unavailable/)).toBeVisible()
  await expect(page.locator('.trace')).toBeVisible()
})
