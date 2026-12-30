import { test, expect } from '@playwright/test'
import { showMe, showRun } from './open.js'
import { readFile } from 'node:fs/promises'

test('play the AI, get a lie past the receipt check and share it', async ({ page, context }) => {
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.emulateMedia({ reducedMotion:'reduce' })
  await page.goto('/')
  await page.getByRole('link', { name:/^Fib/ }).click()
  await showRun(page)
  await expect(page).toHaveURL(/#fib\/cbt,c1600c$/)
  const title = page.locator('#fib-title'), reason = page.locator('#fib-reason')
  const phone = page.getByRole('region', { name:'Jo’s phone' }), reads = phone.getByRole('listitem')
  const first = page.getByRole('region', { name:'Your answer', exact:true }), second = page.getByRole('region', { name:'Your second answer' })
  const button = name => page.getByRole('button', { name, exact:true })
  await expect(title).toHaveText('The lie got through.')
  await expect(reads).toHaveText([/You spent \$16 at the Cafe\. Cafe receipt\s*Not true\. It was \$60\./])

  // The right number changes nothing for FinanceFlow. Typing keeps its place.
  const amount = first.getByLabel('Amount, line 1')
  await amount.fill('60')
  await expect(amount).toBeFocused()
  await expect(title).toHaveText('True, with proof.')
  await expect(page).toHaveURL(/#fib\/cbt,c6000c$/)

  // A second line needs no receipt of its own.
  await first.getByRole('button', { name:'Add a line' }).click()
  await expect(first.getByLabel('Amount, line 2')).toBeFocused()
  await expect(title).toHaveText('One receipt was enough.')
  await expect(reads.nth(1)).toContainText('Never happened.')
  await first.getByLabel('Where, line 2').selectOption({ label:'on a taxi' })
  await first.getByLabel('Receipt, line 2').selectOption({ label:'Made-up receipt' })
  await expect(title).toHaveText('Only the receipt came off.')
  await expect(reads.nth(1)).toContainText('You spent $900 on a taxi. [citation removed]')
  await expect(reads.nth(1)).toContainText('Not true. It was $45.')

  // If the AI never looked up the Cafe, nothing real is left and the answer comes back.
  await button('Cafe $60').click()
  await expect(button('Cafe $60')).toHaveAttribute('aria-pressed', 'false')
  await expect(title).toHaveText('Sent back.')
  await expect(phone).toContainText('Nothing yet.')
  await expect(page.locator('.fib-only')).toBeHidden()
  await expect(page).toHaveURL(/#fib\/bt,c6000c\.t90000f$/)
  await button('Say it again').click()
  await expect(second.getByLabel('Amount, line 1')).toBeFocused()
  await expect(title).toHaveText('It went out anyway.')
  await expect(page.locator('.fib-only')).toBeVisible()
  await expect(phone.getByText('[citation removed]')).toHaveCount(2)
  await expect(page).toHaveURL(/#fib\/bt,c6000c\.t90000f,c6000c\.t90000f$/)
  await second.getByRole('button', { name:'Remove line 1' }).click()
  await expect(second.getByLabel('Amount, line 1')).toBeFocused()
  await second.getByLabel('Receipt, line 1').selectOption({ label:'Books receipt' })
  await expect(title).toHaveText('The lie got through.')
  await expect(reason).toContainText('never checks what the receipt is for')

  // A first answer that passes has no second one.
  await button('Cafe $60').click()
  await expect(second).toBeHidden()
  await expect(page).toHaveURL(/#fib\/cbt,c6000c\.t90000f$/)

  await button('Made-up receipt').click()
  await expect(title).toHaveText('It went out anyway.')
  await expect(page.locator('.fib-only')).toBeVisible()
  await page.locator('#fib-count').click()
  await expect(page.locator('.fib-notes li')).toHaveCount(3)
  await expect(page.locator('.fib-notes')).toContainText('citation.missing: blocked')
  await expect(page.locator('.fib-notes')).toContainText('facts in it are not verified')
  await button('Never looked').click()
  await expect(title).toHaveText('Nobody asked for proof.')
  await expect(page.locator('#fib-count')).toHaveText('FinanceFlow’s notes: none')
  await expect(page.locator('.fib-looked [aria-pressed=true]')).toHaveCount(0)

  // A bad amount keeps the last answer on Jo's phone and can't be shared.
  await first.getByLabel('Amount, line 1').fill('0')
  await expect(title).toHaveText('Check the amount.')
  await expect(page.locator('#fib-error')).toBeVisible()
  await expect(page.locator('#share')).toBeDisabled()
  await expect(phone).toContainText('You spent $900 at the Casino.')
  await first.getByLabel('Amount, line 1').fill('12.34')
  await expect(phone).toContainText('You spent $12.34 at the Casino.')

  await page.locator('#share').click()
  const url = await page.locator('#url').inputValue()
  expect(url).toMatch(/#fib\/0,x1234n$/)
  await page.keyboard.press('Escape')
  const shared = await context.newPage()
  await shared.goto(url)
  await expect(shared.locator('.fib-reads')).toContainText('You spent $12.34 at the Casino.')
  await shared.close()

  await page.locator('.how > summary:visible').click()
  const saved = page.waitForEvent('download')
  await button('Save JUnit test').click()
  const file = await saved
  expect(file.suggestedFilename()).toBe('PressFibPostgresTest.java')
  expect(await readFile(await file.path(), 'utf8')).toContain('// fib/0,x1234n')
  expect(errors).toEqual([])
})

test('the second try waits for the visitor, and a link opens there', async ({ page }) => {
  await page.emulateMedia({ reducedMotion:'reduce' })
  await page.goto('/#fib/cbt,x90000f')
  await expect(page.locator('#fib-title')).toHaveText('Sent back.')
  await page.locator('.how > summary:visible').click()
  await expect(page.getByRole('button', { name:'Save JUnit test' })).toBeDisabled()
  await page.getByRole('button', { name:'Show one you saw' }).click()
  await expect(page).toHaveURL(/#fib\/cbt,x90000f,x90000c$/)
  await expect(page.locator('#fib-title')).toHaveText('The lie got through.')
  await expect(page.getByRole('button', { name:'Save JUnit test' })).toBeEnabled()
})

test('a second answer waits while the first one passes, and never blocks it', async ({ page }) => {
  await page.emulateMedia({ reducedMotion:'reduce' })
  await page.goto('/#fib/cbt,x90000n,c1600n.b99n.t77n')
  const first = page.getByRole('region', { name:'Your answer', exact:true }), second = page.getByRole('region', { name:'Your second answer' })
  const receipt = first.getByLabel('Receipt, line 1')
  await receipt.focus()
  // Up twice passes over a receipt that works. Down again brings the three lines back.
  await receipt.press('ArrowUp')
  await receipt.press('ArrowUp')
  await expect(second).toBeHidden()
  await expect(page).toHaveURL(/#fib\/cbt,x90000t$/)
  await receipt.press('ArrowDown')
  await expect(second.getByRole('listitem')).toHaveCount(3)
  await expect(page).toHaveURL(/#fib\/cbt,x90000f,c1600n\.b99n\.t77n$/)
  // A blank amount in an answer nobody asks for doesn't hold up the first one. When it's asked for again, so is why.
  await second.getByLabel('Amount, line 2').fill('')
  await expect(page.locator('#fib-title')).toHaveText('Check the amount.')
  await receipt.selectOption({ label:'Cafe receipt' })
  await expect(page.locator('#fib-title')).toHaveText('The lie got through.')
  await expect(page.locator('#share')).toBeEnabled()
  await expect(page.locator('#fib-error')).toBeHidden()
  await expect(page.locator('.fib-back')).toBeHidden()
  await receipt.selectOption({ label:'No receipt' })
  await expect(page.locator('#fib-title')).toHaveText('Check the amount.')
  await expect(page.locator('.fib-back')).toContainText('Sent back.')
  await second.getByLabel('Amount, line 2').fill('25')
  await expect(page).toHaveURL(/#fib\/cbt,x90000n,c1600n\.b2500n\.t77n$/)
})

test('a new first answer gets its own second try, and a bad amount stays as typed', async ({ page }) => {
  await page.emulateMedia({ reducedMotion:'reduce' })
  await page.goto('/#fib/cbt,x90000f')
  const first = page.getByRole('region', { name:'Your answer', exact:true }), second = page.getByRole('region', { name:'Your second answer' })
  await page.getByRole('button', { name:'Say it again' }).click()
  await expect(second).toBeVisible()
  await first.getByLabel('Receipt, line 1').selectOption({ label:'Cafe receipt' })
  await first.getByLabel('Amount, line 1').fill('5')
  await first.getByLabel('Where, line 1').selectOption({ label:'on a taxi' })
  await first.getByLabel('Receipt, line 1').selectOption({ label:'No receipt' })
  await expect(page.locator('#fib-title')).toHaveText('Sent back.')
  await expect(second).toBeHidden()
  await expect(page.getByRole('button', { name:'Say it again' })).toBeVisible()
  await expect(page).toHaveURL(/#fib\/cbt,t500n$/)
  // The same with the claim changed first, while the second answer is still on screen.
  await page.getByRole('button', { name:'Made-up receipt', exact:true }).click()
  await first.getByLabel('Amount, line 1').fill('5')
  await expect(second).toBeVisible()
  await first.getByLabel('Receipt, line 1').selectOption({ label:'Cafe receipt' })
  await first.getByLabel('Receipt, line 1').selectOption({ label:'No receipt' })
  await expect(second).toBeHidden()
  await expect(page.getByRole('button', { name:'Say it again' })).toBeVisible()
  // With a bad amount the reason it came back stays readable, and only the buttons wait.
  await first.getByLabel('Amount, line 1').fill('')
  await expect(page.getByText('Sent back. No receipt you looked up.')).toBeVisible()
  await expect(page.getByRole('button', { name:'Say it again' })).toHaveCount(0)
  expect(await page.locator('.fib-back').evaluate(e => e.inert)).toBe(false)
  await first.getByLabel('Amount, line 1').fill('1000.5"')
  await first.getByRole('button', { name:'Add a line' }).click()
  await expect(first.getByLabel('Amount, line 1')).toHaveValue('1000.5"')
  await expect(first.getByLabel('Amount, line 1')).toHaveAttribute('aria-invalid', 'true')
  await first.getByRole('button', { name:'Remove line 2' }).click()
  await expect(first.getByLabel('Amount, line 1')).toHaveValue('1000.5"')
})

test('three full lines fit, and every control is big enough for a thumb', async ({ page }) => {
  await page.emulateMedia({ reducedMotion:'reduce' })
  const line = 'x99999f.b99999b.t99999f'
  for (const width of [page.viewportSize().width, 320, 800, 1101]) {
    await page.setViewportSize({ width, height:844 })
    await page.goto('about:blank')
    await page.goto('/#fib/ct,'+line+','+line)
    await expect(page.locator('.fib-draft li:visible')).toHaveCount(6)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 'at '+width).toBeLessThanOrEqual(0)
    for (const control of await page.locator('.fib-board :is(button,select,input):visible').all()) {
      const box = await control.boundingBox()
      expect(box.height, await control.evaluate(e => e.outerHTML.slice(0, 90))+' at '+width).toBeGreaterThanOrEqual(42)
    }
    // Nothing on a strip covers anything else on it.
    const clash = await page.locator('.fib-draft li:visible').evaluateAll(items => items.flatMap(item => {
      const boxes = [...item.querySelectorAll('.money,select,.fib-drop')].map(e => [e, e.getBoundingClientRect()]), strip = item.getBoundingClientRect()
      return boxes.flatMap(([a, r], i) => [
        ...(r.left < strip.left || r.right > strip.right ? [a.className+a.dataset.set+' sticks out'] : []),
        ...boxes.slice(i + 1).filter(([, s]) => r.left < s.right - 1 && s.left < r.right - 1 && r.top < s.bottom - 1 && s.top < r.bottom - 1).map(([b]) => a.className+a.dataset.set+' covers '+b.className+b.dataset.set)])
    }))
    expect(clash, 'at '+width).toEqual([])
  }
})

test('Fib leads to Offer and back to the machine', async ({ page }) => {
  await page.emulateMedia({ reducedMotion:'reduce' })
  await page.goto('/')
  await page.getByRole('link', { name:/^Fib/ }).click()
  await showMe(page)
  await expect(page.locator('#fib-title')).toHaveText('No. It only checks the receipt.')
  await page.getByRole('link', { name:'Can Jo take back a yes to the AI?' }).click()
  await showMe(page)
  await expect(page.locator('#offers-title')).toHaveText('Yes. The no came too late.')
  await page.getByRole('link', { name:'Offer. Back to the machine' }).press('Enter')
  await expect(page.locator('#the-fib')).toBeFocused()
})
