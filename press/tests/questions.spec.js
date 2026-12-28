import { test, expect } from '@playwright/test'
import { questions } from '../src/questions.js'

const verdict = page => page.locator('#thing :is(.right,.wrong)')

test('guess every question from its link and see the run that settles it', async ({ page }) => {
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.emulateMedia({ reducedMotion:'reduce' })
  for (const [i, [view, { ask, answers, right, run }]] of Object.entries(questions).entries()) {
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
    await expect(page.locator('#'+view+'-stage h1')).toBeFocused()
    await expect(page.locator('#'+view+'-stage h1')).toHaveAccessibleDescription(guess === right ? 'You called it.' : 'You said '+guess+'.')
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
  const before = await top()
  await page.getByRole('button', { name:'Jo tries again' }).click()
  await expect(page.locator('#power-title')).toHaveText('Jo paid once.')
  await expect(verdict(page)).toHaveCount(0)
  expect(await top()).toBeCloseTo(before, 0)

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
