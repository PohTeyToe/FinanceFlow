import { test, expect } from '@playwright/test'
import { showMe, unfold } from './open.js'
import { readFile } from 'node:fs/promises'

const parts = page => ({
  title:page.locator('#locks-title'), reason:page.locator('#locks-reason'), said:page.locator('#locks-say'),
  balances:page.locator('.locks-accounts b'), locks:page.locator('.locks-accounts span'), sum:page.locator('.locks-sum b'),
  jo:page.locator('[data-move=j]'), sam:page.locator('[data-move=s]'), second:page.getByRole('button', { name:'One second later' }), tape:page.locator('.locks-tape button'),
  orders:page.locator('.locks-orders button'), button:name => page.getByRole('button', { name, exact:true })
})

test('get two payments stuck, see why today’s can’t, and take the run away', async ({ page, context }) => {
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.emulateMedia({ reducedMotion:'reduce' })
  await page.goto('/')
  await page.getByRole('link', { name:/^Locks/ }).click()
  await page.getByRole('button', { name:'Yes', exact:true }).click()
  await expect(page).toHaveURL(/#locks\/t6000\.4000,jsjjss$/)
  await expect(page.locator('#thing')).toContainText('You said Yes')
  const { title, reason, said, balances, locks, sum, jo, sam, second, tape, orders, button } = parts(page)
  await expect(title).toHaveText('No. They take turns.')
  await expect(balances).toHaveText(['$480','$520'])
  await expect(page.locator('#locks-tally')).toHaveText('6 ways it can go. None get stuck.')
  await page.locator('#locks-tally').click()
  await expect(orders).toHaveCount(6)
  await expect(orders.first()).toBeVisible()

  // Today: Sam's payment stands in line for the same lock.
  await button('Start over').click()
  await expect(title).toHaveText('Who goes first?')
  await expect(jo).toBeFocused()
  await jo.press('Enter')
  await expect(locks).toHaveText(['Jo has the lock','Unlocked'])
  await sam.click()
  await expect(title).toHaveText('Sam waits.')
  await expect(locks.first()).toHaveText('Jo has the lock, Sam waits')
  await expect(sam).toHaveText('Sam waits')
  await expect(sam).toHaveAttribute('aria-disabled','true')
  await sam.dispatchEvent('click')
  await expect(page).toHaveURL(/,js$/)
  await jo.click()
  await jo.click()
  await expect(title).toHaveText('Jo paid.')
  await expect(locks.first()).toHaveText('Sam has the lock')
  await expect(said).toContainText('Jo has $440, Sam has $560.')

  // The old order, by hand.
  await unfold(page)
  await button('Its own first').click()
  await expect(page.locator('#locks-stage .not-today')).toHaveText('FinanceFlow did this until December 14, 2026.')
  await expect(page.locator('#locks-tally')).toHaveText('8 ways it can go. 4 get stuck.')
  await expect(title).toHaveText('Who goes first?')
  for (const who of [jo, sam, jo, sam]) await who.click()
  await expect(title).toHaveText('They got stuck.')
  // Each has one lock and waits for the other one, until the bank steps in.
  await expect(locks).toHaveText(['Jo has the lock, Sam waits','Sam has the lock, Jo waits'])
  await expect(button('Stuck')).toHaveAttribute('aria-pressed','true')
  await expect(jo).toBeHidden()
  await expect(second).toBeFocused()
  await second.press('Enter')
  await expect(title).toHaveText('Sam gets an error.')
  await expect(sam).toBeFocused()
  await expect(reason).toContainText('cancelled Sam’s')
  await expect(locks).toHaveText(['Jo has the lock','Jo has the lock'])
  await expect(balances).toHaveText(['$500','$500'])
  await expect(sam).toHaveText('Sam pays again')
  await jo.click()
  await expect(sam).toHaveText('Sam pays again')
  await expect(reason).toContainText('Sam still has to pay again')
  for (let i = 0; i < 3; i++) await sam.click()
  await expect(title).toHaveText('Both paid in the end.')
  await expect(button('Start over')).toBeFocused()

  // Back to an earlier step and on from there with the other one.
  await tape.nth(1).click()
  await expect(tape.nth(1)).toBeFocused()
  await expect(title).toHaveText('Jo has one lock.')
  await jo.click()
  await expect(page).toHaveURL(/#locks\/o6000\.4000,jj$/)
  await expect(tape).toHaveCount(3)

  // Without locks the money itself goes wrong.
  await button('No locks').click()
  await expect(page.locator('#locks-stage .not-today')).toHaveText('FinanceFlow never does this.')
  await expect(title).toHaveText('Jo’s payment is gone.')
  await expect(locks).toHaveText(['No lock','No lock'])
  await orders.and(page.getByRole('button', { name:'Jo, Sam, Sam, Sam, Jo, Jo. Goes wrong' })).click()
  await expect(title).toHaveText('$40 is missing.')
  await expect(sum).toHaveText('$960')
  await expect(page.locator('.locks-sum')).toHaveClass(/is-off/)

  const amount = page.getByLabel('Jo pays Sam')
  await amount.fill('500.01')
  await expect(amount).toHaveAttribute('aria-invalid','true')
  await expect(title).toHaveText('Check the amount.')
  for (const id of ['share','locks-test']) await expect(page.locator('#'+id)).toBeDisabled()
  await expect(page.locator('.locks-board')).toHaveJSProperty('inert',true)
  // Another way to lock brings back the last good amount and keeps the other one.
  await page.getByLabel('Sam pays Jo').fill('123.45')
  await button('Its own first').click()
  await expect(page.getByLabel('Sam pays Jo')).toHaveValue('123.45')
  await page.getByLabel('Sam pays Jo').fill('40')
  await expect(amount).toHaveValue('60')
  await expect(page.locator('#locks-tally')).toHaveText('8 ways it can go. 4 get stuck.')
  await expect(page.locator('#locks-test')).toBeDisabled()
  await button('Nothing').click()
  for (const who of [jo, sam, sam, sam, jo, jo]) await who.click()
  await expect(title).toHaveText('$40 is missing.')
  await amount.fill('12.34')
  await expect(page).toHaveURL(/#locks\/n1234\.4000,jsssjj$/)

  const saved = page.waitForEvent('download')
  await page.locator('.how:visible > summary').click()
  await button('Save JUnit test').click()
  const file = await saved
  expect(file.suggestedFilename()).toBe('PressLocksPostgresTest.java')
  const java = await readFile(await file.path(), 'utf8')
  expect(java).toContain('// locks/n1234.4000,jsssjj')
  expect(java).toContain("step('s', 'p', 46000, new Bank(54000, 46000, \"--\", 50000, null, 50000, 50000));")
  await page.locator('#share').click()
  const url = await page.locator('#url').inputValue()
  expect(url).toMatch(/#locks\/n1234\.4000,jsssjj$/)
  await expect(page.locator('#embed')).toHaveValue(new RegExp(url))
  await page.keyboard.press('Escape')
  const other = await context.newPage()
  await other.goto(url)
  await expect(other.locator('.locks-sum b')).toHaveText('$960')
  await expect(other.getByLabel('Sam pays Jo')).toHaveValue('40')
  await other.close()
  expect(errors).toEqual([])
})

test('the race recording leads to the locks', async ({ page }) => {
  await page.goto('/#race/cross')
  await page.getByRole('link', { name:'Can two payments get stuck?' }).click()
  await showMe(page)
  await expect(page).toHaveURL(/#locks\/t6000\.4000,jsjjss$/)
})

// Every step of every order at every width: nothing is cut off, and the two buttons stay under the thumb.
for (const width of [320, 360, 375, 390, 768, 781, 900, 1001, 1181, 1440]) test('the longest runs fit at '+width+', and nothing moves between steps', async ({ page }) => {
  await page.emulateMedia({ reducedMotion:'reduce' })
  await page.goto('/#locks/t6000.4000,js')
  await page.setViewportSize({ width, height:844 })
  await page.locator('#locks-tally').click()
  const places = new Set()
  for (const code of ['t6000.4000,jsjjss', 'o49999.12345,jsjsbsjss', 'o49999.12345,sjsjbsjjj', 'o6000.4000,jssjbsjjj', 'o49999.49999,jsjs', 'n49999.12345,jssjsj', 'n49999.12345,sjssjj', 'n49999.12345,jjsjss']) {
    await page.evaluate(hash => { location.hash = hash }, 'locks/'+code)
    await expect(page).toHaveURL(new RegExp(code.replace('.', '\\.')+'$'))
    // Read every step in one go. The page paints at once.
    const seen = await page.evaluate(() => {
      const tape = document.querySelector('.locks-tape'), places = new Set(), clipped = []
      for (let i = 0; i < tape.children.length; i++) {
        tape.children[i].click()
        places.add(Math.round(document.querySelector('.locks-moves').getBoundingClientRect().top + scrollY))
        for (const e of document.querySelectorAll('.locks-accounts > div, .locks-accounts p, .locks-payments section, .locks-payments li, .locks-moves button, .locks-tape button, .locks-orders button')) {
          const box = e.getBoundingClientRect()
          if (box.width && (e.scrollWidth > e.clientWidth + 1 || [...e.children].some(part => !part.matches('.sr') && part.getBoundingClientRect().right > box.right + 1))) clipped.push(e.textContent.trim())
        }
      }
      return { places:[...places], clipped:[...new Set(clipped)], over:document.documentElement.scrollWidth - innerWidth }
    })
    expect(seen.clipped, code+' at '+width).toEqual([])
    // The first screen of a phone holds the buttons, and the word that FinanceFlow doesn't do this.
    if (width === 390) {
      expect(seen.places[0]).toBeLessThan(700)
      if (code[0] !== 't') expect(await page.locator('#locks-stage .not-today').evaluate(note => note.getBoundingClientRect().bottom + scrollY)).toBeLessThan(844)
    }
    expect(seen.places, code+' at '+width).toHaveLength(1)
    expect(seen.over, code+' at '+width).toBeLessThanOrEqual(0)
    places.add(seen.places[0])
  }
  // Another example leaves them there too.
  expect([...places], 'examples at '+width).toHaveLength(1)
})
