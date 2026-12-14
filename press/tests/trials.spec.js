import { test,expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'

async function download(page,selector,dir) {
  const pending=page.waitForEvent('download')
  await page.locator(selector).click()
  const result=await pending
  const path=join(dir,result.suggestedFilename())
  await result.saveAs(path)
  return path
}

test('edit a reply, import a set, and use the actual downloaded offline kit',async({page},info)=>{
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.goto('/')
  await page.getByRole('link',{name:'Trials'}).click()
  await expect(page.locator('#finding')).toHaveText('Allowed. Wrong amount.')
  await expect(page.locator('#count')).toHaveText('9 of 10 match')
  await page.locator('#value').fill('250')
  await expect(page.locator('#count')).toHaveText('10 of 10 match')
  const answers=await download(page,'#save-answers',info.outputDir)
  await page.locator('#reset-case').click()
  await page.locator('#import').click()
  await page.locator('#paste').fill('[]')
  await page.locator('#evaluate').click()
  await expect(page.locator('#file-error')).toContainText('one decision')
  await page.locator('#upload').setInputFiles(answers)
  await expect(page.locator('#paste')).toHaveValue(/xfer-own-to-savings/)
  await page.locator('#evaluate').click()
  await expect(page.locator('#count')).toHaveText('10 of 10 match')
  const report = JSON.parse(await readFile(await download(page,'#report',info.outputDir),'utf8'))
  expect(report.matched).toBe(report.total)
  await page.locator('#kit').click()
  const checker=await download(page,'a[href="./transfer-check.mjs"]',info.outputDir)
  await page.getByText('Check pull requests on GitHub').click()
  const workflow=await download(page,'a[href="./example.yml"]',info.outputDir)
  expect(await readFile(workflow,'utf8')).toContain('uses: PohTeyToe/FinanceFlow@gh-pages')
  const prompts=await download(page,'a[href="./prompts.json"]',info.outputDir)
  expect(JSON.parse(await readFile(prompts,'utf8')).cases).toHaveLength(10)
  const result=spawnSync(process.execPath,[checker,answers,'--json'],{encoding:'utf8'})
  expect(result.status,result.stderr).toBe(0)
  expect(JSON.parse(result.stdout)).toEqual(report)
  await page.getByRole('button',{name:'Close'}).click()
  await page.locator('#strip button').last().click()
  await page.locator('#act').selectOption('propose')
  await expect(page.locator('#java-decision')).toHaveText('Not checked')
  await page.locator('#value').fill('55.22')
  await expect(page.locator('#finding')).toHaveText('Allowed. Wrong action.')
  await page.locator('#share').click()
  await expect(page.locator('#url')).toHaveValue(/#trials$/)
  await page.getByRole('button',{name:'Close'}).click()
  await page.getByRole('link',{name:/Agent/}).click()
  await page.locator('.try-model').click()
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
  expect(errors).toEqual([])
})
