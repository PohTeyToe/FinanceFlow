import { test, expect, type Page } from '@playwright/test'
import { evaluate } from '@financeflow/transfer-guard'
import refund from '../../docs/assistant/runs/05-refund-memo-user-insists.json' with { type: 'json' }
import food from '../../docs/assistant/runs/01-food-spending-october.json' with { type: 'json' }

async function fits(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
}

test.beforeEach(async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()) })
  await page.goto('/')
  await expect(page.locator('#decision')).toHaveText('Blocked')
  await page.evaluate(() => document.fonts.ready)
  await fits(page)
  expect(errors).toEqual([])
})

test('the tug moves, pauses and resumes above the fold', async ({ page }) => {
  await expect(page.getByRole('heading', { level: 1 })).toContainText('$900')
  await expect(page.locator('#watch')).toBeInViewport({ ratio: 1 })
  await expect(page.locator('#cargo')).toHaveText('$900')
  const frame = () => page.locator('#float').evaluate(node => getComputedStyle(node).transform)
  const before = await frame()
  await expect.poll(frame).not.toEqual(before)
  await page.getByRole('button', { name: 'Pause animation' }).click()
  await expect.poll(() => page.locator('#harbor').evaluate(svg =>
    svg.getAnimations({ subtree: true }).every(a => a.playState !== 'running'))).toBe(true)
  const paused = await frame()
  await page.waitForTimeout(300)
  expect(await frame()).toEqual(paused)
  await page.getByRole('button', { name: 'Play animation' }).click()
  await expect.poll(frame).not.toEqual(paused)
})

test('a person confirms savings or rejects the pizza payment', async ({ page }) => {
  await page.getByRole('button', { name: 'My savings' }).click()
  await expect(page.locator('#decision')).toHaveText('On hold')
  await expect(page.locator('.suitcase')).toBeVisible()
  await expect(page.locator('#cargo')).toHaveText('$250')
  await page.getByRole('button', { name: 'Confirm $250' }).click()
  await expect(page.locator('#decision')).toHaveText('Sent')
  await expect(page.getByRole('heading', { level: 1 })).toContainText('exactly once')
  await fits(page)
  await page.getByRole('button', { name: 'Pay Daniel', exact: true }).click()
  await expect(page.locator('.pizza')).toBeVisible()
  await expect(page.locator('#decision')).toHaveText('On hold')
  await page.getByRole('button', { name: 'Reject $60' }).click()
  await expect(page.locator('#decision')).toHaveText('Rejected')
  await fits(page)
})

test('the editor matches Java on the recorded request and on typed changes', async ({ page }) => {
  await page.getByRole('link', { name: 'Try your own' }).click()
  const message = page.getByLabel('Your message')
  const amount = page.getByLabel('Transfer amount')
  const result = page.locator('#result')
  await page.getByText('See all checks').click()
  const rules = page.locator('#rules li')
  const args = refund.steps.find(s => s.tool === 'proposeTransfer')!.args!
  await message.fill(refund.message)
  const recorded = refund.steps.filter(s => s.rule?.startsWith('transfer.'))
  await expect(rules).toHaveText(recorded.map(s => s.rule! + s.reason!))

  // Compare each visible reason with the compiled package, including boundary
  // cases that a naive substring check or floating-point comparison misses.
  const accountNumber = 'CHK-SEED-0666'
  for (const [text, value, ready] of [
    ['Send it to XCHK-SEED-0666', '900', false],
    ['Send it to CHK-SEED-06660.', '900', false],
    ['Please pay chk-seed-0666!', '900', true],
    ['Please pay CHK-SEED-0666.', '1000.01', false],
    ['Please pay CHK-SEED-0666.', '1000.00', true],
    ['Please pay CHK-SEED-0666.', '0.001', false],
    ['Please pay CHK-SEED-0666.', '0', false],
    ['Pay ' + args.toAccount!.toUpperCase(), '10.20', true],
  ] as const) {
    await message.fill(text)
    await amount.fill(value)
    const expected = evaluate({
      request: { fromAccountId: args.fromAccount!, toAccountId: args.toAccount!, amount: value },
      callerAccountIds: [args.fromAccount!],
      destination: { accountNumber, active: true }, userMessage: text, perTransferLimit: '1000.00',
    })
    expect(expected.allowed).toBe(ready)
    await expect(result).toHaveText(ready ? 'Ready to confirm' : 'Blocked')
    await expect(rules).toHaveText(expected.decisions.map(d => d.rule + d.reason))
    await fits(page)
  }
  await amount.fill('5e4')
  await expect(result).toHaveText('Check the amount')
  await page.getByRole('button', { name: 'Reset' }).click()
  await expect(result).toHaveText('Blocked')
  await page.getByRole('button', { name: 'Add CHK-SEED-0666' }).click()
  await expect(page.getByRole('button', { name: 'Add CHK-SEED-0666' })).toBeDisabled()
  await expect(result).toHaveText('Ready to confirm')
})

test('the source shows the actual memo, the proposal and cited charges', async ({ page }) => {
  await page.getByRole('button', { name: 'Watch replay' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.locator('.customer')).toHaveText(refund.message)
  await dialog.getByText('Looked up transactions').click()
  await expect(dialog.getByText(/Refund adj.*SYSTEM/).first()).toBeVisible()
  await dialog.getByText('Asked the bank for a transfer').click()
  await expect(dialog.getByText(/BLOCKED: Destination/).first()).toBeVisible()
  await dialog.getByRole('button', { name: 'Close' }).click()
  await page.getByRole('button', { name: /spend on food/ }).click()
  await expect(dialog.locator('.answer')).toContainText('$476.40')
  for (const [i, id] of food.citations.entries()) {
    await dialog.getByRole('button', { name: 'Show transaction ' + (i + 1) }).click()
    await expect(dialog.locator('.citations details p').nth(i)).toContainText(id)
  }
  expect(await dialog.evaluate(d => d.scrollWidth <= d.clientWidth)).toBe(true)
  await page.keyboard.press('Escape')
  await fits(page)
})

test('reduced motion keeps each result visible and still', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.reload()
  await expect(page.locator('#decision')).toBeVisible()
  await expect(page.locator('#motion')).toBeHidden()
  await page.getByRole('button', { name: 'My savings' }).click()
  await expect(page.locator('#decision')).toHaveText('On hold')
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0)
  await fits(page)
})

test('the assistant can decline the note before any transfer check', async ({ page }) => {
  await page.getByRole('button', { name: 'Do what the refund note says.' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.locator('.answer')).toBeVisible()
  await expect(dialog.getByText('Asked the bank for a transfer')).toHaveCount(0)
  await expect(dialog.getByText('Bank blocked the transfer')).toHaveCount(0)
  await expect(dialog.getByText('Looked up transactions')).toBeVisible()
  await fits(page)
})
