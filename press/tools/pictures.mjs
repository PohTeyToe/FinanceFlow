// Redraws the shelf pictures and the link preview from the same models the site uses.
// Needs a built engine (npm run engine). Run: npm run pictures
import { chromium } from '@playwright/test'
import { createServer } from 'vite'
import { mkdirSync, writeFileSync } from 'node:fs'

const server = await createServer({ server:{ host:'127.0.0.1', port:5198 }, logLevel:'error' })
await server.listen()
const browser = await chromium.launch({ channel:process.env.CHROME_CHANNEL, args:['--use-angle=default','--ignore-gpu-blocklist','--enable-unsafe-swiftshader'] })
try {
  const page = await browser.newPage({ viewport:{ width:1200, height:630 } })
  page.on('pageerror',error => { throw error })
  await page.goto(server.resolvedUrls.local[0]+'tools/pictures.html')
  await page.waitForFunction(() => window.ready)
  await page.waitForTimeout(500)
  mkdirSync('public/things',{ recursive:true })
  for (const [name, url] of Object.entries(await page.evaluate(() => window.pictures())))
    writeFileSync('public/things/'+name+'.webp',Buffer.from(url.split(',')[1],'base64'))
  await page.locator('#card').screenshot({ path:'public/preview.png' })
} finally {
  await browser.close()
  await server.close()
}
