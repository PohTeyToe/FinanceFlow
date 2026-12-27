import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { act, cleanup, screen, waitFor } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { onlineManager } from '@tanstack/react-query';
import { openApp, openBank } from './test/bank';

vi.setConfig({ testTimeout: 30_000 });

const MINUTE = 60_000;
const WARNING = /may have gone through/;
const button = (name: string) => screen.getByRole('button', { name });

let bank: ReturnType<typeof openBank>;
let user: UserEvent;

beforeEach(() => {
  // Time still passes on its own, and tests can skip ahead
  vi.useFakeTimers({ shouldAdvanceTime: true });
  user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  bank = openBank();
  localStorage.setItem('accessToken', 'Robin');
  localStorage.setItem('refreshToken', 'Robin');
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  onlineManager.setOnline(true);
  setHidden(false);
  vi.useRealTimers();
});

function setHidden(hidden: boolean) {
  Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
  document.dispatchEvent(new Event('visibilitychange'));
}

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const goTo = (page: string) => user.click(button(page));

async function pick(label: string, option: RegExp) {
  await user.click(screen.getByRole('combobox', { name: label }));
  await user.click(await screen.findByRole('option', { name: option }));
}

async function fillIn(amount: string) {
  await pick('From Account', /Primary Checking/);
  await pick('To Account', /Emergency Fund/);
  await user.click(button('Continue'));
  await user.type(screen.getByRole('spinbutton', { name: 'Amount' }), amount);
  await user.click(button('Continue'));
}

async function changeAmount(amount: string) {
  await user.click(button('Back'));
  const field = screen.getByRole('spinbutton', { name: 'Amount' });
  await user.clear(field);
  await user.type(field, amount);
  await user.click(button('Continue'));
}

/** Sends a transfer the bank makes, or makes later, without its answer arriving. */
async function loseAnswer(amount = '40', how: 'timeout' | 'down' | { status: number } = 'timeout') {
  await fillIn(amount);
  bank.next = how;
  await user.click(button('Confirm Transfer'));
  await screen.findByText(/may already have gone through/);
}

async function signOut() {
  await user.click(button(screen.getAllByRole('button').map((b) => b.textContent!).find((t) => /^[A-Z]$/.test(t))!));
  await user.click(await screen.findByRole('menuitem', { name: 'Logout' }));
  await screen.findByRole('button', { name: 'Sign In' });
}

async function signIn(name: string) {
  await user.type(screen.getByRole('textbox', { name: /Email/ }), `${name}@example.com`);
  await user.type(screen.getByLabelText(/Password/), 'password123');
  await user.click(button('Sign In'));
  await screen.findByText(`Welcome back, ${name}`);
}

