import { test, expect } from '@playwright/test'
import { showMe, showRun } from './open.js'
import { readFile } from 'node:fs/promises'

test.use({ timezoneId:'Asia/Kolkata' })

test('move a payment across New Year in two time zones and replay a shared run', async ({ page, context }) => {
  const errors = [], loaded = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('request', request => loaded.push(request.url()))
  await page.emulateMedia({ reducedMotion:'reduce' })
  await page.goto('/')
  await expect(page.locator('#month-end')).toBeVisible()
  expect(loaded.some(url => url.includes('months-screen'))).toBe(false)
  await page.getByRole('link', { name:/^Midnight/ }).click()
  expect(loaded.some(url => url.includes('months-screen'))).toBe(false)
  await showRun(page)
  await expect(page).toHaveURL(/#month\/America\.Toronto,u,x,32\.36$/)
  const title = page.locator('#month-title'), reason = page.locator('#month-reason')
  const screen = name => page.getByRole('region', { name, exact:true })
  const slider = name => page.getByRole('slider', { name, exact:true })
  const button = name => page.getByRole('button', { name, exact:true })
  await expect(title).toHaveText('Paid in December. Counted in January.')
  await expect(reason).toContainText('the Dashboard files payments under January from 7:00 PM on Dec 31')
  await expect(screen('Transactions')).toContainText('Dec 31, 2026 • 8:00 PM')
  await expect(screen('Dashboard')).toContainText('$60.00↗ 100% vs last month')
  await expect(screen('Dashboard')).toHaveClass(/off/)
  await expect(slider('Jo retries')).toBeHidden()
  // The pin on the calendar and the slider's thumb share one scale.
  const pin = await page.locator('.cal-rail .same').first().boundingBox(), track = await slider('Jo pays').boundingBox()
  expect(Math.abs(pin.x + pin.width / 2 - (track.x + 12 + (track.width - 24) * 32 / 143))).toBeLessThan(1)

  // Nothing may move under a finger that keeps pressing +, whatever the headline and explanation say.
  const tops = new Set(), names = new Set()
  for (const code of ['America.Toronto,h,x,20.143', 'America.Toronto,u,_,20.60.143', 'Asia.Tokyo,h,A,20.90.143', 'Pacific.Honolulu,h,_,4.30.143']) {
    await page.goto('/#month/'+code)
    await expect(page.locator('#month-zone')).toHaveValue(code.split(',')[0].replace('.', '/'))
    await expect(page.locator('.slides')).toBeVisible()
    for (let i = 0; i < 40; i++) {
      tops.add(await page.locator('.slides').evaluate(e => Math.round(e.getBoundingClientRect().top + scrollY)))
      names.add(await title.evaluate(e => [...e.children].some(line => line.scrollWidth > line.clientWidth)))
      await button('Jo pays 15 minutes later').evaluate(b => b.click())
    }
  }
  expect([...tops]).toHaveLength(1)
  expect([...names]).toEqual([false])
  if (page.viewportSize().width > 780) {
    const size = page.viewportSize(), narrow = new Set()
    for (const width of [800, 1024]) {
      await page.setViewportSize({ width, height:size.height })
      await page.goto('/#month/America.Toronto,h,A,20.90.143')
      await expect(title).toHaveText('Paid in December. Counted in December.')
      for (let i = 0; i < 12; i++) {
        narrow.add(width+' '+await page.locator('.slides').evaluate(e => Math.round(e.getBoundingClientRect().top + scrollY)))
        expect(await title.evaluate(e => [...e.children].some(line => line.scrollWidth > line.clientWidth))).toBe(false)
        await button('Jo pays 15 minutes later').evaluate(b => b.click())
      }
    }
    expect([...narrow]).toHaveLength(2)
    await page.setViewportSize(size)
  }
  await button('Party at 8').click()
  // A real drag that comes back to its start leaves nothing behind for the next key.
  await button('With no key').click()
  await slider('Jo pays').scrollIntoViewIfNeeded()
  const thumb = await slider('Jo pays').boundingBox(), y = thumb.y + thumb.height / 2
  const x = slot => thumb.x + 12 + (thumb.width - 24) * slot / 143
  await page.mouse.move(x(32), y)
  await page.mouse.down()
  await page.mouse.move(x(80), y, { steps:4 })
  await page.mouse.move(x(32), y, { steps:4 })
  await page.mouse.up()
  await button('Never').click()
  await slider('Jo pays').press('ArrowRight')
  await expect(slider('Jo pays')).toHaveAttribute('aria-valuetext', '8:15 PM, Dec 31')
  // Making room for a retry says what it moved.
  for (let i = 0; i < 2; i++) await button('Jo pays 15 minutes later').click()
  await button('With no key').click()
  await expect(page.locator('[data-step=look] output')).toHaveText('9:15 PM Dec 31 moved')
  await button('Party at 8').click()
  // Pushing another step says so, and dragging back undoes it.
  await slider('Jo pays').evaluate(e => { e.value = 60; e.dispatchEvent(new Event('input')) })
  await expect(page.locator('[data-step=look] output')).toHaveText('3:15 AM Jan 1 moved')
  const boxes = await page.locator('[data-step=look]').evaluate(e => ['em','button'].map(s => e.querySelector(s).getBoundingClientRect().toJSON()))
  expect(boxes[0].right).toBeLessThan(boxes[1].left)
  await slider('Jo pays').evaluate(e => { e.value = 32; e.dispatchEvent(new Event('input')); e.dispatchEvent(new Event('change')) })
  await expect(button('Party at 8')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('[data-step=look] output')).toHaveText('9:00 PM Dec 31')

  // 6:45 PM is still December everywhere. Five quarter hours earlier than 8:00.
  for (let i = 0; i < 5; i++) await button('Jo pays 15 minutes earlier').click()
  await expect(title).toHaveText('Jo is in December. The Dashboard isn’t.')
  await expect(screen('Monthly chart')).toContainText('✓ Same as Jo’s months')
  await button('With no key').click()
  // 7:15 PM falls between the payment and the look.
  await expect(slider('Jo retries')).toHaveAttribute('aria-valuetext', '7:15 PM, Dec 31')
  await slider('Jo retries').focus()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowLeft')
  await expect(slider('Jo retries')).toHaveAttribute('aria-valuetext', '7:15 PM, Dec 31')
  await expect(title).toHaveText('Paid twice. One in each month.')
  const [upper, lower] = await Promise.all(['.upper','.lower'].map(c => page.locator('.cal-rail '+c).first().boundingBox()))
  expect(lower.y - upper.y).toBeGreaterThan(12)
  await expect(screen('Transactions').getByRole('listitem')).toHaveCount(2)
  await expect(screen('Monthly chart').getByRole('listitem')).toHaveText(['$602026-12','$602027-01'])
  await button('With key A').click()
  await expect(reason).toContainText('copy of receipt #1, which keeps the first date')

  await button('Two answers').click()
  await expect(title).toHaveText('One bank. Two answers.')
  if (page.viewportSize().width < 781) {
    await expect(page.locator('.month-now')).toBeInViewport()
    await expect(page.locator('.month-now')).toContainText('One bank. Two answers.')
    await button('Back to the result').click()
    await expect(title).toBeInViewport()
  }
  await expect(screen('Dashboard')).toContainText('$0.00')
  await expect(screen('Monthly chart')).not.toHaveClass(/off/)
  await button('UTC').click()
  await expect(button('Party at 8')).toHaveAttribute('aria-pressed', 'true')

  await button('Use my time zone').click()
  await expect(page.locator('#month-zone')).toHaveValue('Asia/Kolkata')
  await expect(button('Use my time zone')).toBeDisabled()
  await expect(reason).toContainText('In Mumbai, the Dashboard files payments under January from 5:30 AM on Jan 1.')
  await page.locator('#month-zone').selectOption('Asia/Tokyo')
  await slider('Jo pays').fill('80')
  await expect(slider('Jo looks')).toHaveAttribute('aria-valuetext', '8:15 AM, Jan 1')
  await expect(title).toHaveText('Paid in January. Counted in December.')

  const pending = page.waitForEvent('download')
  await page.locator('.how > summary:visible').click()
  await page.locator('#month-test').click()
  const download = await pending
  expect(download.suggestedFilename()).toBe('PressMonthPostgresTest.java')
  const java = await readFile(await download.path(), 'utf8')
  expect(java).toContain('open(0);')
  expect(java).toContain('pay("2026-12-31T23:00:00Z", 6000, 44000, 6000);')
  await page.locator('#share').click()
  const url = await page.locator('#url').inputValue()
  expect(url).toBe(page.url())
  expect(url).toContain('#month/Asia.Tokyo,u,x,80.81')
  await expect(page.locator('#embed')).toHaveValue(new RegExp(url.split('#')[1]))
  const other = await context.newPage()
  await other.goto(url)
  await expect(other.locator('#month-title')).toHaveText('Paid in January. Counted in December.')
  // The embed is tall enough for the three screens it's about.
  const tall = +/height="(\d+)"/.exec(await page.locator('#embed').inputValue())[1]
  for (const width of [390, 640, 1100]) {
    await other.setViewportSize({ width, height:tall })
    expect(await other.locator('.month-board').evaluate(e => e.getBoundingClientRect().bottom)).toBeLessThanOrEqual(tall)
  }
  await other.close()
  await page.getByRole('button', { name:'Close', exact:true }).click()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize().width)
  await page.getByRole('link', { name:'What counts as spending at all?' }).click()
  await showMe(page)
  await expect(page.locator('#spent')).toBeVisible()
  expect(errors).toEqual([])
})

test('a calendar that can’t load says so and leaves the machine working', async ({ page }) => {
  await page.route('**/months-screen*.js', route => route.abort())
  await page.goto('/#month')
  await showMe(page)
  await expect(page.locator('#month-stage [role=status]')).toHaveText('The calendar didn’t load. Reload the page to try again.')
  await page.getByRole('link', { name:'Machine', exact:true }).click()
  await expect(page.locator('#ledger')).toBeEnabled()
  await expect(page.locator('#share')).toBeEnabled()
})
