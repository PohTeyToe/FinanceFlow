import { test, expect } from '@playwright/test'
import { readFile, access } from 'node:fs/promises'

// Where a part of the machine is on screen, from its place on the bench and the camera in model.js.
const KEY = [1.18,.84], PLUG = [-4.56,-1.15], BELT = [2.2,-.9]
async function spot(page, [x, y]) {
  const box = await page.locator('#model').boundingBox()
  const unit = Math.max(11.5,6.18*box.width/box.height)/box.width
  return { x:box.x+box.width/2+x/unit, y:box.y+box.height/2-y/unit, unit }
}
async function ready(page) {
  await expect.poll(() => page.locator('#model').evaluate(el => el.width > 300 && !el.hidden)).toBeTruthy()
  await page.locator('#model').scrollIntoViewIfNeeded()
}
async function drag(page, from, dx, dy) {
  const { x, y, unit } = await spot(page, from)
  await page.mouse.move(x,y)
  await page.mouse.down()
  await page.mouse.move(x+dx/unit,y-dy/unit,{ steps:12 })
  await page.mouse.up()
}

test('pull the key out of the machine, watch the pile grow and put it back', async ({page}) => {
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto('/')
  await ready(page)
  await expect(page.locator('#hint')).toHaveText('Pull out the retry key.')
  // Half a pull lets go again, and the key goes back by itself.
  await drag(page,KEY,.5,0)
  await expect(page.getByRole('switch')).toHaveAttribute('aria-checked','true')
  await drag(page,KEY,2.6,0)
  await expect(page.getByRole('switch')).toHaveAttribute('aria-checked','false')
  await expect(page.locator('#headline')).toHaveText('6 tries. 6 payments.')
  await expect(page.locator('#said')).toHaveText('6 tries. 6 payments. $360 paid, $140 left.')
  await expect(page.locator('#total')).toHaveText('$360',{ timeout:20000 })
  // One run, then it rests.
  await expect(page.locator('#play')).toHaveAccessibleName('Play',{ timeout:20000 })
  await expect(page.locator('#now')).toHaveText('6 · Paid')
  // The switch on the slip moves the same key.
  await page.getByRole('switch').click()
  await expect(page.locator('#total')).toHaveText('$60',{ timeout:20000 })
  await expect(page.locator('#play')).toHaveAccessibleName('Play',{ timeout:20000 })
  // Dragging the belt runs the payments backwards.
  await drag(page,BELT,-4,0)
  await expect(page.locator('#now')).not.toHaveText('6 · Copy')
  expect(errors).toEqual([])
})

test('pulling the plug stops the press and opens the power cut for the same payment', async ({page}) => {
  await page.goto('/')
  await ready(page)
  await page.locator('#amount').fill('42')
  await drag(page,PLUG,.2,1.6)
  await expect(page).toHaveURL(/#power\/tA4200,5$/)
  await expect(page.locator('#power-title')).toHaveText('Not paid. No answer.')
  // The thing from the shelf stands by its experiment and leads back.
  await page.getByRole('link',{ name:'Power. Back to the machine' }).click()
  await expect(page.locator('#amount')).toHaveValue('42')
  await expect(page.locator('#shelf')).toBeVisible()
  await expect(page.locator('#thing')).toBeHidden()
})

test('a finger on the key pulls it without scrolling the page', async ({page,isMobile}) => {
  test.skip(!isMobile,'touch only')
  await page.goto('/')
  await ready(page)
  const before = await page.evaluate(() => scrollY), { x, y, unit } = await spot(page,KEY)
  const client = await page.context().newCDPSession(page)
  const touch = (type, points) => client.send('Input.dispatchTouchEvent',{ type, touchPoints:points })
  await touch('touchStart',[{ x, y }])
  for (let i=1;i<=10;i++) await touch('touchMove',[{ x:x+i*.26/unit, y:y+i*.2/unit }])
  await touch('touchEnd',[])
  await expect(page.getByRole('switch')).toHaveAttribute('aria-checked','false')
  expect(await page.evaluate(() => scrollY)).toBe(before)
})

test('every thing on the shelf opens its experiment, with a keyboard and calm motion', async ({page}) => {
  test.setTimeout(90000)
  await page.emulateMedia({ reducedMotion:'reduce' })
  await page.goto('/')
  const links = page.locator('#shelf a')
  await expect(links).toHaveCount(10)
  for (let i=0;i<10;i++) {
    const view = await links.nth(i).getAttribute('data-view')
    await links.nth(i).focus()
    await page.keyboard.press('Enter')
    await expect(page.locator('#'+view+'-stage h1')).toBeFocused()
    await expect(page.locator('#thing img')).toHaveJSProperty('complete',true)
    expect(await page.locator('#thing img').evaluate(img => img.naturalWidth)).toBe(320)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await page.locator('#thing').press('Enter')
    await expect(links.nth(i)).toBeFocused()
  }
})

test('the first screen stays short and the link preview is there', async ({page}) => {
  await page.emulateMedia({ reducedMotion:'reduce' })
  await page.goto('/')
  await expect(page.locator('#total')).toHaveText('$60')
  // Everything readable on the page: names, buttons, the slip and the shelf. Amounts and counts are data.
  const words = await page.evaluate(() => {
    const walk = document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT), words = []
    while (walk.nextNode()) {
      const at = walk.currentNode.parentElement
      if (at.closest('script,noscript,.sr,#now') || !at.getClientRects().length) continue
      words.push(...walk.currentNode.data.split(/\s+/).filter(word => /[a-z]/i.test(word)))
    }
    return words
  })
  expect(words.length,words.join(' ')).toBeLessThanOrEqual(40)
  for (const name of ['og:title','og:description','og:url']) await expect(page.locator(`meta[property="${name}"]`)).toHaveAttribute('content',/./)
  await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute('content','summary_large_image')
  const image = await page.locator('meta[property="og:image"]').getAttribute('content')
  expect(image).toMatch(/^https:\/\/pohteytoe\.github\.io\/FinanceFlow\/[a-z]+\.png$/)
  const file = 'public/'+image.split('/').pop()
  await access(file)
  const png = await readFile(file)
  expect([png.readUInt32BE(16),png.readUInt32BE(20)]).toEqual([1200,630])
})