describe('a transfer the bank made without its answer arriving', () => {
  test.each([['timeout'], ['down'], [{ status: 503 }]] as const)(
    'after %j the dashboard shows the new balance, and the form does not subtract it again',
    async (how) => {
      await openApp(bank, '/dashboard');
      await screen.findByText('$5,420.75');
      await goTo('Transfer');
      await loseAnswer('40', how);
      const preview = screen.queryByText(/your balances will be/);
      await goTo('Dashboard');
      await screen.findByText('$5,380.75');
      expect(preview).toBeNull();
    }
  );

  test('is not made twice when sent again after leaving the page', async () => {
    await openApp(bank, '/transfer');
    await loseAnswer();
    await goTo('Dashboard');
    await goTo('Transfer');
    await fillIn('40');
    await user.click(button('Confirm Transfer'));
    await screen.findByText('Transfer Successful!');
    expect(bank.made('Robin')).toBe(1);
    expect(screen.queryByText(WARNING)).toBeNull();

    // Once that is settled, the same details are a new transfer
    await user.click(button('Make Another Transfer'));
    await fillIn('40');
    await user.click(button('Confirm Transfer'));
    await screen.findByText('Transfer Successful!');
    expect(bank.made('Robin')).toBe(2);
  });

  test('is not made twice when the form is changed and changed back', async () => {
    await openApp(bank, '/transfer');
    await loseAnswer();
    await changeAmount('41');
    expect(screen.queryByText(/may already have gone through/)).toBeNull();
    bank.next = 'timeout';
    await user.click(button('Confirm Transfer'));
    await screen.findByText(/may already have gone through/);
    await changeAmount('40');
    await user.click(button('Confirm Transfer'));
    await screen.findByText('Transfer Successful!');
    expect(bank.made('Robin')).toBe(2);
    expect(bank.keys[2]).toBe(bank.keys[0]);
  });

  test('is warned about on every page, with its details', async () => {
    await openApp(bank, '/transfer');
    await loseAnswer();
    for (const page of ['Dashboard', 'Accounts', 'Transactions', 'Analytics', 'Transfer']) {
      await goTo(page);
      await waitFor(() => expect(screen.queryAllByText(WARNING), page).toHaveLength(1));
    }
    const warning = screen.getByText(WARNING).textContent;
    expect(warning).toContain('$40.00 from Primary Checking to Emergency Fund');
    expect(warning).toContain("send the same transfer again: it won't be made twice");
  });

  test('is still warned about and checked after a reload', async () => {
    bank.late = true;
    await openApp(bank, '/transfer');
    await loseAnswer();
    await openApp(bank, '/dashboard');
    await screen.findByText('$5,420.75');
    bank.finish();
    await wait(20_000);
    await screen.findByText('$5,380.75');
    await screen.findByText(WARNING);
  });

  test('is remembered when the tab closes before the answer is due', async () => {
    await openApp(bank, '/transfer');
    await fillIn('40');
    const { default: api } = await import('./services/api');
    const adapter = api.defaults.adapter as (config: unknown) => Promise<unknown>;
    api.defaults.adapter = async (config) => {
      await adapter(config);
      return new Promise(() => {});
    };
    await user.click(button('Confirm Transfer'));
    await waitFor(() => expect(bank.made('Robin')).toBe(1));
    await openApp(bank, '/transfer');
    await screen.findByText(WARNING);
    await fillIn('40');
    await user.click(button('Confirm Transfer'));
    await screen.findByText('Transfer Successful!');
    expect(bank.made('Robin')).toBe(1);
  });

  test('stays with the person who sent it', async () => {
    await openApp(bank, '/transfer');
    await loseAnswer();
    await signOut();
    bank.person('Sam').checking = 77;
    await signIn('Sam');
    await screen.findByText('$77.25');
    for (const page of ['Transfer', 'Transactions', 'Dashboard']) {
      await goTo(page);
      expect(screen.queryByText(WARNING)).toBeNull();
    }
    await signOut();
    await signIn('Robin');
    await screen.findByText(WARNING);
    await goTo('Transfer');
    await fillIn('40');
    await user.click(button('Confirm Transfer'));
    await screen.findByText('Transfer Successful!');
    expect(bank.made('Robin')).toBe(1);
  });

  test('can be sent again when the balance no longer covers it', async () => {
    await openApp(bank, '/transfer');
    await loseAnswer('3000');
    await user.click(button('Back'));
    await screen.findByText('Available: $2,420.50');
    expect(screen.queryByText('Amount exceeds available balance')).toBeNull();
    await user.click(button('Continue'));
    screen.getByText(/You can safely press Confirm Transfer again/);
    await user.click(button('Confirm Transfer'));
    await screen.findByText('Transfer Successful!');
    expect(bank.made('Robin')).toBe(1);
  });

  test('is checked for five minutes, never in a hidden tab, and once on return', async () => {
    await openApp(bank, '/transfer');
    await loseAnswer();
    await user.click(button('Back'));
    bank.accountReads = 0;
    await wait(MINUTE);
    expect(bank.accountReads).toBeGreaterThanOrEqual(3);

    setHidden(true);
    bank.accountReads = 0;
    await wait(2 * MINUTE);
    expect(bank.accountReads).toBe(0);
    setHidden(false);
    await waitFor(() => expect(bank.accountReads).toBeGreaterThan(0));

    await wait(5 * MINUTE);
    bank.accountReads = 0;
    await wait(10 * MINUTE);
    expect(bank.accountReads).toBe(0);
    screen.getByText(WARNING);
  });

  test('is forgotten after a day, and then the form no longer promises anything', async () => {
    await openApp(bank, '/transfer');
    await loseAnswer();
    vi.setSystemTime(Date.now() + 24 * 60 * MINUTE);
    await wait(6000);
    expect(screen.queryByText(WARNING)).toBeNull();
    expect(screen.queryByText(/won't be made twice/)).toBeNull();
    screen.getByText(/Check your transactions first: confirming it now makes a new one/);
  });

  test('is not made twice when only the note is changed', async () => {
    await openApp(bank, '/transfer');
    await loseAnswer();
    await user.click(button('Back'));
    const note = screen.getByRole<HTMLInputElement>('textbox', { name: /Description/ });
    await user.click(note);
    await user.paste('x'.repeat(600));
    expect(note.value).toHaveLength(500); // The bank refuses a longer one before it looks for the transfer
    await user.click(button('Continue'));
    await user.click(button('Confirm Transfer'));
    await screen.findByText('Transfer Successful!');
    expect(bank.made('Robin')).toBe(1);
  });

  test.each([[401], [403], [409], [429]])('is still unknown after a %i, which decides nothing', async (status) => {
    await openApp(bank, '/transfer');
    await loseAnswer();
    localStorage.removeItem('refreshToken');
    bank.next = { status };
    await user.click(button('Confirm Transfer'));
    await waitFor(() => expect(bank.keys).toHaveLength(2));
    await wait(100);
    expect(screen.queryByText(/wasn't made/)).toBeNull();
    screen.getByText(WARNING);
  });
});

test('offline, a transfer says so at once and never sends itself later', async () => {
  await openApp(bank, '/transfer');
  await fillIn('40');
  bank.unreached = true;
  onlineManager.setOnline(false);
  await user.click(button('Confirm Transfer'));
  await screen.findByText(/You can safely press Confirm Transfer again/);

  await goTo('Dashboard');
  await goTo('Transfer');
  await fillIn('40');
  await user.click(button('Confirm Transfer'));
  await wait(100);
  bank.unreached = false;
  act(() => onlineManager.setOnline(true));
  await wait(1000);
  expect(bank.made('Robin')).toBe(0);

  await user.click(button('Confirm Transfer'));
  await screen.findByText('Transfer Successful!');
  expect(bank.made('Robin')).toBe(1);
});

describe('after a definite refusal, the same transfer is a new one', () => {
  test('when it was refused at once', async () => {
    await openApp(bank, '/transfer');
    await fillIn('3000');
    bank.person('Robin').checking = 100;
    await user.click(button('Confirm Transfer'));
    await screen.findByText(/there isn't enough money/);
    expect(screen.queryByText(WARNING)).toBeNull();
    await waitFor(() => expect(screen.queryByText(/your balances will be/)).toBeNull());

    bank.person('Robin').checking = 5000;
    await user.click(button('Confirm Transfer'));
    await screen.findByText('Transfer Successful!');
    expect(bank.keys[1]).not.toBe(bank.keys[0]);
    expect(bank.made('Robin')).toBe(1);
  });

  test('when the refusal answers a transfer that had gone unanswered', async () => {
    await openApp(bank, '/transfer');
    await fillIn('3000');
    bank.unreached = true;
    await user.click(button('Confirm Transfer'));
    await screen.findByText(/may already have gone through/);
    bank.unreached = false;
    bank.person('Robin').checking = 100;
    await user.click(button('Confirm Transfer'));
    await screen.findByText(/there isn't enough money/);
    expect(screen.queryByText(WARNING)).toBeNull();

    bank.person('Robin').checking = 5000;
    await user.click(button('Confirm Transfer'));
    await screen.findByText('Transfer Successful!');
    expect(bank.keys[1]).toBe(bank.keys[0]);
    expect(bank.keys[2]).not.toBe(bank.keys[0]);
    expect(bank.made('Robin')).toBe(1);
  });

  test.each([[false], [true]])('when the account is gone (unanswered before: %s)', async (unanswered) => {
    await openApp(bank, '/transfer');
    if (unanswered) await loseAnswer();
    else await fillIn('40');
    bank.next = { status: 404 };
    await user.click(button('Confirm Transfer'));
    await screen.findByText(/The transfer wasn't made/);
    expect(screen.queryByText(WARNING)).toBeNull();
    await user.click(button('Confirm Transfer'));
    await screen.findByText('Transfer Successful!');
    expect(new Set(bank.keys).size).toBe(2);
  });
});
