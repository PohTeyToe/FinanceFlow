import { test, expect } from '@playwright/test'
import { questions } from '../src/questions.js'
import { unfold } from './open.js'

const verdict = page => page.locator('#thing :is(.right,.wrong)')

test('guess every question from its link and see the run that settles it', async ({ page }) => {
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.emulateMedia({ reducedMotion:'reduce' })
  for (const [i, [view, { ask, answers, right, run, so, why }]] of Object.entries(questions).entries()) {
    await page.goto('about:blank')
    await page.goto('/#'+view)
    await expect(page.getByRole('heading', { level:1 })).toHaveText(ask)
    // Every answer is on the first screen, big enough for a thumb.
    const buttons = page.getByRole('group', { name:'Your guess' }).getByRole('button')
    await expect(buttons).toHaveText(answers)
    for (const button of await buttons.all()) {
      await expect(button).toBeInViewport({ ratio:1 })
      expect((await button.boundingBox()).height).toBeGreaterThanOrEqual(60)
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), view).toBeLessThanOrEqual(0)
    // Right and wrong in turn.
    const guess = i % 2 ? answers.find(a => a !== right) : right
    await buttons.getByText(guess, { exact:true }).click()
    await expect(verdict(page), view).toHaveText(guess === right ? '✓ You called it' : '✕ You said '+guess)
    await expect(page).toHaveURL(new RegExp('#'+view+'/'+run.replace(/[.]/g, '\\.')+'$'))
    const heading = page.locator('#'+view+'-stage h1')
    await expect(heading).toBeFocused()
    await expect(heading).toHaveText(so)
    await expect(heading.locator('+ p')).toHaveText(why)
    await expect(heading).toHaveAccessibleDescription(guess === right ? 'You called it.' : 'You said '+guess+'.')
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), view).toBeLessThanOrEqual(0)
  }
  expect(errors).toEqual([])
})

