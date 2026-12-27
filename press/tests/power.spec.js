import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'

const parts = page => ({
  title:page.locator('#power-title'), reason:page.locator('#power-reason'), after:page.locator('#power-after'),
  totals:page.locator('.power-totals b'), tries:page.locator('.power-tries button'), lines:page.locator('.power-page li'),
  line:name => page.locator('.power-page li').getByRole('button', { name }),
  button:name => page.getByRole('button', { name, exact:true })
})

test('cut the power on any line, try again and replay a shared run', async ({ page, context }) => {
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.emulateMedia({ reducedMotion:'reduce' })
  await page.goto('/')
  await page.getByRole('link', { name:'What if the power goes out halfway?' }).click()
  await expect(page).toHaveURL(/#power\/tA6000,5$/)
  const { title, reason, after, totals, tries, lines, line, button } = parts(page)
  const states = () => lines.evaluateAll(all => all.map(li => li.dataset.state).join(' '))
  await expect(title).toHaveText('Jo paid once.')
  expect(await states()).toBe('done done lost lost lost lost never never')
  await expect(after).toHaveText('All four lines are gone. They were never saved. Jo gets no answer.')
  await expect(totals).toHaveText(['$500','$0','$500'])
  await button('Jo tries again →').click()
  await expect(tries.nth(1)).toBeFocused()
  await expect(totals).toHaveText(['$440','$60','$500'])

  // One line later the payment is saved. The key keeps the next try from paying again.
  await tries.first().click()
  await line(/^Cut the power after: Save all four lines/).click()
  await expect(page).toHaveURL(/#power\/tA6000,6$/)
  await expect(line(/Save all four lines/)).toBeFocused()
  await expect(after).toContainText('The whole payment is saved.')
  await expect(totals).toHaveText(['$440','$60','$500'])
  await tries.nth(1).click()
  await expect(lines).toHaveCount(3)
  await expect(after).toContainText('sent receipt #1. It wrote nothing new.')
  await button('No key').press('Enter')
  await expect(title).toHaveText('Jo paid twice.')
  await expect(totals).toHaveText(['$380','$120','$500'])

  // Cut the second try too, then put its power back.
  await line(/^Cut the power after: Jo’s balance/).press('Enter')
  await expect(page).toHaveURL(/#power\/t_6000,63$/)
  await expect(tries).toHaveCount(3)
  await line(/^Keep the power on\./).click()
  await expect(page).toHaveURL(/#power\/t_6000,6$/)

  // Without one save for everything, money can go missing for good.
  await button('Line by line').first().click()
  await expect(title).toHaveText('$60 is missing.')
  await expect(reason).toContainText('trying again never fixes it')
  await expect(page.locator('.power-rule')).toContainText('FinanceFlow never does this')
  await expect(totals).toHaveText(['$440','$0','$440'])
  await expect(page.locator('.power-totals')).toHaveClass(/is-short/)
  await page.locator('#power-save').getByRole('button', { name:'All together' }).click()
  await expect(title).toHaveText('Jo paid once.')
  await expect(totals).toHaveText(['$500','$0','$500'])

  const amount = page.getByLabel('Jo pays the Cafe')
  await amount.fill('500.01')
  await expect(amount).toHaveAttribute('aria-invalid', 'true')
  for (const id of ['share','share-power','power-test']) await expect(page.locator('#'+id)).toBeDisabled()
  await expect(title).toHaveText('Check the amount.')
  await expect(page.locator('.power-board')).toHaveJSProperty('inert', true)
  await page.locator('#power-key').getByRole('button', { name:'No key' }).click()
  await page.locator('#power-key').getByRole('button', { name:'Same key' }).click()
  await expect(lines.first()).toContainText('$60')
  await amount.fill('12.34')
  await expect(page).toHaveURL(/#power\/tA1234,3$/)

  const saved = page.waitForEvent('download')
  await button('Save JUnit test ↓').click()
  const file = await saved
  expect(file.suggestedFilename()).toBe('PressPowerPostgresTest.java')
  const java = await readFile(await file.path(), 'utf8')
  expect(java).toContain('// power/tA1234,3')
  expect(java).toContain('cut(3, 2, false, has(48766, 0, 1, 0), has(50000, 0, 0, 0));')
  await page.getByRole('button', { name:'Share this run' }).click()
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
  const { title, after, totals, tries, lines, line, button } = parts(page)
  await expect(tries).toHaveText([/Try 1\s+Answered/])
  const before = await button('Run it live').boundingBox()
  await button('Run it live').click()
  // The button stays under the thumb.
  const pull = await button('Pull the plug!').boundingBox()
  expect(Math.abs(pull.height - before.height)).toBeLessThan(1)
  await expect(lines.nth(1)).toHaveAttribute('data-state', 'waiting')
  await expect(line(/Jo pays/)).toBeDisabled()
  await expect(title).toHaveText('Power’s on.')
  for (let i = 0; i < 4; i++) await page.clock.runFor(850)
  await expect(lines.nth(4)).toHaveAttribute('data-state', 'pencil')
  await expect(lines.nth(4)).toContainText('Not saved yet')
  await expect(lines.nth(5)).toHaveAttribute('data-state', 'waiting')
  await expect(totals).toHaveText(['$500','$0','$500'])
  await button('Pull the plug!').click()
  await expect(page).toHaveURL(/#power\/tA6000,4$/)
  await expect(after).toContainText('All three lines are gone.')
  await expect(totals).toHaveText(['$500','$0','$500'])

  // Left alone, the bank answers.
  await button('Run it live').click()
  for (let i = 0; i < 9; i++) await page.clock.runFor(850)
  await expect(page).toHaveURL(/#power\/tA6000$/)
  await expect(after).toHaveText('The bank answered. Jo has receipt #1.')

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
  for (const hash of ['t_6000,66', 'eA6000,4', 'tA6000,6']) {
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
  await expect(title).toHaveText('Jo paid four times.')
  await tries.nth(3).click()
  await expect(page.getByRole('button', { name:'That’s 3 power cuts, the most' })).toBeDisabled()
  await tries.nth(2).click()
  await button('Run it live').click()
  await page.evaluate(() => { location.hash = 'receipts' })
  await expect(page.locator('#receipts-stage')).toBeVisible()
  const url = page.url()
  for (let i = 0; i < 9; i++) await page.clock.runFor(850)
  expect(page.url()).toBe(url)
})

test('drag the plug to another line', async ({ page }) => {
  await page.emulateMedia({ reducedMotion:'reduce' })
  await page.goto('/#power/eA6000,3')
  const { title, lines } = parts(page)
  await page.locator('.plug').scrollIntoViewIfNeeded()
  const from = await page.locator('.plug').boundingBox(), to = await lines.nth(5).boundingBox()
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(from.x + 20, to.y + to.height / 2, { steps:5 })
  await page.mouse.move(from.x + 20, to.y + to.height + 4, { steps:3 })
  await page.mouse.up()
  await expect(page).toHaveURL(/#power\/eA6000,5$/)
  await expect(title).toHaveText('Jo paid once.')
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

// Every screen stays in the page after you leave it, so its buttons mustn't find another screen's.
test('examples work after visiting every other experiment', async ({ page }) => {
  await page.emulateMedia({ reducedMotion:'reduce' })
  await page.goto('/#receipts')
  const examples = { session:'Lost phone', gateway:'Before Dec 25', confirm:'Money later', month:'Empty month', power:'After the save' }
  for (const round of [1, 2]) for (const [view, name] of Object.entries(examples)) {
    await page.evaluate(hash => { location.hash = hash }, view)
    const example = page.locator('#'+view+'-stage .examples').getByRole('button', { name, exact:true })
    await example.click()
    await expect(example, view+' round '+round).toHaveAttribute('aria-pressed', 'true')
  }
})
