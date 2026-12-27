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
    await page.getByRole('button', { name: /What if the bank never answers/ }).click()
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
    const measure = async () => {
      const { balance, water, ticks, boat, offset } = await page.evaluate(() => {
        const box = selector => document.querySelector(selector).getBoundingClientRect()
        const amount = text => Number(text.replace('−', '-').replace(/[^\d.-]/g, '')) *
          (text.includes('k') ? 1000 : text.includes('m') ? 1_000_000 : 1)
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
      const [[v1, h1], [v2, h2]] = ticks
      const level = value => h1 + (value - v1) * (h2 - h1) / (v2 - v1)
      for (const [value, height] of ticks) expect(Math.abs(height - level(value))).toBeLessThan(1)
      expect(Math.abs(water - level(balance))).toBeLessThan(1)
      await expect(page.locator('.tide-controls [aria-pressed=true]')).toHaveCount(1)
      return water
    }
    for (const name of ['Low tide', 'High tide', 'Today']) {
      await button(page, name).click()
      await measure()
    }
    const accounts = page.getByRole('combobox', { name: 'Balance for' })
    await accounts.selectOption({ index: 1 })
    await expect(page.locator('.balance')).toHaveText('$9,977.83')
    await accounts.selectOption({ index: 3 })
    await expect(page.locator('.balance')).toHaveText('-$1,267.28')
    await measure()
    await button(page, 'High tide').click()
    const high = await measure()
    await button(page, 'Low tide').click()
    expect(await measure()).toBeLessThan(high)
    await button(page, 'Today').click()
    await accounts.selectOption({ index: 0 })
    await page.getByRole('button', { name: /What if the bank never answers/ }).click()
    await expect(page.getByRole('checkbox')).toBeChecked()
    await button(page, 'Continue').click()
    await button(page, 'Continue').click()
    await expect(button(page, 'Confirm Transfer')).toBeInViewport({ ratio: 1 })
    await accessible(page)
    await button(page, 'Confirm Transfer').click()
    await expect(page.getByText(/can’t reach the bank/)).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Transfer of $40.00' })).toBeFocused()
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
    await accessible(page)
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
  const frame = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)))
  await page.evaluate(() => {
    window.touchLog = []
    for (const name of ['touchstart', 'touchmove', 'touchend', 'pointerdown', 'pointercancel', 'pointerup']) {
      addEventListener(name, e => { if (e.isTrusted) window.touchLog.push(name) }, { passive: true })
    }
  })
  const swipe = async top => {
    await touch('touchStart', 180, top)
    for (let i = 1; i <= 10; i++) {
      await frame()
      await touch('touchMove', 180 + i, top - i * 15)
    }
    // WebKit needs the released contact ID. Chromium requires an empty list.
    if (browserName === 'webkit') await touch('touchEnd', 190, top - 150)
    else await touch('touchEnd')
    await frame()
  }
  await swipe(y)
  const result = await page.evaluate(() => ({ events: window.touchLog, scroll: scrollY }))
  console.log('Touch input over the water', browserName, result)
  expect(result.events).toContain('pointerdown')
  expect(result.events).toContain('touchmove')
  await expect(track).toHaveAttribute('aria-valuenow', '89')
  if (browserName === 'webkit' && !result.scroll) {
    // WPE can send trusted touch events without emulating the native scroll
    // recognizer. Verify that limitation on the plain header before sending
    // a separate scroll through WebKit's input driver over the same water.
    await swipe(200)
    await frame()
    expect(await page.evaluate(() => scrollY)).toBe(0)
    await page.keyboard.press('PageDown')
    console.log('Headless WebKit delivered touch and scrolling separately')
  }
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(40)
  await expect(track).toHaveAttribute('aria-valuenow', '89')
  await expect(page.locator('.balance')).toHaveText('$16,126.51')
  await page.close()
})

