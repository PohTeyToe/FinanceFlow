// Past the question to the run, still answered in plain words.
export const showMe = page => page.getByRole('button',{ name:'Just show me' }).click()
// The same run from its own link, in the experiment's words.
export async function showRun(page) {
  await showMe(page)
  await page.waitForURL(/#\w+\/./)
  await page.reload()
}
export const unfold = page => page.locator('.more:visible > summary').click()
