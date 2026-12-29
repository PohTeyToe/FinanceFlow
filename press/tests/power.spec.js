import { test, expect } from '@playwright/test'
import { showMe, showRun, unfold } from './open.js'
import { readFile } from 'node:fs/promises'

const parts = page => ({
  title:page.locator('#power-title'), reason:page.locator('#power-reason'), said:page.locator('.power-say'),
  totals:page.locator('.power-totals b'), tries:page.locator('.power-tries button'), lines:page.locator('.power-page li'),
  line:name => page.locator('.power-page li').getByRole('button', { name }),
  button:name => page.getByRole('button', { name, exact:true })
})

test('cut the power on any line, try again and replay a shared run', async ({ page, context }) => {
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.emulateMedia({ reducedMotion:'reduce' })
  await page.goto('/')
  await page.getByRole('link', { name:/^Power/ }).click()
  await showRun(page)
  await expect(page).toHaveURL(/#power\/tA6000,5$/)
  const { title, reason, said, totals, tries, lines, line, button } = parts(page)
  const states = () => lines.evaluateAll(all => all.map(li => li.dataset.state).join(' '))
  await expect(title).toHaveText('Not paid. No answer.')
  await expect(said).toHaveText('Not paid. No answer. All four lines are gone. They were never saved. Should Jo try again? Jo has $500, the Cafe has $0.')
  expect(await states()).toBe('done done lost lost lost lost never never')
  await expect(totals).toHaveText(['$500','$0','$500'])
  await button('Jo tries again').click()
  await expect(tries.nth(1)).toBeFocused()
  await expect(title).toHaveText('Jo paid once.')
  await expect(totals).toHaveText(['$440','$60','$500'])

  // One line later the payment is saved. The key keeps the next try from paying again.
  await tries.first().click()
  await line(/^Cut the power after: Save all four lines/).click()
  await expect(page).toHaveURL(/#power\/tA6000,6$/)
  await expect(line(/Save all four lines/)).toBeFocused()
  await expect(title).toHaveText('Paid. No answer.')
  await expect(reason).toContainText('The whole payment is saved, but Jo doesn’t know.')
  await expect(totals).toHaveText(['$440','$60','$500'])
  // The retry has fewer lines, and nothing below them moves.
  const place = await button('Run it live').boundingBox()
  await tries.nth(1).click()
  await expect(lines).toHaveCount(3)
  expect((await button('Run it live').boundingBox()).y).toBeCloseTo(place.y, 0)
  await expect(title).toHaveText('Jo paid once.')
  await expect(reason).toContainText('Trying again with key A finds receipt #1')
  await unfold(page)
  await button('No key').press('Enter')
  await expect(title).toHaveText('Jo paid twice.')
  await expect(totals).toHaveText(['$380','$120','$500'])

  // Cut the second try too, then put its power back.
  await line(/^Cut the power after: Jo’s balance/).press('Enter')
  await expect(page).toHaveURL(/#power\/t_6000,64$/)
  await expect(tries).toHaveCount(3)
  await line(/^Keep the power on\./).click()
  await expect(page).toHaveURL(/#power\/t_6000,6$/)

  // Without one save for everything, money can go missing for good.
  await button('Line by line').first().click()
  await expect(title).toHaveText('$60 is missing.')
  await tries.nth(1).click()
  await expect(reason).toContainText('the bank never finishes the payment')
  await expect(page.locator('#power-stage .not-today')).toContainText('FinanceFlow never does this')
  await expect(totals).toHaveText(['$440','$0','$440'])
  await expect(page.locator('.power-totals')).toHaveClass(/is-short/)
  await page.locator('#power-save').getByRole('button', { name:'All together' }).click()
  await expect(title).toHaveText('Jo paid once.')
  await tries.first().click()
  await expect(totals).toHaveText(['$500','$0','$500'])
  await line(/^Cut the power after: Cafe’s statement/).click()

  const amount = page.getByLabel('Jo pays the Cafe')
  await amount.fill('500.01')
  await expect(amount).toHaveAttribute('aria-invalid', 'true')
  for (const id of ['share','power-test']) await expect(page.locator('#'+id)).toBeDisabled()
  await expect(title).toHaveText('Check the amount.')
  await expect(page.locator('.power-board')).toHaveJSProperty('inert', true)
  await page.locator('#power-key').getByRole('button', { name:'No key' }).click()
  await page.locator('#power-key').getByRole('button', { name:'Same key' }).click()
  await expect(lines.first()).toContainText('$60')
  await amount.fill('12.34')
  await expect(page).toHaveURL(/#power\/tA1234,3$/)

  const saved = page.waitForEvent('download')
  await page.locator('.how > summary:visible').click()
  await button('Save JUnit test').click()
  const file = await saved
  expect(file.suggestedFilename()).toBe('PressPowerPostgresTest.java')
  const java = await readFile(await file.path(), 'utf8')
  expect(java).toContain('// power/tA1234,3')
  expect(java).toContain('cut("paid", 3, 2, false, has(50000, 0, 1, 1), has(50000, 0, 0, 0));')
  await page.locator('#share').click()
  const url = await page.locator('#url').inputValue()
  expect(url).toMatch(/#power\/tA1234,3$/)
  await expect(page.locator('#embed')).toHaveValue(new RegExp(url))
  await page.keyboard.press('Escape')
  const other = await context.newPage()
  await other.goto(url)
  await expect(other.locator('.power-totals b')).toHaveText(['$500','$0','$500'])
  await other.close()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  expect(errors).toEqual([])
})

test('pull the plug while the bank writes', async ({ page }) => {
  await page.clock.install()
  await page.goto('/#power/tA6000')
  const { title, reason, said, totals, tries, lines, line, button } = parts(page)
  await expect(tries).toHaveText([/Try 1\s+Answered/])
  const before = await button('Run it live').boundingBox()
  await button('Run it live').click()
  // The button stays under the thumb.
  const pull = await button('Pull the plug!').boundingBox()
  expect(Math.abs(pull.height - before.height)).toBeLessThan(1)
  await expect(lines.nth(1)).toHaveAttribute('data-state', 'waiting')
  await expect(said).toHaveText('Pull the plug whenever you like. Jo pays, $60')
  // The second half of a double click doesn't pull the plug.
  await button('Pull the plug!').click()
  await expect(title).toHaveText('Power’s on.')
  await expect(line(/Jo pays/)).toBeDisabled()
  await expect(title).toHaveText('Power’s on.')
  for (let i = 0; i < 4; i++) await page.clock.runFor(850)
  await expect(lines.nth(4)).toHaveAttribute('data-state', 'pencil')
  await expect(lines.nth(4)).toContainText('Not saved yet')
  await expect(lines.nth(5)).toHaveAttribute('data-state', 'waiting')
  await expect(said).toHaveText('Jo’s balance, $500 → $440. Not saved yet')
  await expect(totals).toHaveText(['$500','$0','$500'])
  await button('Pull the plug!').click()
  await expect(page).toHaveURL(/#power\/tA6000,4$/)
  await expect(reason).toContainText('All three lines are gone.')
  await expect(totals).toHaveText(['$500','$0','$500'])

  // Left alone, the bank answers.
  await button('Run it live').click()
  for (let i = 0; i < 9; i++) await page.clock.runFor(850)
  await expect(page).toHaveURL(/#power\/tA6000$/)
  await expect(title).toHaveText('Jo paid once.')
  await expect(reason).toHaveText('The power stayed on, so the bank saved the payment and answered.')

  // Money lost line by line is news only once the run is over, and a bad amount ends a live run.
  await button('Line by line').first().click()
  await button('Run it live').click()
  await expect(title).toHaveText('Power’s on.')
  await expect(lines.nth(2).getByRole('button')).toHaveAccessibleName('Line 3, not written yet')
  await page.getByLabel('Jo pays the Cafe').fill('501')
  await expect(title).toHaveText('Check the amount.')
  await page.getByLabel('Jo pays the Cafe').fill('60')
  await expect(button('Run it live')).toBeEnabled()
  await expect(title).toHaveText('$60 is missing.')

  // A long headline gives way to a short one, and the button stays under the thumb.
  for (const hash of ['t_6000,66', 'eA6000,3', 'tA6000,6']) {
    await page.goto('/#power/'+hash)
    await expect(page).toHaveURL(new RegExp(hash+'$'))
    await button('Run it live').scrollIntoViewIfNeeded()
    const { y } = await button('Run it live').boundingBox()
    await button('Run it live').click()
    for (let i = 0; i < 3; i++) {
      expect(Math.abs((await button('Pull the plug!').boundingBox()).y - y), hash).toBeLessThan(1)
      await page.clock.runFor(850)
    }
    await button('Pull the plug!').click()
  }

  // Three cuts is the most, and leaving stops a live run.
  await page.goto('/#power/t_6000,666')
  await expect(title).toHaveText('Paid. No answer.')
  await tries.nth(3).click()
  await expect(title).toHaveText('Jo paid four times.')
  await expect(button('Run it live')).toBeDisabled()
  await expect(page.locator('.power-how')).toHaveText(/^Three power cuts is the most\./)
  await tries.nth(2).click()
  await button('Run it live').click()
  await page.evaluate(() => { location.hash = 'receipts' })
  await expect(page.locator('#receipts-stage')).toBeVisible()
  const url = page.url()
  for (let i = 0; i < 9; i++) await page.clock.runFor(850)
  expect(page.url()).toBe(url)
})

test('a slow double click starts a live run without cutting it', async ({ page }) => {
  await page.clock.install()
  await page.goto('/#power/tA6000')
  await page.getByRole('button', { name:'Run it live' }).click()
  await page.clock.runFor(450)
  const pull = page.getByRole('button', { name:'Pull the plug!' })
  await pull.dispatchEvent('click', { detail:2 })
  await expect(pull).toBeVisible()
  await pull.click()
  await expect(page).toHaveURL(/#power\/tA6000,\d$/)
})

test('drag the plug to another line', async ({ page }) => {
  await page.emulateMedia({ reducedMotion:'reduce' })
  await page.goto('/#power/eA6000,4')
  const { title, lines } = parts(page)
  await page.locator('.plug').scrollIntoViewIfNeeded()
  const from = await page.locator('.plug').boundingBox(), to = await lines.nth(5).boundingBox()
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(from.x + 20, to.y + to.height / 2, { steps:5 })
  await page.mouse.move(from.x + 20, to.y + to.height + 4, { steps:3 })
  await page.mouse.up()
  await expect(page).toHaveURL(/#power\/eA6000,5$/)
  await expect(title).toHaveText('Paid. No answer.')
})

test('nudging a connected plug changes nothing', async ({ page }) => {
  await page.goto('/#power/tA6000')
  await page.locator('.plug').scrollIntoViewIfNeeded()
  const box = await page.locator('.plug').boundingBox()
  await page.mouse.move(box.x + 20, box.y + 20)
  await page.mouse.down()
  await page.mouse.move(box.x + 21, box.y + 20)
  await page.mouse.up()
  await expect(page).toHaveURL(/#power\/tA6000$/)
})

for (const [name, code] of [['four tries fit', 't_6000,666'], ['cents fit', 'e_10002,4']]) test(name+' at every width', async ({ page }) => {
  await page.goto('/#power/'+code)
  for (const width of [320, 360, 390, 768, 781, 850, 900, 1001, 1181, 1440]) {
    await page.setViewportSize({ width, height:844 })
    const clipped = await page.locator('.power-tries button, .power-page .what, .power-page .value, .power-actions button, .power-totals p').evaluateAll(all =>
      all.filter(e => {
        const box = e.getBoundingClientRect()
        return box.width && [...e.children].concat(e).some(part => part.getBoundingClientRect().right > box.right + 1 || part.scrollWidth > part.clientWidth + 1 && part.clientWidth)
      }).map(e => e.textContent.trim()))
    expect(clipped, 'at '+width).toEqual([])
    const board = await page.locator('.power-board').boundingBox(), sum = await page.locator('.power-totals .sum').boundingBox()
    expect(sum.x + sum.width, 'at '+width).toBeLessThan(board.x + board.width)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 'at '+width).toBeLessThanOrEqual(0)
  }
})

// Whatever the settings, moving between tries keeps the buttons in place.
test('nothing below the headline moves between tries', async ({ page }) => {
  await page.emulateMedia({ reducedMotion:'reduce' })
  await page.goto('/#power')
  for (const code of ['tA6000,5', 'tA6000,6', 't_20000,66', 't_6000,666', 'eA6000,2', 'eA6000,3', 'eA6000,4', 'e_6000,4', 'e_6000,24', 'e_20000,55']) {
    await page.evaluate(hash => { location.hash = hash }, 'power/'+code)
    await expect(page).toHaveURL(new RegExp(code+'$'))
    const tries = page.locator('.power-tries button'), places = new Set()
    for (let i = 0; i < await tries.count(); i++) {
      await tries.nth(i).click()
      places.add(Math.round((await page.locator('#power-live').boundingBox()).y + await page.evaluate(() => scrollY)))
    }
    expect([...places], code).toHaveLength(1)
  }
})

// Every screen stays in the page after you leave it, so its buttons mustn't find another screen's.
test('examples work after visiting every other experiment', async ({ page }) => {
  await page.emulateMedia({ reducedMotion:'reduce' })
  await page.goto('/#receipts')
  const examples = { session:'Lost phone', gateway:'Paid twice', confirm:'Money later', month:'Empty month', power:'After the save', locks:'Stuck' }
  for (const round of [1, 2]) for (const [view, name] of Object.entries(examples)) {
    await page.evaluate(hash => { location.hash = hash }, view)
    // Asked once. The second visit goes straight to the run.
    if (round === 1) await showMe(page)
    const example = page.locator('#'+view+'-stage .examples').getByRole('button', { name, exact:true })
    await example.click()
    await expect(example, view+' round '+round).toHaveAttribute('aria-pressed', 'true')
  }
})
