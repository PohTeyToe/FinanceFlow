import { test, expect } from '@playwright/test'
import { showMe, showRun, unfold } from './open.js'
import { readFile } from 'node:fs/promises'

test('answer the assistant’s offers, lose the bank’s reply and replay a shared run', async ({ page, context }) => {
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.emulateMedia({ reducedMotion:'reduce' })
  await page.goto('/')
  await page.getByRole('link', { name:/^Offer/ }).click()
  await showRun(page)
  await expect(page).toHaveURL(/#confirm\/500,y1x,n1$/)
  const title = page.locator('#offers-title'), reason = page.locator('#offers-reason')
  const bank = page.getByRole('region', { name:'The bank' }), app = page.getByRole('region', { name:'Jo’s app' })
  const offer = n => app.getByRole('region', { name:'Offer #'+n })
  const button = name => page.getByRole('button', { name, exact:true })
  const results = page.locator('.offer-steps em')
  await expect(title).toHaveText('Jo said no. Paid anyway.')
  await expect(results).toHaveText(['Offer #1','No answer','Too late'])
  await expect(offer(1)).toContainText('Sent')
  await expect(app).toContainText('FinanceFlow on offer #1 · 409It is not known yet whether the money moved. Confirm again to finish this transfer.')
  await expect(bank).toContainText('$440')

  // The same offer returns a copy. A new one pays again.
  await button('Yes to offer #1').click()
  await expect(title).toHaveText('Another yes. Just a copy.')
  await expect(bank).toContainText('Copy of #1')
  await expect(offer(1)).toContainText('Paid')
  const row = await button('Ask again').boundingBox()
  await button('Ask again').click()
  // The buttons above the offers stay put, so a second tap lands on the same one.
  expect((await button('Ask again').boundingBox()).y).toBeCloseTo(row.y, 0)
  await button('Yes to offer #2').press('Enter')
  await expect(title).toHaveText('Jo paid twice.')
  await expect(bank.getByRole('listitem')).toHaveText(['Receipt #1Offer #1','Receipt #2Offer #2'])
  await expect(page).toHaveURL(/#confirm\/500,y1x,n1,y1,a,y2$/)

  // Go back to the first offer and say no before anything was sent.
  await page.locator('.offer-steps button').first().click()
  await expect(title).toHaveText('The AI made an offer.')
  await button('No to offer #1').click()
  await expect(title).toHaveText('Jo said no. Not paid.')
  await expect(page).toHaveURL(/#confirm\/500,n1$/)
  await button('Undo').click()
  await expect(page).toHaveURL(/#confirm\/500,y1x,n1,y1,a,y2$/)

  // A request that never arrives gets the same words, and nothing is paid.
  await button('Start over').click()
  await expect(page.locator('.offer-steps button').first()).toBeFocused()
  await unfold(page)
  await button('Never arrives').click()
  await button('Yes to offer #1').click()
  await expect(title).toHaveText('Jo said yes. No answer.')
  await expect(bank).toContainText('Never asked')
  await expect(bank).toContainText('No payments')
  await button('No to offer #1').click()
  await expect(title).toHaveText('Jo said no. Didn’t count.')

  // A refusal is final. Money that comes later needs a new offer.
  await button('Money later').click()
  await expect(results).toHaveText(['Offer #1','Low funds','+$100','Already refused','Offer #2','Paid $60'])
  await expect(offer(1)).toContainText('Refused')
  await page.locator('.offer-steps button').nth(3).click()
  await expect(title).toHaveText('Another yes. Not sent.')
  await expect(reason).toContainText('The bank already refused offer #1')
  await expect(app).toContainText('FinanceFlow on offer #1 · 409No money moved. The bank refused the transfer. Insufficient funds in account JO-0001.')
  await page.locator('.offer-steps button').last().click()
  await button('$500').click()
  await expect(results.nth(1)).toHaveText('Paid $60')
  await button('$40').click()

  await page.locator('#share').click()
  const url = await page.locator('#url').inputValue()
  expect(url).toMatch(/#confirm\/40,y1,m,y1,a,y2$/)
  await expect(page.locator('#embed')).toHaveValue(new RegExp(url.replace(/[?]/g, '\\?')))
  await page.keyboard.press('Escape')
  const shared = await context.newPage()
  await shared.goto(url)
  await expect(shared.locator('.offer-steps em').last()).toHaveText('Paid $60')
  await shared.close()

  const saved = page.waitForEvent('download')
  await page.locator('.how > summary:visible').click()
  await button('Save JUnit test').click()
  const file = await saved
  expect(file.suggestedFilename()).toBe('PressConfirmPostgresTest.java')
  expect(await readFile(await file.path(), 'utf8')).toContain('// confirm/40,y1,m,y1,a,y2')

  // Eight steps is the most.
  await button('Wait 5 min').click()
  await button('Wait 5 min').click()
  await button('Yes to offer #1').click()
  await expect(button('Yes to offer #1')).toBeDisabled()
  await expect(page.locator('.offer-steps button').last()).toBeFocused()

  // Undoing back to a full run leaves focus on a step.
  await page.reload()
  await button('$500').click()
  await button('Undo').press('Enter')
  await expect(page.locator('.offer-steps button').last()).toBeFocused()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  expect(errors).toEqual([])
})

test('Agent desk leads to Second thoughts', async ({ page }) => {
  await page.goto('/#agent/savings')
  await page.getByRole('link', { name:'Can I take back a yes?' }).click()
  await showMe(page)
  await expect(page.locator('#offers-title')).toHaveText('Yes. The no came too late.')
})
