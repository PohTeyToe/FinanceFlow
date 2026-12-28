import { test, expect } from '@playwright/test'
import { showRun, unfold } from './open.js'
import { readFile } from 'node:fs/promises'

test('follow two identical errors, set the delay and replay a shared run', async ({ page, context }) => {
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.emulateMedia({ reducedMotion:'reduce' })
  // Another experiment's example buttons stay in the page. They must not take over these.
  await page.goto('/#session')
  await showRun(page)
  await expect(page.locator('#session-title')).toContainText('sign-out')
  await page.getByRole('link', { name:'Machine', exact:true }).click()
  await page.getByRole('link', { name:/^Timeout/ }).click()
  await showRun(page)
  await expect(page).toHaveURL(/#gateway\/Q,12,4,0\.11\.16$/)
  const title = page.locator('#gateway-title'), reason = page.locator('#gateway-reason')
  const app = page.locator('.gateway-board tbody td:nth-child(2)'), bank = page.locator('.gateway-board tbody td:nth-child(3)')
  const card = name => page.getByRole('region', { name:new RegExp('^'+name+' at ') })
  const time = page.getByRole('slider', { name:'Time' })
  const visit = async code => { await page.evaluate(hash => { location.hash = hash }, 'gateway/'+code) }
  const tap = n => page.getByRole('listitem').filter({ hasText:'Tap '+n })
  const keys = page.getByRole('group', { name:'When no answer comes, the app…' })
  const choose = name => keys.getByRole('button', { name, exact:true }).click()
  // Today's app sends the payment once. Every later call only asks about it.
  await expect(title).toHaveText('1 payment. Jo knows.')
  await expect(bank).toHaveText(['Paid $60 0:12.5','Never sent','Never sent','Found #1 0:16'])
  await expect(app).toHaveText(['No answer 0:10','No answer 0:10','No answer 0:11','Paid 0:16'])
  await unfold(page)
  await expect(keys).toHaveAccessibleDescription('What FinanceFlow’s app does today.')
  await expect(page.locator('#gateway-stage .how')).toContainText('We can’t reach the bank to check your $60.00 transfer.')
  await page.getByRole('button', { name:'The app asks at' }).click()
  await expect(reason).toContainText('the app asks the bank by itself')
  await page.getByRole('button', { name:'Tap 3 at' }).click()
  await expect(reason).toContainText('Asking never moves money.')
  await expect(card('Jo’s phone')).toContainText('Paid')

  // A payment the bank never saw gets cancelled there, and the next one is new.
  await page.getByRole('button', { name:'Never sent', exact:true }).click()
  await expect(title).toHaveText('1 payment. Jo knows.')
  await expect(bank).toHaveText(['Never sent','Never sent','Cancelled 0:16','Paid $60 0:29.5','Found #1 0:29.5'])
  await expect(app.nth(2)).toHaveText('Not paid 0:16')
  await page.getByRole('button', { name:'Tap 2 at' }).click()
  await expect(reason).toContainText('if the payment still turns up late, the bank refuses it')
  await expect(card('Checking')).toContainText('$500')

  // Without a key, every tap is a new payment.
  await page.getByRole('button', { name:'Paid twice' }).click()
  await expect(page).toHaveURL(/#gateway\/_,12,4,0\.11\.16$/)
  await expect(keys).toHaveAccessibleDescription('Every tap sends the payment again. FinanceFlow’s app had no retry key before December 25, 2026.')
  await expect(title).toHaveText('2 errors. 2 payments.')
  await expect(app).toHaveText(['Error 0:10','Error 0:11','Paid 0:16'])
  await expect(bank).toHaveText(['Paid $60 0:12.5','Never sent','Paid $60 0:16'])
  await expect(reason).toContainText('Tap 1 paid anyway. Tap 2 never reached the bank, because the gateway had shut.')

  // At the first error the money is still there. Two and a half seconds later it isn't.
  await expect(card('Jo’s phone')).toContainText('Error')
  await expect(card('Gateway')).toContainText('5/5 timed out')
  await expect(card('Checking')).toContainText('$500')
  await time.focus()
  for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowRight')
  await expect(card('Checking')).toContainText('$440')
  await expect(time).toHaveAttribute('aria-valuetext', /^0:12\.5\. Jo’s phone: Error, Tap 2 at 0:11\. Gateway: Shut/)

  // Anywhere on the row works.
  await bank.nth(1).click()
  await expect(reason).toContainText('It answers at once with the same message, but this payment was never sent.')
  await page.getByRole('button', { name:'Tap 1 at' }).press('Enter')
  await expect(reason).toContainText('Jo never sees that reply.')
  // The same tap again goes back to the whole run.
  await page.getByRole('button', { name:'Tap 1 at' }).press('Enter')
  await expect(reason).toContainText('Tap 1 paid anyway.')

  // The first fix: the same payment again, with one key.
  await choose('Same key')
  await expect(keys).toHaveAccessibleDescription('Every tap sends the payment again. FinanceFlow’s first fix, from December 25, 2026, reused the key after an error.')
  await expect(title).toHaveText('2 errors. 1 payment.')
  await expect(bank.last()).toHaveText('Copy of #1 0:16')
  await expect(app.last()).toHaveText('Paid 0:16')
  await choose('No key')

  // A bank that answers inside the limit leaves nothing to guess.
  const lock = page.getByRole('slider', { name:'Cafe’s account locked for' })
  await lock.fill('9')
  await expect(title).toHaveText('0 errors. 3 payments.')
  // One customer fewer and the gateway stays open.
  await visit('_,12,5,11.12.16')
  await expect(bank).toHaveText(['Never sent','Never sent','Paid $60 0:16'])
  await page.getByRole('slider', { name:'Others paying at 0:00' }).fill('4')
  await expect(app.first()).toHaveText('Paid 0:12.5')

  // The cards follow the last thing that happened, and count the places left in a test.
  await visit('_,12,0,0.5')
  await expect(card('Jo’s phone')).toContainText('Tap 1 at 0:10')
  await visit('_,29,5,15.16.17.18')
  await page.getByRole('button', { name:'Tap 4 at' }).click()
  await expect(card('Gateway')).toContainText('0 calls left')
  await expect(card('Jo’s phone')).toContainText('Tap 4 at 0:18')
  await expect(page.locator('.plot .no')).toHaveCount(4)
  const tops = await page.locator('.plot .no').evaluateAll(marks => marks.map(mark => mark.getBoundingClientRect().top))
  expect(new Set(tops).size).toBe(4)
  if (page.viewportSize().width < 500) await expect(page.locator('.gateway-result')).toHaveText('4 errors. 3 payments.')

  await page.getByRole('button', { name:'Slow bank' }).click()
  await expect(title).toHaveText('1 payment. Jo knows.')
  await expect(bank).toHaveText(['Paid $60 0:12.5','Found #1 0:12.5'])
  await visit('_,12,0,0.11')
  await expect(title).toHaveText('1 error. 2 payments.')
  const add = page.getByRole('button', { name:'+ Tap again' }), remove = page.getByRole('button', { name:'− Last tap' })
  await add.click()
  await add.click()
  await expect(add).toBeDisabled()
  await expect(remove).toBeFocused()
  await remove.click()
  await tap(1).getByRole('button', { name:'Tap 1 later' }).click()
  await expect(page).toHaveURL(/#gateway\/_,12,0,1\.11\.14$/)
  await tap(1).getByRole('button', { name:'Tap 1 earlier' }).click()
  await expect(tap(1).getByRole('button', { name:'Tap 1 earlier' })).toBeDisabled()
  await expect(tap(1).getByRole('button', { name:'Tap 1 later' })).toBeFocused()

  const pending = page.waitForEvent('download')
  await page.locator('.how > summary:visible').click()
  await page.locator('#gateway-test').click()
  const download = await pending
  expect(download.suggestedFilename()).toBe('PressGatewayPostgresTest.java')
  const java = await readFile(await download.path(), 'utf8')
  expect(java).toContain('replay(12.5, 0, 3, "CLOSED",')
  await page.locator('#share').click()
  const url = await page.locator('#url').inputValue()
  expect(url).toBe(page.url())
  expect(java).toContain(url.split('#')[1])
  await expect(page.locator('#embed')).toHaveValue(new RegExp(url.split('#')[1]))
  const other = await context.newPage()
  await other.goto(url)
  await expect(other.locator('#gateway-title')).toHaveText('1 error. 3 payments.')
  await other.close()
  await page.getByRole('button', { name:'Close', exact:true }).click()

  await remove.click()
  await remove.click()
  await expect(remove).toBeDisabled()
  await page.locator('#gateway-reset').click()
  await expect(title).toHaveText('1 payment. Jo knows.')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize().width)
  await page.getByRole('link', { name:'Machine', exact:true }).click()
  await expect(page.locator('#ledger')).toBeVisible()
  expect(errors).toEqual([])
})
