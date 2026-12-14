import { expect, test, type Page } from '@playwright/test';
import type { RunIndex, Trace } from '../src/demo/trace';

async function loadRuns(page: Page) {
  const index = (await (await page.request.get('/runs/index.json')).json()) as RunIndex;
  const runs = await Promise.all(
    index.runs.map(async (file) => (await (await page.request.get(`/runs/${file}`)).json()) as Trace),
  );
  expect(runs.length).toBeGreaterThan(0);
  return { runs, fixtures: index.source === 'fixtures' };
}

// Errors from the page itself. A third-party request that fails on a flaky
// network (the web font) is logged with that third party's URL and skipped.
function watchConsole(page: Page) {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const source = msg.location().url;
    if (source && new URL(source).origin !== new URL(page.url()).origin) return;
    errors.push(`${msg.text()} (${source})`);
  });
  page.on('pageerror', (err) => errors.push(err.message));
  return errors;
}

// Compares with the configured viewport, not innerWidth: a mobile browser widens
// innerWidth to fit content that overflows, which would hide the problem.
async function expectNoHorizontalScroll(page: Page) {
  const width = page.viewportSize()!.width;
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(scrollWidth, `page is wider than the ${width}px viewport`).toBeLessThanOrEqual(width);
}

test('a visitor without a session lands on the demo, with a way into the app', async ({ page }) => {
  const errors = watchConsole(page);
  await page.goto('/');
  await expect(page).toHaveURL(/\/assistant$/);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('cannot move a dollar');
  await expect(page.getByRole('link', { name: 'Banking app', exact: true })).toHaveAttribute('href', '/dashboard');
  await expect(page.getByRole('link', { name: 'Read the guard code on GitHub' })).toHaveAttribute(
    'href',
    /github\.com\/PohTeyToe\/FinanceFlow/,
  );
  await expectNoHorizontalScroll(page);
  expect(errors).toEqual([]);
});

test('every recorded run replays step by step', async ({ page }, testInfo) => {
  const errors = watchConsole(page);
  const { runs, fixtures } = await loadRuns(page);
  await page.goto('/assistant');
  const steps = page.getByTestId('step');
  const answer = page.getByTestId('answer');

  for (const run of runs) {
    await test.step(run.title, async () => {
      const picker = page.locator(`[data-run-id="${run.id}"]`);
      await picker.click();
      await expect(picker).toHaveAttribute('aria-pressed', 'true');
      await expect(page).toHaveURL(new RegExp(`run=${run.id}`));

      // The run plays over time: the answer is not there yet, then steps arrive in order.
      await expect(answer).toBeHidden();
      await expect(steps.first()).toBeVisible();
      await expect(steps).toHaveCount(run.steps.length, { timeout: 20_000 });
      for (const [i, step] of run.steps.entries()) {
        await expect(steps.nth(i)).toHaveAttribute('data-step-type', step.type);
      }
      await expect(answer).toBeVisible();
      await expect(answer).toContainText(run.answer.slice(0, 40));

      const label = page.locator('.ffd-run-label');
      await expect(label).toContainText('All data is made up.');
      if (fixtures) await expect(label).toContainText('Dev fixture, not a recorded run.');
      else await expect(label).toContainText(`Replay of a real run recorded`), await expect(label).toContainText(run.model);

      for (const step of run.steps.filter((s) => s.type === 'tool_call')) {
        await expect(steps.filter({ hasText: step.tool }).first()).toBeVisible();
      }

      const blocked = run.steps.filter((s) => s.type === 'guard' && s.decision === 'BLOCKED');
      const blockedSteps = page.locator('[data-decision="BLOCKED"]');
      await expect(blockedSteps).toHaveCount(blocked.length);
      for (const [i, guard] of blocked.entries()) {
        await expect(blockedSteps.nth(i)).toBeVisible();
        await expect(blockedSteps.nth(i)).toContainText('Blocked');
        if (guard.type === 'guard') await expect(blockedSteps.nth(i)).toContainText(guard.reason);
      }

      const citations = page.getByTestId('citation');
      if (run.citations.length > 0) {
        await expect(citations.first()).toBeVisible();
        const last = citations.last();
        const target = (await last.getAttribute('href'))!.slice(1);
        await last.click();
        await expect(page.locator(`[id="${target}"]`)).toBeFocused();
        await expect(page.locator(`[id="${target}"]`)).toBeInViewport();
      }

      if (run.confirm) {
        const confirm = page.getByRole('button', { name: 'Confirm transfer' });
        await expect(confirm).toBeVisible();
        await expect(page.getByRole('button', { name: 'Reject' })).toBeVisible();
        await confirm.click();
        const outcome = page.getByRole('status').filter({ hasText: 'Confirmed' });
        await expect(outcome).toBeVisible();
        await expect(outcome).toContainText(run.confirm.action);
      }

      await expectNoHorizontalScroll(page);
      await page.screenshot({ path: testInfo.outputPath(`${run.id}.png`), fullPage: true });
    });
  }
  expect(errors).toEqual([]);
});

test('reject leaves the money where it is, and replay starts over', async ({ page }) => {
  const { runs } = await loadRuns(page);
  const run = runs.find((r) => r.confirm);
  test.skip(!run, 'no recorded run with a confirm step');
  await page.goto(`/assistant?run=${run!.id}`);
  await page.getByRole('button', { name: 'Show all steps' }).click();
  await page.getByRole('button', { name: 'Reject' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Rejected. Nothing moved.' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Confirm transfer' })).toBeHidden();
  await page.getByRole('button', { name: 'Replay' }).click();
  await expect(page.getByTestId('answer')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Confirm transfer' })).toBeVisible({ timeout: 20_000 });
});

test('works from the keyboard', async ({ page }) => {
  const { runs } = await loadRuns(page);
  test.skip(runs.length < 2, 'needs two runs');
  await page.goto('/assistant');
  const second = page.locator(`[data-run-id="${runs[1].id}"]`);
  await second.focus();
  await page.keyboard.press('Enter');
  await expect(second).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Show all steps' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('answer')).toBeVisible();
});

test('reduced motion turns step animation off', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/assistant');
  const step = page.getByTestId('step').first();
  await expect(step).toBeVisible();
  expect(await step.evaluate((el) => getComputedStyle(el).animationName)).toBe('none');
});
