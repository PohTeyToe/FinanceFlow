import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'

test('write session steps, lose a refresh reply and replay a shared run', async ({ page, context }) => {
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.emulateMedia({ reducedMotion:'reduce' })
  await page.goto('/')
  await page.getByRole('link', { name:'Can a lost reply sign me out?' }).click()
  await expect(page).toHaveURL(/#session\/L5px,L6i,L7p,0$/)
  const title = page.locator('#session-title'), reason = page.locator('#session-reason')
  const results = page.locator('.session-board tbody td:nth-child(3)')
  const step = n => page.getByRole('listitem', { name:'Step '+n })
  const holder = name => page.getByRole('region', { name:new RegExp('^'+name+' at ') })
  await expect(title).toHaveText('1 surprise sign-out. 1 payment.')
  await expect(results).toHaveText(['Token #1','Signed out','Token #3','Paid $60'])
  await expect(reason).toContainText('swaps refresh token #1 for #2, but the reply is lost.')
  await expect(holder('auth-service')).toContainText('#2')
  await expect(holder('Laptop')).toContainText('Sign-in page')

  // Tap a step to see who holds what.
  await page.getByRole('button', { name:'Laptop Pays the Cafe $60' }).last().press('Enter')
  await expect(reason).toHaveText('The laptop’s access token is good until 11:30, so the payment goes through.')
  await expect(holder('Laptop')).toContainText('Works until 11:30')

  // With the reply, the same payment goes through and Jo stays signed in.
  await step(2).getByRole('button', { name:'Lose the refresh reply in step 2' }).click()
  await expect(title).toHaveText('0 surprise sign-outs. 2 payments.')
  await expect(results.nth(1)).toHaveText('Paid $60')
  await expect(holder('Laptop')).toContainText('#2')
  // At 9:45 the access token still works, so there is no reply to lose.
  for (let i = 0; i < 2; i++) await step(2).getByRole('button', { name:'Step 2 earlier' }).click()
  await expect(step(2).locator('output')).toHaveText('9:45')
  await expect(step(2).getByRole('button', { name:/Lose the refresh/ })).toBeDisabled()
  await expect(page).toHaveURL(/#session\/L3p,L6i,L7p,0$/)

  await page.getByRole('button', { name:'All at once' }).click()
  await expect(results).toHaveText(['Token #1','Signed out','Not sent'])
  await expect(reason).toContainText('offers refresh token #1 three times. The first gets #2. The others fail')
  await page.getByRole('button', { name:'Share one' }).click()
  await expect(title).toHaveText('0 surprise sign-outs. 1 payment.')
  await page.getByRole('button', { name:'Each sends one' }).click()

  await page.getByRole('button', { name:'Lost phone' }).click()
  await expect(reason).toContainText('Its refresh token #2 is already dead, but no service looks at it')
  await expect(holder('Phone')).toHaveClass(/dead/)
  await expect(results).toHaveText(['Token #1','Token #2','Signed out','Paid $60','Signed out'])
  // A refused refresh has no reply to lose.
  await expect(step(5).getByRole('button', { name:/Lose the refresh/ })).toHaveText('Refused')
  await expect(step(5).getByRole('button', { name:/Lose the refresh/ })).toBeDisabled()

  // Write a step of your own: the phone signs in again and pays.
  const add = page.getByRole('button', { name:'+ Step' })
  const remove = page.getByRole('button', { name:'− Last' })
  await add.click()
  await add.click()
  await expect(add).toBeDisabled()
  await remove.click()
  await expect(add).toBeEnabled()
  await step(6).getByLabel('Action for step 6').selectOption('Signs in')
  await expect(results.last()).toHaveText('Token #3')
  await step(6).getByRole('button', { name:'Laptop' }).click()
  await expect(holder('Laptop')).toContainText('#3')
  await step(6).getByRole('button', { name:'Step 6 later' }).click()
  await expect(page).toHaveURL(/#session\/P1i,L3o,P4p,P5p,L8i,0$/)

  const pending = page.waitForEvent('download')
  await page.locator('#session-test').click()
  const download = await pending
  expect(download.suggestedFilename()).toBe('PressSessionPostgresTest.java')
  const java = await readFile(await download.path(), 'utf8')
  expect(java).toContain('package com.financeflow.auth.service;')
  expect(java).toContain('signOut(15);')
  await page.locator('#share-session').click()
  const url = await page.locator('#url').inputValue()
  expect(url).toBe(page.url())
  expect(java).toContain(url.split('#')[1])
  await expect(page.locator('#embed')).toHaveValue(new RegExp(url.split('#')[1]))
  const other = await context.newPage()
  await other.goto(url)
  await expect(other.locator('.session-board tbody td:nth-child(3)').last()).toHaveText('Token #3')
  await other.close()
  await page.getByRole('button', { name:'Close', exact:true }).click()

  for (let i = 0; i < 4; i++) await remove.click()
  await expect(remove).toBeDisabled()
  await expect(results).toHaveCount(2)
  await page.locator('#session-reset').click()
  await expect(title).toHaveText('1 surprise sign-out. 1 payment.')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize().width)
  await page.getByRole('link', { name:'Machine', exact:true }).click()
  await expect(page.locator('#ledger')).toBeVisible()
  expect(errors).toEqual([])
})