test('the verdict stands until something changes, and a friend gets the question', async ({ page, context }) => {
  await page.goto('/#power')
  await page.getByRole('button', { name:'Yes', exact:true }).click()
  await expect(verdict(page)).toHaveText('✕ You said Yes')
  // The settings wait. Opening them changes nothing yet.
  await expect(page.getByLabel('Jo pays the Cafe')).toBeHidden()
  await page.getByText('Change it yourself').click()
  await expect(page.getByLabel('Jo pays the Cafe')).toBeVisible()
  await expect(verdict(page)).toBeVisible()
  const top = () => page.locator('#power-title').evaluate(e => e.getBoundingClientRect().top + scrollY)
  await expect(page.locator('#power-title')).toHaveText('No. Nothing was saved.')
  const before = await top()
  await page.getByRole('button', { name:'Jo tries again' }).click()
  await expect(page.locator('#power-title')).toHaveText('Jo paid once.')
  await expect(verdict(page)).toHaveCount(0)
  expect(await top()).toBeCloseTo(before, 0)

  // Even a tap that changes nothing brings the experiment's own words back.
  await page.goto('/#machine')
  await page.goto('/#closed')
  await page.getByRole('button', { name:'Just show me' }).click()
  await expect(page.locator('#closed-paid')).toHaveText('Yes, the same one.')
  await page.getByRole('button', { name:'After Sam closes' }).click()
  await expect(page.locator('#closed-paid')).toHaveText('Jo paid $60.')
  await page.goto('/#power/tA6000,5')

  await page.locator('#share').click()
  await expect(page.locator('#url')).toHaveValue(/#power\/tA6000,5$/)
  await page.getByRole('button', { name:'Share the question instead' }).click()
  await expect(page.getByRole('heading', { name:'Share this question' })).toBeVisible()
  const link = await page.locator('#url').inputValue()
  expect(link).toMatch(/#power$/)
  const friend = await context.newPage()
  await friend.goto(link)
  await expect(friend.getByRole('heading', { level:1 })).toHaveText(questions.power.ask)
  // Sharing before the guess doesn't give it away either.
  await friend.locator('#share').click()
  await expect(friend.locator('#url')).toHaveValue(link)
  await expect(friend.getByRole('button', { name:'Share the question instead' })).toHaveCount(0)
  await friend.close()
})

test('a link to a run opens that run, with its settings out', async ({ page }) => {
  await page.goto('/#gateway/_,12,0,0.11')
  await expect(page.locator('#gateway-title')).toHaveText('1 error. 2 payments.')
  await expect(page.getByRole('slider', { name:'Others paying at 0:00' })).toBeVisible()
  await expect(verdict(page)).toHaveCount(0)
  // Leaving halfway through a question leaves nothing behind.
  await page.evaluate(() => { location.hash = 'closed' })
  await expect(page.locator('.question')).toBeVisible()
  await page.getByRole('link', { name:'Composer' }).click()
  await expect(page.locator('body')).not.toHaveClass(/asking/)
  await expect(page.locator('#ledger')).toBeVisible()
})

test('a shared run stays a run, and a payment stays with its question', async ({ page }) => {
  await page.emulateMedia({ reducedMotion:'reduce' })
  // The machine's own link to Power is the same as this one. Back must still open the run.
  await page.goto('/#power/tA6000,5')
  await page.getByRole('link', { name:'Power. Back to the machine' }).click()
  await expect(page.locator('#power-cut')).toHaveAttribute('href', '#power/tA6000,5')
  await page.goBack()
  await expect(page.locator('#power-title')).toHaveText('Not paid. No answer.')

  await page.goto('about:blank')
  await page.goto('/')
  await page.locator('#amount').fill('42.17')
  await page.locator('#power-cut').click()
  await expect(page.getByRole('heading', { level:1 })).toHaveText(questions.power.ask)
  await page.goBack()
  await page.goForward()
  await page.reload()
  await page.getByRole('button', { name:'No', exact:true }).click()
  await expect(page).toHaveURL(/#power\/tA4217,5$/)
  await expect(page.locator('#power-title')).toHaveText(questions.power.so)
  await expect(page.getByLabel('Jo pays the Cafe')).toBeHidden()
})

test('looking at the share link keeps the answer, and tapping a row takes it down', async ({ page }) => {
  await page.emulateMedia({ reducedMotion:'reduce' })
  await page.goto('/#power')
  await page.getByRole('button', { name:'No', exact:true }).click()
  await page.locator('#share').click()
  await page.getByRole('button', { name:'Close', exact:true }).click()
  await expect(page.locator('#power-title')).toHaveText(questions.power.so)
  await expect(verdict(page)).toHaveText('✓ You called it')
  await page.goto('/#gateway')
  await page.getByRole('button', { name:'Yes', exact:true }).click()
  await expect(page.locator('#gateway-title')).toHaveText(questions.gateway.so)
  await page.locator('.gateway-board tbody').getByText('Never sent').first().click()
  await expect(page.locator('#gateway-title')).toHaveText('1 payment. Jo knows.')
  await expect(verdict(page)).toHaveCount(0)
})

test('a double tap answers once, and moving the plug takes the verdict down', async ({ page }) => {
  await page.emulateMedia({ reducedMotion:'reduce' })
  for (const [view, guess] of [['wallets','No'], ['confirm','Yes'], ['power','No']]) {
    await page.goto('about:blank')
    await page.goto('/#'+view)
    const spot = await page.getByRole('button', { name:guess, exact:true }).boundingBox()
    await page.mouse.dblclick(spot.x + spot.width / 2, spot.y + spot.height / 2, { delay:40 })
    await expect(page).toHaveURL(new RegExp('#'+view+'/'+questions[view].run+'$'))
    await expect(verdict(page)).toHaveText('✓ You called it')
  }
  const plug = page.locator('.plug'), last = page.locator('.power-page li').last()
  await plug.hover()
  const from = await plug.boundingBox(), to = await last.boundingBox()
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(from.x + from.width / 2, to.y + to.height * 2, { steps:6 })
  await page.mouse.up()
  await expect(page.locator('#power-title')).not.toHaveText(questions.power.so)
  await expect(verdict(page)).toHaveCount(0)
  await expect(page.locator('#power-title')).toHaveAccessibleDescription('')
})

test('a run FinanceFlow would never make says so with the settings closed', async ({ page }) => {
  await page.emulateMedia({ reducedMotion:'reduce' })
  for (const [view, plain, odd, note] of [
    ['power', 'After the save', 'Line by line', 'FinanceFlow never does this.'],
    ['power', 'After the save', 'No retry key', 'FinanceFlow’s app always sends a key.'],
    ['locks', 'Taking turns', 'Stuck', 'until December 14, 2026.'],
    ['locks', 'Taking turns', 'No locks', 'FinanceFlow never does this.'],
    ['parts', 'All three', 'Two out', 'FinanceFlow has all three parts.'],
    ['gateway', 'Slow bank', 'Paid twice', 'had no retry key before December 25, 2026.'],
    ['session', 'Lost phone', 'Old app', 'FinanceFlow’s old app.']
  ]) {
    await page.goto('about:blank')
    await page.goto('/#'+view)
    await page.getByRole('button', { name:'Just show me' }).click()
    const shown = page.locator('#'+view+'-stage .not-today'), example = name => page.locator('#'+view+'-stage .examples').getByRole('button', { name, exact:true })
    // Parts opens on a bank with two parts out.
    await expect(shown).toBeVisible({ visible:view === 'parts' })
    await example(odd).click()
    await expect(page.locator('#'+view+'-stage .more')).not.toHaveAttribute('open')
    await expect(shown).toBeVisible()
    await expect(shown).toContainText(note)
    await example(plain).click()
    await expect(shown).toBeHidden()
  }
  // A bad amount leaves the last valid run on the board, so its warning stays too.
  await page.goto('/#power/eA6000,4')
  await expect(page.locator('#power-title')).toHaveText('$60 is missing.')
  await unfold(page)
  await page.getByLabel('Jo pays the Cafe').fill('0')
  await page.locator('#power-save').getByRole('button', { name:'All together' }).click()
  await expect(page.locator('.power-totals b').last()).toHaveText('$440')
  await expect(page.locator('#power-stage .not-today')).toContainText('FinanceFlow never does this.')
})
