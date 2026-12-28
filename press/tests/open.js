// Past the question, straight to the run.
export const showMe = page => page.getByRole('button',{ name:'Just show me' }).click()
export const unfold = page => page.locator('.more:visible > summary').click()
