import { test, expect } from '@playwright/test'
import { showMe, unfold } from './open.js'
import { readFile } from 'node:fs/promises'

const look = page => ({
  title:page.locator('#again-title'), reason:page.locator('#again-reason'), said:page.locator('#again-say'),
  tap:page.locator('#again-tap'), count:page.locator('#again-count'), over:page.locator('#again-over'),
  first:page.locator('#again-look'), ends:page.locator('.again-end > p'), note:page.locator('#again-stage .not-today'),
  lane:world => page.locator('.again-lanes [data-world='+world+']'), things:world => page.locator('.again-lanes [data-world='+world+'] .again-end span'),
  button:name => page.getByRole('group', { name:'Buttons' }).getByRole('button', { name, exact:true })
})

test('tap Open account until the accounts pile up, and take the run away', async ({ page, context }) => {
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.emulateMedia({ reducedMotion:'reduce' })
  await page.goto('/')
  await page.getByRole('link', { name:/^Again/ }).click()
  await page.getByRole('button', { name:'One', exact:true }).click()
  await expect(page).toHaveURL(/#again\/o10000,2$/)
  await expect(page.locator('#thing')).toContainText('You said One')
  const { title, said, tap, count, over, first, ends, lane, things } = look(page)
  await expect(title).toHaveText('Two, with $100 in each.')
  await expect(ends).toHaveText(['✓ 1 account','✕ 2 accounts','✕ 2 accounts'])
  await expect(things('lost')).toHaveText(['Savings$100','Savings$100'])
  await expect(over).toBeHidden()

  await tap.press('Enter')
  await expect(title).toHaveText('Not safe. Up to 3 accounts.')
  await expect(tap).toBeFocused()
  await tap.click()
  await expect(ends).toHaveText(['✓ 1 account','✕ 4 accounts','✕ 4 accounts'])
  await expect(things('slow')).toHaveCount(4)
  await expect(count).toHaveText('Jo tapped 4 times and gives up.')
  await expect(tap).toBeDisabled()
  await expect(over).toBeFocused()
  await expect(lane('slow').locator('li')).toHaveText(['4th tapOpenedJo hears this','1st tap, lateOpened','2nd tap, lateOpened','3rd tap, lateOpened'])
  await expect(lane('never').locator('li')).toHaveText(['1st tapLost','2nd tapLost','3rd tapLost','4th tapOpenedJo hears this'])
  await expect(said).toContainText('The answers got lost: 4 accounts.')

  // Looking stops Jo in one of the three, and not in the one that's still on its way.
  await first.click()
  await expect(first).toHaveAttribute('aria-checked','true')
  await expect(title).toHaveText('Looking isn’t enough.')
  await expect(ends).toHaveText(['✓ 1 account','✓ 1 account','✕ 4 accounts'])
  await expect(lane('lost').locator('li')).toHaveText(['1st tapOpened','Jo looksIt’s thereJo stops'])
  await expect(page).toHaveURL(/#again\/o10000,4l$/)
  await over.click()
  await expect(tap).toBeFocused()
  await expect(ends).toHaveText(['✓ 1 account','✓ 1 account','✕ 2 accounts'])

  // A friend opens the same run.
  await page.locator('#share').click()
  const url = await page.locator('#url').inputValue()
  expect(url).toMatch(/#again\/o10000,2l$/)
  const friend = await context.newPage()
  await friend.goto(url)
  await expect(friend.locator('#again-title')).toHaveText('Looking isn’t enough.')
  await friend.close()
  expect(errors).toEqual([])
})

test('every button ends where FinanceFlow leaves it', async ({ page }) => {
  await page.emulateMedia({ reducedMotion:'reduce' })
  await page.goto('/#again/o10000,2')
  const { title, reason, tap, first, ends, lane, note, button, things } = look(page)
  for (const [name, press, heading, end, lost] of [
    ['Pay', 'Pay', 'Safe to try again.', ['✓ Paid once','✓ Paid once','✓ Paid once'], ['1st tapPaid','2nd tapCopyJo hears this']],
    ['Sign up', 'Sign up', 'Safe, but it sounds like a no.', ['✓ 1 login','✓ 1 login','✓ 1 login'], ['1st tapSigned up','2nd tapTakenJo hears this']],
    ['Close account', 'Close account', 'Safe, but it sounds like a no.', ['✓ Closed','✓ Closed','✓ Closed'], ['1st tapClosed','2nd tapNot foundJo hears this']],
    ['Rename', 'Save name', 'Safe to try again.', ['✓ Named Rent','✓ Named Rent','✓ Named Rent'], ['1st tapRent','2nd tapRentJo hears this']],
    ['Change of mind', 'Save name', 'The old name can win.', ['✓ Named Trips','✓ Named Trips','✕ Named Rent'], ['1st tapRent','2nd tapTripsJo hears this']]
  ]) {
    await button(name).click()
    await expect(button(name)).toHaveAttribute('aria-pressed','true')
    await expect(tap).toHaveText(press)
    await expect(title).toHaveText(heading)
    await expect(ends).toHaveText(end)
    await expect(lane('lost').locator('li')).toHaveText(lost)
    await expect(note).toBeHidden()
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), name).toBeLessThanOrEqual(0)
  }
  // Nothing to look for once Jo wants another name.
  await expect(first).toBeHidden()
  await button('Close account').click()
  await expect(reason).toContainText('hears “Account not found”')
  await first.click()
  await expect(title).toHaveText('Safe to try again.')
  await expect(page.locator('#again-look-label')).toHaveText('Look at the accounts first')
  await button('Sign up').click()
  await expect(page.locator('#again-look-label')).toHaveText('Try to sign in first')

  // The table compares them, and a tap opens one.
  await page.locator('#again-tally').click()
  await expect(page.locator('#again-tally')).toHaveText('6 things Jo can do. 4 are safe to try again.')
  await expect(page.locator('#again-stage .ways tbody tr')).toHaveCount(6)
  await expect(page.locator('#again-stage .ways td.bad')).toHaveText(['2 accounts','2 accounts','Rent'])
  await page.locator('#again-stage .ways').getByRole('button', { name:'Pay' }).click()
  await expect(page).toHaveURL(/#again\/pA6000,2$/)
  await expect(things('lost')).toHaveText(['Cafe$60'])
})

test('change the amount and the key, and survive a bad amount', async ({ page }) => {
  await page.emulateMedia({ reducedMotion:'reduce' })
  await page.goto('/#again')
  await showMe(page)
  const { title, tap, ends, note, button, things } = look(page), amount = page.locator('#again-amount'), key = page.getByRole('switch', { name:'Retry key' })
  await expect(page.locator('#again-stage .more')).not.toHaveAttribute('open')
  await unfold(page)
  await expect(page.getByLabel('Opening deposit')).toHaveValue('100')
  await expect(key).toBeHidden()
  await amount.fill('0')
  await expect(things('lost')).toHaveText(['Savings$0','Savings$0'])
  await expect(page).toHaveURL(/#again\/o0,2$/)
  for (const bad of ['', '1000', '1.234', '-1', '.']) {
    await amount.fill(bad)
    await expect(amount).toHaveAttribute('aria-invalid','true')
    await expect(page.locator('#again-error')).toHaveText('Enter $0 to $999.99 with up to two decimals.')
    await expect(page.locator('#share')).toBeDisabled()
    await expect(page.locator('.again-board')).toHaveAttribute('inert')
  }
  // Another button has an amount of its own, so the bad one is gone.
  await button('Pay').click()
  await expect(amount).toHaveValue('60')
  await expect(page.locator('#share')).toBeEnabled()
  await key.click()
  await expect(title).toHaveText('Not safe. Jo can pay twice.')
  await expect(note).toHaveText('FinanceFlow’s app always sends a key.')
  await tap.click()
  await expect(ends).toHaveText(['✓ Paid once','✕ Paid 3 times','✕ Paid 3 times'])
  await amount.fill('100.01')
  await expect(page.locator('#again-error')).toHaveText('Enter $0.01 to $100 with up to two decimals.')
  await amount.fill('12.5')
  await expect(things('lost')).toHaveText(['Cafe$12.50','Cafe$12.50','Cafe$12.50'])
  await button('Open account').click()
  await expect(amount).toHaveValue('0')
  await expect(note).toBeHidden()
})

test('save a test for each service', async ({ page }) => {
  await page.goto('/#again/c,3l')
  await page.locator('#again-stage .how summary').click()
  const save = async () => {
    const [file] = await Promise.all([page.waitForEvent('download'), page.locator('#again-test').click()])
    return [file.suggestedFilename(), await readFile(await file.path(), 'utf8')]
  }
  const [name, accounts] = await save()
  expect(name).toBe('PressAgainPostgresTest.java')
  expect(accounts).toContain('package com.financeflow.account.service;')
  expect(accounts).toContain('// again/c,3l. The answers got lost.')
  await expect(page.locator('#again-java')).toHaveText('Java accounts')
  const { button } = look(page)
  await button('Sign up').click()
  expect((await save())[1]).toContain('package com.financeflow.auth.service;')
  await button('Pay').click()
  const [other, payments] = await save()
  expect(other).toBe('PressPostgresTest.java')
  expect(payments).toContain('package com.financeflow.transaction.service;')
  await expect(page.locator('#again-java')).toHaveText('Java transfer')
})

test('the board is easy to tap and never wider than the screen', async ({ page }) => {
  for (const code of ['o99999,4', 'o99999,4l', 'p_10000,4', 's,4', 'c,4', 'm,4']) {
    await page.goto('about:blank')
    await page.goto('/#again/'+code)
    await expect(page.locator('#again-title')).not.toBeEmpty()
    const cut = await page.evaluate(() => [...document.querySelectorAll('#again-tap span, .again-lanes h2, .again-lanes li, .again-lanes li b, .again-end p, .again-end span')]
      .filter(e => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline').map(e => e.textContent))
    expect(cut, code).toEqual([])
    // Each line stays one line, and nothing is unnamed.
    expect(await page.locator('.again-lanes li span, .again-lanes li b').evaluateAll(all => all.filter(e => e.getBoundingClientRect().height > 26).map(e => e.textContent)), code).toEqual([])
    await expect(page.locator('#again-stage')).not.toContainText(/NaN|undefined|null/)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), code).toBeLessThanOrEqual(0)
    for (const control of await page.locator('#again-stage button:visible').all()) {
      const box = await control.boundingBox()
      expect(Math.max(box.height, await control.evaluate(e => e.matches('.switch') ? 44 : 0)), code).toBeGreaterThanOrEqual(43.5)
    }
  }
})

test('calm motion keeps everything still, and only a tap drops something new', async ({ page }) => {
  const moving = () => page.evaluate(() => document.querySelector('.again-board').getAnimations({ subtree:true }).filter(a => a.animationName === 'again-drop').length)
  await page.goto('/#again/o10000,2')
  await expect(page.locator('.again-end .drop')).toHaveCount(0)
  await page.locator('#again-tap').click()
  await expect(page.locator('.again-end .drop')).toHaveCount(2)
  await page.emulateMedia({ reducedMotion:'reduce' })
  await page.locator('#again-tap').click()
  expect(await moving()).toBe(0)
})