for (const timezoneId of ['America/Toronto', 'Asia/Tokyo']) {
  test('the last 30 days hold on New Year’s Eve in ' + timezoneId, async ({ browser }) => {
    const page = await browser.newPage({ timezoneId })
    await page.clock.setFixedTime(new Date('2027-01-01T01:30:00Z'))
    await page.goto(url)
    const monthly = page.locator('.monthly')
    await expect(monthly).toContainText('Last 30 days')
    for (const text of ['$5,708.12', '$3,191.25', 'Bills & Utilities']) await expect(monthly).toContainText(text)
    await expect(monthly).not.toContainText(/month/i)
    await page.close()
  })
}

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
  // Vite can preload and then request the module again after a failed preload.
  const chunk = /\/Analytics-[\w-]+\.js$/
  await page.route(chunk, route => route.fulfill({ status: 404, body: 'Missing' }))
  await page.goto(url)
  await button(page, 'Analytics').click()
  await expect(button(page, 'Dashboard')).toBeVisible()
  await expect(button(page, 'Reload')).toBeVisible()
  await page.unroute(chunk)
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

// Keep the same review evidence as the live payment suite, including both
// palettes at each width. Check overflow and control visibility along the way.
for (const width of [1440, 390]) {
  for (const colorScheme of ['light', 'dark']) {
    test('bank screens at ' + width + ' in ' + colorScheme, async ({ browser, browserName }) => {
      test.skip(browserName !== 'chromium', 'The other engines run the functional journeys')
      const mobile = width === 390
      const page = await browser.newPage({ colorScheme, hasTouch: mobile, isMobile: mobile, deviceScaleFactor: mobile ? 2 : 1,
        viewport: { width, height: mobile ? 844 : 900 }, reducedMotion: 'reduce' })
      const picture = async (name, fullPage = true) => {
        await page.evaluate(() => document.fonts.ready)
        await expect(page.getByText('Demo · made-up money')).toBeVisible()
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
        await page.screenshot({ path: 'harbour/' + name + '-' + width + '-' + colorScheme + '.png', fullPage, animations: 'disabled' })
      }
      const menu = () => button(page, mobile ? 'Menu' : 'Profile and settings').click()
      const visit = async name => {
        if (mobile) {
          await menu()
          await page.getByRole('menuitem', { name, exact: true }).click()
        } else await button(page, name).click()
      }
      await page.goto(url)
      await expect(page.locator('.trace')).toBeVisible()
      await picture('first', false)
      await picture('dashboard')
      const select = page.getByRole('combobox', { name: 'Balance for' })
      for (const [index, name] of ['checking', 'savings', 'credit'].entries()) {
        await select.selectOption({ index: index + 1 })
        await picture(name, false)
      }
      await select.selectOption({ index: 0 })
      await button(page, 'High tide').click()
      await picture('high', false)
      await button(page, 'Low tide').click()
      await picture('low')
      await button(page, 'Today').click()
      await menu()
      await expect(page.getByText('maya.okafor@example.com')).toBeVisible()
      await picture('profile', false)
      await page.keyboard.press('Escape')
      await visit('Accounts')
      await expect(page.locator('.account-entry')).toHaveCount(3)
      await picture('accounts')
      for (const [label, name] of [['Add Account', 'create'], ['Edit', 'edit'], ['Deactivate', 'deactivate']]) {
        await button(page, label).first().click()
        await expect(page.getByRole('dialog')).toBeVisible()
        await picture(name, false)
        await button(page, 'Cancel').click()
        await expect(page.getByRole('dialog', { includeHidden: true })).toHaveCount(0)
      }
      await visit('Transactions')
      await expect(page.locator('.entries li')).toHaveCount(10)
      await picture('transactions')
      await button(page, 'Filters').click()
      await picture('filters', false)
      await button(page, 'Filters').click()
      for (const name of ['Deposit', 'Withdraw']) {
        await button(page, name).click()
        await expect(page.getByRole('spinbutton')).toBeVisible()
        await picture(name.toLowerCase(), false)
        await button(page, 'Cancel').click()
        await expect(page.getByRole('dialog', { includeHidden: true })).toHaveCount(0)
      }
      await visit('Analytics')
      await expect(page.locator('.ring')).toBeVisible()
      await expect(page.locator('.periods')).toBeVisible()
      await picture('analytics')
      await page.locator('.periods button').nth(1).click()
      await picture('savings-month', false)
      await button(page, 'FinanceFlow').click()
      await page.locator('.try-lost').click()
      await expect(page.getByRole('checkbox')).toBeChecked()
      await picture('transfer')
      await button(page, 'Continue').click()
      await picture('amount')
      await button(page, 'Continue').click()
      await picture('confirm')
      await button(page, 'Confirm Transfer').click()
      await expect(page.locator('.sailing')).toBeVisible()
      await picture('sailing')
      await expect(button(page, 'Check now')).toBeInViewport({ ratio: 1 })
      await picture('fog')
      await button(page, 'Check now').click()
      await expect(page.locator('.proof-row')).toHaveCount(2)
      await picture('receipt')
      await page.getByText('View transactions').click()
      await expect(page.locator('.entries li').nth(1)).toContainText('+$40.00')
      await picture('both-entries', false)
      await menu()
      await page.getByRole('menuitem', { name: 'Logout' }).click()
      await expect(button(page, 'Sign In')).toBeVisible()
      await picture('signin')
      await page.getByText('Sign Up', { exact: true }).click()
      await picture('signup')

      // Reconnect to an outstanding transfer. Checking it after a reload must
      // restore keyboard focus without painting a ring around the heading.
      page.once('dialog', dialog => dialog.accept())
      await button(page, 'Start over').click()
      await page.locator('.try-lost').click()
      await button(page, 'Continue').click()
      await button(page, 'Continue').click()
      await button(page, 'Confirm Transfer').click()
      await expect(button(page, 'Check now')).toBeVisible()
      await page.reload()
      const heading = page.getByRole('heading', { name: 'Transfer Successful!' })
      await expect(heading).toBeFocused()
      await expect(heading).toHaveCSS('outline-style', 'none')
      await expect(page.locator('.proof-row')).toHaveCount(2)
      await picture('reconnected', false)
      await page.clock.setFixedTime(new Date(Date.now() + 35 * 86400000))
      await button(page, 'FinanceFlow').click()
      await page.reload()
      await expect(page.locator('.trace')).toBeVisible()
      await expect(button(page, 'Refresh the sample')).toBeVisible()
      await expect(page.getByText('No spending yet')).toBeVisible()
      await picture('refresh', false)
      await button(page, 'Refresh the sample').click()
      await expect(button(page, 'Refresh the sample')).toHaveCount(0)
      await expect(page.locator('.ledger-row.account').first()).toContainText('$9,937.83')
      await expect(page.getByText('Bean There Cafe').first()).toBeVisible()
      await page.close()
    })
  }
}

