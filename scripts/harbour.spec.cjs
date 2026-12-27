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
  test('harbour, lost reply and receipt at ' + width, async ({ browser }) => {
    const mobile = width === 390
    const page = await browser.newPage({
      viewport: { width, height: mobile ? 844 : 900 }, hasTouch: mobile,
      colorScheme: mobile ? 'dark' : 'light', reducedMotion: 'reduce',
    })
    const requests = []
    page.on('request', req => requests.push(req.url()))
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
    await page.getByRole('button', { name: /Try a lost reply/ }).click()
    await expect(page.getByRole('checkbox')).toBeChecked()
    await button(page, 'Continue').click()
    await button(page, 'Continue').click()
    await expect(button(page, 'Confirm Transfer')).toBeInViewport({ ratio: 1 })
    await accessible(page)
    await button(page, 'Confirm Transfer').click()
    await expect(page.getByText(/can’t reach the bank/)).toBeVisible()
    await expect(page.locator('.fog')).toBeInViewport({ ratio: 1 })
    await expect(button(page, 'Check now')).toBeInViewport({ ratio: 1 })
    await accessible(page)
    await button(page, 'Check now').click()
    await expect(page.getByText('Transfer Successful!')).toBeVisible()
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
    await page.close()
  })
}
