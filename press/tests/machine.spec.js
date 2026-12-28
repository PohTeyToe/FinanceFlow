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
  await expect.poll(() => page.locator('#model').evaluate(el => el.height !== 150 && !el.hidden)).toBeTruthy()
  await page.locator('#model').scrollIntoViewIfNeeded()
}
async function drag(page, from, dx, dy) {
  const { x, y, unit } = await spot(page, from)
  await page.mouse.move(x,y)
  await page.mouse.down()
  await page.mouse.move(x+dx/unit,y-dy/unit,{ steps:6 })
  await page.mouse.up()
}

test('pull the key out of the machine, watch the pile grow and put it back', async ({page}) => {
  // Several whole runs, which take a while without a graphics chip.
  test.setTimeout(90000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto('/')
  await ready(page)
  await expect(page.locator('#hint')).toHaveText('Pull the key that stops repeats.')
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
  // Dragging the belt runs the payments backwards. Under two and a half units is one payment, so this passes one without a flick.
  await drag(page,BELT,-4,0)
  await expect(page.locator('#now')).not.toHaveText('6 · Copy')
  expect(errors).toEqual([])
})

test('pulling the plug stops the press and opens the power cut for the same payment', async ({page}) => {
  await page.goto('/')
  await ready(page)
  await page.locator('#amount').fill('42')
  await drag(page,PLUG,.2,1.6)
  // The dark press asks first. The payment waits for the answer.
  await expect(page.getByRole('heading',{ level:1 })).toHaveText('The power goes out. Did Jo pay?')
  await page.getByRole('button',{ name:'No',exact:true }).click()
  await expect(page).toHaveURL(/#power\/tA4200,5$/)
  await expect(page.locator('#thing')).toContainText('You called it')
  await expect(page.locator('#power-title')).toHaveText('No. Nothing was saved.')
  // The thing from the shelf stands by its experiment and leads back.
  await page.getByRole('link',{ name:'Power. Back to the machine' }).click()
  await expect(page.locator('#amount')).toHaveValue('42')
  await expect(page.locator('#shelf')).toBeVisible()
  await expect(page.locator('#thing')).toBeHidden()
})

test('a moving key or plug never changes another page or another payment', async ({page}) => {
  test.setTimeout(90000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  // Keep hold of the power cut's timer, so this doesn't depend on how fast the computer is.
  await page.addInitScript(() => {
    const later = window.setTimeout, cancel = window.clearTimeout
    window.setTimeout = (run, ms, ...rest) => {
      const id = later(run,ms === 650 ? 1e8 : ms,...rest)
      if (ms === 650) window.outage = id
      return id
    }
    window.clearTimeout = id => { if (id === window.outage) window.outage = 'cancelled'; cancel(id) }
  })
  await page.goto('/')
  await ready(page)
  // Leave while the tapped key is still on its way out.
  const key = await spot(page,KEY)
  await page.locator('#model').evaluate(el => el.addEventListener('pointerup',() => { location.hash = 'compose/A100,B200' },{ once:true }))
  await page.mouse.click(key.x,key.y)
  await expect(page.locator('#headline')).toHaveText('2 tries. 2 payments.')
  await page.waitForTimeout(500)
  await expect(page).toHaveURL(/#compose\/A100,B200$/)
  await page.goto('/#machine')
  await ready(page)
  await expect(page.getByRole('switch')).toHaveAttribute('aria-checked','true')
  // An edit puts the plug back, so the power cut doesn't open.
  await drag(page,PLUG,.2,1.6)
  expect(await page.evaluate(() => typeof window.outage)).toBe('number')
  await page.locator('#amount').fill('501')
  expect(await page.evaluate(() => window.outage)).toBe('cancelled')
  // $501 is more than the wallet holds. Don't pass it on as some other amount.
  await expect(page.locator('#power-cut')).toHaveAttribute('href','#power')
  await expect(page.locator('#edit-retry')).toHaveAttribute('href','#retry')
  await page.locator('#amount').fill('')
  await expect(page.getByRole('switch')).toBeDisabled()
  await expect(page.locator('#tries')).toBeDisabled()
  await page.locator('#amount').fill('60')
  await page.getByRole('switch').click()
  await expect(page.locator('#headline')).toHaveText('6 tries. 6 payments.')
  await expect(page).toHaveURL(/#machine$/)
  expect(errors).toEqual([])
})

test('calm motion rests on the finished run, never halfway through a payment', async ({page}) => {
  await page.emulateMedia({ reducedMotion:'reduce' })
  await page.goto('/')
  await ready(page)
  await expect(page.locator('#now')).toHaveText('6 · Copy')
  const last = page.locator('.timeline button').last()
  await expect(last).toHaveAttribute('style',/--progress: ?1;/)
  await page.getByRole('switch').click()
  await expect(page.locator('#now')).toHaveText('6 · Paid')
  await expect(last).toHaveAttribute('style',/--progress: ?1;/)
  // In an experiment, Machine is the way back, not where you are.
  await page.locator('#power-cut').click()
  await expect(page.locator('.question')).toBeVisible()
  await expect(page.locator('header nav [aria-current]')).toHaveCount(0)
  await page.getByRole('link',{ name:'Machine',exact:true }).click()
  await expect(page.locator('header nav [aria-current]')).toHaveText('Machine')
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
  await expect(page.locator('#total-label')).toHaveText('Total paid',{ timeout:20000 })
  await expect(page.locator('#total')).toHaveText('$360')
  // Anywhere else, up and down still scrolls and leaves the belt alone.
  const belt = await spot(page,BELT)
  await touch('touchStart',[{ x:belt.x, y:belt.y }])
  for (let i=1;i<=10;i++) {
    await touch('touchMove',[{ x:belt.x+i*.6, y:belt.y-i*12 }])
    await page.waitForTimeout(16)
  }
  await touch('touchEnd',[])
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(before)
  await expect(page.locator('#now')).toHaveText('6 · Paid')
})

test('every thing on the shelf opens its experiment, with a keyboard and calm motion', async ({page}) => {
  test.setTimeout(90000)
  await page.emulateMedia({ reducedMotion:'reduce' })
  await page.goto('/')
  const links = page.locator('#shelf a')
  await expect(links).toHaveCount(10)
  // Midnight twice: its page loads late, so the second time the old headline is still there.
  const seen = new Set()
  for (const i of [0,1,2,3,4,5,6,7,8,9,7]) {
    const view = await links.nth(i).getAttribute('data-view')
    await links.nth(i).focus()
    await page.keyboard.press('Enter')
    await expect(page.locator('#'+view+'-stage h1')).toBeFocused()
    await expect(page.locator('#thing img')).toHaveJSProperty('complete',true)
    expect(await page.locator('#thing img').evaluate(img => img.naturalWidth)).toBe(320)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    const skip = page.getByRole('button',{ name:'Just show me' })
    // Asked once. The second time, Midnight opens on its run.
    expect(await skip.count()).toBe(seen.has(view) ? 0 : 1)
    if (!seen.has(view)) {
      seen.add(view)
      await skip.press('Enter')
      await expect(page).toHaveURL(new RegExp('#'+view+'/'))
      await expect(page.locator('#'+view+'-stage h1')).toBeFocused()
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    }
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