test('a transfer that never left the first dock cannot lose the next reply', async ({ page }) => {
  await page.goto(url)
  await page.locator('.try-lost').click()
  await button(page, 'Continue').click()
  await button(page, 'Continue').click()
  await page.evaluate(() => new Promise(ready => {
    const set = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key !== 'harbour.unansweredTransfers') return set.call(this, key, value)
      Storage.prototype.setItem = set
      throw new Error('No room for the journal')
    }
    navigator.locks.request('financeflow-money', () => new Promise(release => {
      window.releasePayment = release
      ready()
    }))
  }))
  await button(page, 'Confirm Transfer').click()
  await expect(page.getByText(/Waiting for the other tab/)).toBeVisible()
  const dock = page.locator('.passage.ready')
  await expect(dock.locator('.port').first()).toContainText('Everyday Checking')
  await expect(dock.locator('.port').last()).toContainText('Rainy Day Savings')
  await page.evaluate(() => window.releasePayment())
  await expect(page.getByText(/Nothing was sent/)).toBeVisible()
  await button(page, 'FinanceFlow').click()
  await page.locator('.try-lost').click()
  await page.getByRole('checkbox').uncheck()
  await button(page, 'Continue').click()
  await button(page, 'Continue').click()
  await button(page, 'Confirm Transfer').click()
  await expect(page.getByText('Moved once')).toBeVisible()
  await expect(button(page, 'Check now')).toHaveCount(0)
})
