import { test, expect } from '@playwright/test'
import { showMe, unfold } from './open.js'
import { everyBuild } from '../src/parts.js'
import { readFile } from 'node:fs/promises'

const look = page => ({
  title:page.locator('#parts-title'), reason:page.locator('#parts-reason'), said:page.locator('#parts-say'),
  taps:page.locator('.parts-tap'), sums:page.locator('.parts-sum b'), note:page.locator('#parts-stage .not-today'),
  part:name => page.locator('.parts-drop').getByRole('button', { name }), tiles:page.locator('.parts-ways button'),
  button:name => page.getByRole('button', { name, exact:true })
})

test('take the bank apart until Jo pays twice, and take the run away', async ({ page, context }) => {
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.emulateMedia({ reducedMotion:'reduce' })
  await page.goto('/')
  await page.getByRole('link', { name:/^Parts/ }).click()
  await page.getByRole('button', { name:'One', exact:true }).click()
  await expect(page).toHaveURL(/#parts\/lkt6000$/)
  await expect(page.locator('#thing')).toContainText('You said One')
  const { title, reason, said, taps, sums, note, part, tiles, button } = look(page)
  await expect(title).toHaveText('Two, the right two.')
  await expect(taps).toHaveText(['Paid $60','Paid $60'])
  await expect(sums).toHaveText(['$380','$120'])
  await expect(note).toHaveText('FinanceFlow has all three parts.')

  // Put the rule back, and the database catches it.
  await part(/One payment per key/).press('Enter')
  await expect(part(/One payment per key/)).toBeFocused()
  await expect(part(/One payment per key/)).toHaveText(/Take out$/)
  await expect(title).toHaveText('Paid, then an error.')
  await expect(taps).toHaveText(['Paid $60','Error'])
  await expect(sums).toHaveText(['$440','$60'])
  await expect(button('One out')).toHaveAttribute('aria-pressed','true')
  // One after the other, nobody has to wait.
  await button('One, then one').click()
  await expect(title).toHaveText('Jo paid once.')
  await expect(reason).toContainText('It came later')
  await expect(taps).toHaveText(['Paid $60','Copy of #1'])
  await part(/Wait in line/).click()
  await expect(note).toBeHidden()
  await expect(said).toContainText('Jo has $440, the Cafe has $60.')
  await part(/Look for a receipt/).click()
  await part(/One payment per key/).click()
  await expect(part(/Look for a receipt/)).toHaveText('Look for a receiptTaken out.Put back')
  await expect(title).toHaveText('Jo paid twice.')
  await expect(reason).toContainText('Nobody looked')
  await expect(page).toHaveURL(/#parts\/rka6000$/)

  // Every way, one tap each.
  await expect(page.locator('#parts-tally')).toHaveText('16 ways to build it. Jo pays twice in 5.')
  await page.locator('#parts-tally').click()
  await expect(tiles).toHaveCount(16)
  await expect(page.locator('.parts-ways .bad')).toHaveCount(5)
  for (const [i, run] of everyBuild(6000).entries()) {
    await tiles.nth(i).click()
    await expect(tiles.nth(i)).toHaveAttribute('aria-pressed','true')
    await expect(page).toHaveURL(new RegExp('#'+run.path+'$'))
    await expect(sums.last()).toHaveText(run.payments > 1 ? '$120' : '$60')
    await expect(tiles.nth(i)).toHaveAccessibleName(run.payments > 1 ? /Pays twice$/ : /Pays once$/)
  }
  await expect(page.getByRole('group', { name:'At once' }).getByRole('button', { name:'Without the line and the rule. Pays twice' })).toHaveCount(1)

  await button('Told no').click()
  await expect(title).toHaveText('Paid, then told no.')
  await expect(taps.last()).toHaveText('Not enough money')
  await expect(page.locator('#parts-tally')).toHaveText('16 ways to build it. Jo never pays twice.')
  await unfold(page)
  const amount = page.getByLabel('Jo pays the Cafe')
  await expect(amount).toHaveValue('300')
  await amount.fill('500.01')
  await expect(amount).toHaveAttribute('aria-invalid','true')
  await expect(title).toHaveText('Check the amount.')
  await expect(sums).toHaveText(['$200','$300'])
  for (const id of ['share','parts-test']) await expect(page.locator('#'+id)).toBeDisabled()
  await expect(page.locator('.parts-board')).toHaveJSProperty('inert',true)
  await amount.fill('12.34')
  await part(/One payment per key/).click()
  await expect(sums).toHaveText(['$475.32','$24.68'])

  const saved = page.waitForEvent('download')
  await page.locator('.how:visible > summary').click()
  await button('Save JUnit test').click()
  const file = await saved
  expect(file.suggestedFilename()).toBe('PressPartsPostgresTest.java')
  const java = await readFile(await file.path(), 'utf8')
  expect(java).toContain('// parts/rka1234')
  expect(java).toContain('open("rk", 1234);\n        inTurn("paid", 48766, 47532, new Bank(47532, 2468, 4));')
  await page.locator('#share').click()
  const url = await page.locator('#url').inputValue()
  expect(url).toMatch(/#parts\/rka1234$/)
  await expect(page.locator('#embed')).toHaveValue(new RegExp(url))
  await page.keyboard.press('Escape')
  const other = await context.newPage()
  await other.goto(url)
  await expect(other.locator('.parts-sum b')).toHaveText(['$475.32','$24.68'])
  await expect(other.getByLabel('Jo pays the Cafe')).toHaveValue('12.34')
  await other.close()
  expect(errors).toEqual([])
})

test('the taps fall when someone touches the bank, and never on their own', async ({ page }) => {
  await page.goto('/#parts/lkt6000')
  const { taps, button, part, title } = look(page), moving = () => page.evaluate(() => document.querySelectorAll('.parts-tap.falling').length)
  await expect(title).toHaveText('Jo paid twice.')
  expect(await moving()).toBe(0)
  await button('At once').click()
  expect(await moving()).toBe(2)
  // Changing something halfway starts over, and both still land.
  await page.waitForTimeout(300)
  await part(/One payment per key/).click()
  expect(await moving()).toBe(2)
  await expect.poll(moving, { timeout:5000 }).toBe(0)
  expect(await page.evaluate(() => document.querySelectorAll('.parts-tap')[1].getAnimations().length)).toBe(0)
  await expect(taps).toHaveText(['Paid $60','Error'])
  // The part that stopped the second tap is right under it. The first one is past all three.
  const [first, second, rule] = await Promise.all([taps.first(), taps.last(), part(/One payment per key/)].map(e => e.boundingBox()))
  expect(second.y + second.height).toBeLessThanOrEqual(rule.y)
  expect(first.y).toBeGreaterThanOrEqual(rule.y + rule.height)
})

// Someone who comes from the question sees the warning at once, and the part stays under the finger.
for (const [width, height] of [[1440, 900], [1366, 768], [390, 844], [360, 844]]) test('the answer fits at '+width+' by '+height+' and holds still', async ({ page }) => {
  await page.emulateMedia({ reducedMotion:'reduce' })
  await page.setViewportSize({ width, height })
  await page.goto('/#parts')
  await showMe(page)
  const { note, part, sums } = look(page), rule = part(/One payment per key/)
  await expect(note).toBeInViewport({ ratio:1 })
  await expect(sums.last()).toBeInViewport({ ratio:1 })
  await page.waitForTimeout(600)
  const { x, y, width:w, height:h } = await rule.boundingBox(), spot = [x + w - 40, y + h / 2]
  await page.mouse.click(...spot)
  await expect(page).toHaveURL(/#parts\/lt6000$/)
  expect((await rule.boundingBox()).y).toBeCloseTo(y, 0)
  await page.mouse.click(...spot)
  await expect(page).toHaveURL(/#parts\/lkt6000$/)
  expect((await rule.boundingBox()).y).toBeCloseTo(y, 0)
})

test('the board keeps up when the browser refuses a new link', async ({ page }) => {
  await page.emulateMedia({ reducedMotion:'reduce' })
  await page.goto('/#parts/0t6000')
  const { title, part } = look(page)
  await page.evaluate(() => { history.replaceState = () => { throw new DOMException('Too many', 'SecurityError') } })
  await part(/Wait in line/).click()
  await part(/One payment per key/).click()
  await expect(title).toHaveText('Jo paid twice.')
  await page.locator('#share').click()
  await expect(page.locator('#url')).toHaveValue(/#parts\/lkt6000$/)
})

test('a payment that got a no leads on to Wallets', async ({ page }) => {
  await page.goto('/#parts/ra30000')
  await page.getByRole('link', { name:'Can a payment that got a no go through later?' }).click()
  await showMe(page)
  await expect(page).toHaveURL(/#wallets\//)
})

// Every bank at every width: nothing is cut off and the board stays where it is.
for (const width of [320, 360, 375, 390, 768, 781, 900, 1001, 1181, 1440]) test('every bank fits at '+width+', and nothing moves between them', async ({ page }) => {
  await page.emulateMedia({ reducedMotion:'reduce' })
  await page.goto('/#parts/0t6000')
  await page.setViewportSize({ width, height:844 })
  await page.locator('#parts-tally').click()
  const places = new Set()
  for (const code of ['0t6000', 'lt12345', 'ra49999', 'lkt24999']) {
    await page.evaluate(hash => { location.hash = hash }, 'parts/'+code)
    await expect(page).toHaveURL(new RegExp(code+'$'))
    const seen = await page.evaluate(() => {
      const places = new Set(), clipped = [], tiles = document.querySelectorAll('.parts-ways button').length
      for (let i = 0; i < tiles; i++) {
        document.querySelectorAll('.parts-ways button')[i].click()
        places.add(Math.round(document.querySelector('.parts-drop').getBoundingClientRect().top + scrollY))
        for (const e of document.querySelectorAll('.parts-taps, .parts-taps button, .parts-drop, .parts-drop [data-part], .parts-drop i, .parts-tap, .parts-sum, .parts-ways button')) {
          const box = e.getBoundingClientRect()
          if (box.width && (e.scrollWidth > e.clientWidth + 1 || [...e.children].some(part => part.getBoundingClientRect().right > box.right + 1))) clipped.push(e.textContent.trim())
        }
        // Two taps next to each other never touch, and a tap never covers a part.
        const [a, b] = [...document.querySelectorAll('.parts-tap')].map(tap => tap.getBoundingClientRect())
        if (a.right > b.left) clipped.push('taps touch')
        for (const gate of document.querySelectorAll('.parts-drop [data-part]')) for (const tap of [a, b]) {
          const box = gate.getBoundingClientRect()
          if (tap.bottom > box.top + 1 && tap.top < box.bottom - 1) clipped.push('a tap covers '+gate.textContent)
        }
      }
      return { places:[...places], clipped:[...new Set(clipped)], over:document.documentElement.scrollWidth - innerWidth }
    })
    expect(seen.clipped, code+' at '+width).toEqual([])
    expect(seen.over, code+' at '+width).toBeLessThanOrEqual(0)
    for (const place of seen.places) places.add(place)
    // The first screen of a phone holds all three parts and the word that FinanceFlow has them.
    if (width === 390) expect(await page.locator('.parts-sum').evaluate(e => e.getBoundingClientRect().bottom + scrollY)).toBeLessThan(844)
  }
  expect([...places], 'at '+width).toHaveLength(1)
})
