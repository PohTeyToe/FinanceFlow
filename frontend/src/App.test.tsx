import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { onlineManager } from '@tanstack/react-query';
import { CHECKING, SAVINGS, openApp, openBank } from './test/bank';

vi.setConfig({ testTimeout: 30_000 });

const MINUTE = 60_000;
const WARNING = /can’t reach the bank/;
const WAITING = /Waiting for the bank/;
const outstanding = () => JSON.parse(localStorage.getItem('unansweredTransfers') ?? '{"open":[]}').open;
const check = () => user.click(button('Check now'));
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

async function signOut() {
  await user.click(button('Profile and settings'));
  await user.click(await screen.findByRole('menuitem', { name: 'Logout' }));
  await screen.findByRole('button', { name: 'Sign In' });
}

async function signIn(name: string) {
  await user.type(screen.getByRole('textbox', { name: /Email/ }), `${name}@example.com`);
  await user.type(screen.getByLabelText(/Password/), 'password123');
  await user.click(button('Sign In'));
  await screen.findByText(`Welcome back, ${name}`);
}

const actions = [
  { action: 'deposit', label: 'Deposit', noun: 'deposit', page: '/transactions', balance: 5460.5 },
  { action: 'withdraw', label: 'Withdraw', noun: 'withdrawal', page: '/transactions', balance: 5380.5 },
  { action: 'transfer', label: 'Confirm Transfer', noun: 'transfer', page: '/transfer', balance: 5380.5 },
];

async function submit(label: string, amount = '40') {
  if (label === 'Confirm Transfer') {
    await fillIn(amount);
    await user.click(button(label));
  } else {
    await user.click(button(label));
    const dialog = within(await screen.findByRole('dialog'));
    await user.type(dialog.getByRole('spinbutton'), amount);
    await user.click(dialog.getByRole('button', { name: label }));
  }
}

function holdAnswer() {
  let release!: () => void;
  bank.hold = new Promise((resolve) => { release = resolve; });
  return () => act(async () => { release(); });
}

describe.each(actions)('$action', ({ action, noun, label, page, balance }) => {
  const made = action === 'transfer' ? 'Transfer Successful!' : `Your $40.00 ${noun} went through (Primary Checking).`;
  test('a gateway 401 retries the original once with the same key after renewal', async () => {
    await openApp(bank, page);
    const { default: axios } = await import('axios');
    const refresh = vi.spyOn(axios, 'post').mockResolvedValueOnce({
      data: { accessToken: 'Robin', refreshToken: 'renewed' },
    });
    bank.next = { status: 401 };
    await submit(label);
    await screen.findByText(made);
    expect(refresh).toHaveBeenCalledOnce();
    refresh.mockRestore();
    expect(bank.keys).toEqual([expect.any(String), bank.keys[0]]);
    expect(bank.checks).toEqual([]);
    expect(bank.person('Robin').checking).toBe(balance);
    expect(outstanding()).toEqual([]);
  });

  test('a lost answer is checked by key and the balance is refreshed', async () => {
    await openApp(bank, page);
    bank.next = 'timeout';
    await submit(label);
    await screen.findByText(made);
    expect(bank.checks).toEqual(bank.keys);
    expect(bank.keys).toHaveLength(1);
    expect(bank.person('Robin').checking).toBe(balance);
    expect(outstanding()).toEqual([]);
    await goTo('Dashboard');
    await screen.findAllByText(balance === 5460.5 ? '$5,460.50' : '$5,380.50');
  });

  test('a slow reply keeps the notice on page changes and the receipt describes what was submitted', async () => {
    await openApp(bank, page);
    const release = holdAnswer();
    await submit(label);
    await screen.findByText(WAITING);
    expect(outstanding()).toEqual([{
      userId: 'id-Robin', key: bank.keys[0], action, amount: 40, accountId: CHECKING,
      ...(action === 'transfer' ? { toAccountId: SAVINGS } : {}),
    }]);
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
    expect(screen.queryByRole('spinbutton')).toBeNull();
    await goTo('Dashboard');
    await screen.findByText(WAITING);
    await goTo(action === 'transfer' ? 'Transfer' : 'Transactions');
    await screen.findByText(WAITING);
    expect(bank.checks).toHaveLength(0);
    await release();
    await screen.findByText(made);
    if (action === 'transfer') await screen.findByText(/\$40.00 has been transferred from Primary Checking to Emergency Fund/);
  });

  test('remains open on every page, after a day, reload, logout and return by its owner', async () => {
    await openApp(bank, page);
    bank.next = 'down';
    bank.check = 'down';
    await submit(label);
    for (const name of ['Dashboard', 'Analytics', 'Accounts', 'Transactions', 'Transfer']) {
      await goTo(name);
      await screen.findByText(WARNING);
    }
    vi.setSystemTime(Date.now() + 2 * 24 * 60 * MINUTE);
    await openApp(bank, '/transactions');
    await screen.findByText(WARNING);
    expect(button('Deposit').hasAttribute('disabled')).toBe(true);
    expect(button('Withdraw').hasAttribute('disabled')).toBe(true);
    await signOut();
    await signIn('Sam');
    expect(screen.queryByText(WARNING)).toBeNull();
    await signOut();
    await signIn('Robin');
    await screen.findByText(WARNING);
    bank.check = 'answer';
    await act(async () => { window.dispatchEvent(new Event('online')); });
    await screen.findByText(action === 'transfer' ? 'Your $40.00 transfer went through from Primary Checking to Emergency Fund.'
      : `Your $40.00 ${noun} went through (Primary Checking).`);
    expect(bank.keys).toHaveLength(1);
    expect(outstanding()).toHaveLength(0);
  });

  test.each([400, 404])('the bank’s %i is final and allows a new request with a fresh key', async (status) => {
    await openApp(bank, page);
    bank.refuse = status;
    await submit(label);
    await screen.findByText(/wasn’t made. No money moved/);
    expect(bank.checks).toHaveLength(0);
    expect(bank.made('Robin')).toBe(0);
    bank.refuse = 0;
    await submit(label);
    await screen.findByText(made);
    expect(new Set(bank.keys).size).toBe(2);
  });

  test('offline requests are checked on return and the delayed original cannot undo the refusal', async () => {
    await openApp(bank, page);
    bank.late = true;
    bank.next = 'down';
    bank.check = 'down';
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    onlineManager.setOnline(false);
    await submit(label);
    await screen.findByText(/You’re offline/);
    vi.restoreAllMocks();
    bank.check = 'answer';
    onlineManager.setOnline(true);
    await act(async () => { window.dispatchEvent(new Event('online')); });
    await screen.findByText(/wasn’t made. No money moved/);
    bank.finish();
    expect(bank.made('Robin')).toBe(0);
    expect(bank.keys).toHaveLength(1);
  });
});

test('a 404 after payment cannot deny a receipt, even with the entire balance already gone', async () => {
  await openApp(bank, '/transfer');
  bank.next = 'timeout';
  bank.check = { status: 404 };
  await submit('Confirm Transfer', '5420.5');
  await screen.findByText(WARNING);
  expect(screen.queryByText(/wasn’t made/)).toBeNull();
  bank.check = 'answer';
  await check();
  await screen.findByText(/\$5,420.50 has been transferred/);
  expect(bank.made('Robin')).toBe(1);
});

test('a failed sign-in refresh does not erase a lost receipt', async () => {
  await openApp(bank, '/transfer');
  const { default: axios, AxiosError } = await import('axios');
  const refresh = vi.spyOn(axios, 'post').mockRejectedValueOnce(
    new AxiosError('bad refresh', 'ERR_BAD_REQUEST', undefined, null,
      { status: 400, data: { message: 'Refresh failed' } } as import('axios').AxiosResponse)
  );
  bank.next = 'timeout';
  bank.check = { status: 401 };
  await submit('Confirm Transfer');
  await screen.findByText(WARNING);
  expect(refresh).toHaveBeenCalledOnce();
  refresh.mockRestore();
  bank.check = 'answer';
  await check();
  await screen.findByText('Transfer Successful!');
  expect(bank.made('Robin')).toBe(1);
});

test('a hidden tab defers balance reads until visible', async () => {
  await openApp(bank, '/transfer');
  bank.next = 'timeout';
  const release = holdAnswer();
  await submit('Confirm Transfer');
  await screen.findByText(WAITING);
  setHidden(true);
  bank.accountReads = 0;
  await release();
  await wait(MINUTE);
  expect(bank.accountReads).toBe(0);
  setHidden(false);
  await waitFor(() => expect(bank.accountReads).toBeGreaterThan(0));
});

test('another tab signing out clears the page and the first person’s notice', async () => {
  await openApp(bank, '/dashboard');
  await goTo('Transfer');
  bank.next = bank.check = 'down';
  await submit('Confirm Transfer');
  await goTo('Dashboard');
  await screen.findByText(WARNING);
  localStorage.removeItem('sessionUser');
  localStorage.removeItem('accessToken');
  await act(async () => { window.dispatchEvent(new StorageEvent('storage', { key: 'sessionUser' })); });
  await screen.findByRole('button', { name: 'Sign In' });
  expect(screen.queryByText(/Robin/)).toBeNull();
  expect(screen.queryByText(WARNING)).toBeNull();
});

test('a transfer saved before the upgrade is checked with the original key, however old', async () => {
  localStorage.setItem('unansweredTransfers', JSON.stringify([{
    userId: 'id-Robin', key: 'previous-transfer', sentAt: 1, amount: 40,
    fromAccountId: CHECKING, toAccountId: SAVINGS,
  }]));
  await openApp(bank, '/transfer');
  await screen.findByText(/wasn’t made. No money moved/);
  expect(bank.checks).toEqual(['previous-transfer']);
  expect(bank.keys).toHaveLength(0);
});

test.each([
  'null', '{}', 'x', '[null,{"key":"missing-fields"}]',
  JSON.stringify({ revision: '', open: [{ userId: 'id-Robin', key: 'bad', amount: 20, action: 'deposit', accountId: 'x' }] }),
])(
  'a damaged payment record (%s) is preserved before the next send',
  async (raw) => {
    localStorage.setItem('unansweredTransfers', raw);
    await openApp(bank, '/transactions');
    await screen.findByText(/Check recent transactions/);
    await waitFor(() => expect(Object.values(localStorage)).toContain(raw));
    await submit('Deposit');
    await screen.findByText(/Your \$40.00 deposit went through/);
    expect(Object.values(localStorage)).toContain(raw);
    expect(bank.keys).toHaveLength(1);
    expect(bank.checks).toHaveLength(0);
  }
);

test.each(['focus', 'online', 'pageshow', 'visibilitychange'])(
  '%s picks up a decision even if the storage event was missed',
  async (event) => {
    await openApp(bank, '/transactions');
    bank.next = 'timeout';
    bank.check = 'down';
    await submit('Deposit');
    await screen.findByText(WARNING);
    const [key] = bank.keys;
    localStorage.setItem('unansweredTransfers', JSON.stringify({
      revision: 'next', open: [], result: { key, made: true },
    }));
    await act(async () => {
      (event === 'visibilitychange' ? document : window).dispatchEvent(new Event(event));
    });
    await screen.findByText(/Your \$40.00 deposit went through/);
    expect(button('Withdraw').hasAttribute('disabled')).toBe(false);
    expect(bank.checks).toEqual([key]);
  }
);

test('another tab settling the same payment again keeps the receipt on screen', async () => {
  await openApp(bank, '/transfer');
  await submit('Confirm Transfer');
  await screen.findByText('Transfer Successful!');
  // The other tab read storage a moment too early, asked about the same key and saved the same answer.
  const [key] = bank.keys;
  localStorage.setItem('unansweredTransfers', JSON.stringify({ revision: 'again', open: [], result: { key, made: true } }));
  await act(async () => { window.dispatchEvent(new StorageEvent('storage', { key: 'unansweredTransfers' })); });
  await wait(100);
  expect(screen.queryByText('Transfer Successful!')).not.toBeNull();
});

describe('one payment on the first page', () => {
  // The line that is leaving is still there for a moment. The last one counts.
  const headline = () => [...document.querySelectorAll('.say .row')].map(row => row.lastElementChild!.textContent).join('');
  const send = () => screen.getByRole('button', { name: /^Send \$/ });
  async function ownAmount(amount: string) {
    await user.click(await screen.findByRole('button', { name: /^Send \$/ }));
    const field = await screen.findByRole('textbox', { name: /Amount/ });
    await user.clear(field);
    await user.type(field, amount);
  }
  async function hammer(times: number) {
    for (let i = 0; i < times; i++) {
      await user.click(send());
      await wait(140);
    }
  }

  test('a fast gateway: twelve presses 140 ms apart are one transfer with one key', async () => {
    await openApp(bank, '/dashboard');
    await ownAmount('27.5');
    await hammer(12);
    await wait(2000);
    expect(bank.keys).toHaveLength(1);
    expect(bank.made('Robin')).toBe(1);
    expect(bank.person('Robin').checking).toBe(5393);
  });

  test('a gateway that pays and then answers 500: nine presses are still one transfer', async () => {
    await openApp(bank, '/dashboard');
    await ownAmount('27.5');
    const handle = bank.handle;
    bank.handle = (path, ...rest) => {
      if (path === '/transactions/transfer') bank.next = { status: 500 };
      return handle(path, ...rest);
    };
    await hammer(9);
    await wait(2000);
    expect(new Set(bank.keys).size).toBe(1);
    expect(bank.made('Robin')).toBe(1);
    expect(bank.person('Robin').checking).toBe(5393);
  });

  test('nobody has paid before the first press, with less motion either', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
    await openApp(bank, '/dashboard');
    await screen.findByRole('button', { name: 'Send $40' });
    await wait(3000);
    expect(headline()).toBe('Press twice.Pay once.');
    expect(document.querySelector('.count')).toBeNull();
    expect(screen.queryByText(/paid once|1 payment/i)).toBeNull();
    expect(bank.keys).toHaveLength(0);
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
  });

  test('a new payment needs a new act, and gets a new key', async () => {
    await openApp(bank, '/dashboard');
    await ownAmount('10');
    await hammer(3);
    await wait(500);
    await user.click(screen.getByRole('button', { name: 'New payment' }));
    const field = await screen.findByRole('textbox', { name: /Amount/ });
    await user.clear(field);
    await user.type(field, '5');
    await hammer(3);
    await wait(500);
    expect(new Set(bank.keys).size).toBe(2);
    expect(bank.person('Robin').checking).toBe(5405.5);
  });

  test('no answer from anywhere: the page says so, and pressing again only asks about the same key', async () => {
    await openApp(bank, '/dashboard');
    await ownAmount('40');
    bank.next = bank.check = 'timeout';
    await hammer(1);
    await wait(500);
    expect(headline()).toBe('No reply from the bank.Did the $40 go?');
    expect(document.querySelector('.count')!.textContent).toContain('? payments');
    await hammer(4);
    expect(bank.keys).toHaveLength(1);
    bank.check = 'answer';
    await hammer(1);
    await wait(500);
    expect(document.querySelector('.count')!.textContent).toBe('6 presses · 1 payment');
    expect(new Set(bank.checks)).toEqual(new Set(bank.keys));
    expect(bank.made('Robin')).toBe(1);
  });

  test('a refusal says that nothing moved', async () => {
    await openApp(bank, '/dashboard');
    await ownAmount('40');
    bank.refuse = 400;
    await hammer(4);
    await wait(500);
    expect(headline()).toBe('It wasn’t sent.No money moved.');
    expect(document.querySelector('.count')!.textContent).toBe('4 presses · 0 payments');
    expect(bank.keys).toHaveLength(1);
    expect(bank.made('Robin')).toBe(0);
  });

  test('while a deposit is still open, Send on the first page starts nothing', async () => {
    await openApp(bank, '/transactions');
    bank.next = bank.check = 'down';
    await submit('Deposit');
    await goTo('Dashboard');
    await screen.findByText(WARNING);
    await hammer(3);
    expect(headline()).toBe('Press twice.Pay once.');
    expect(document.querySelector('.count')).toBeNull();
    expect(bank.keys).toHaveLength(1);
  });

  test('a payment found after signing in again keeps the app’s own notice', async () => {
    await openApp(bank, '/transfer');
    const release = holdAnswer();
    await submit('Confirm Transfer');
    await screen.findByText(WAITING);
    await openApp(bank, '/dashboard');
    await screen.findByText(WAITING);
    await release();
    await screen.findByText(/Your \$40.00 transfer went through/);
    expect(document.documentElement.dataset.own).toBe('elsewhere');
    expect(headline()).toBe('$40 arrived.You paid once.');
  });

  test('signing in again after the bank was paid shows its balance, not another subtraction', async () => {
    await openApp(bank, '/dashboard');
    await ownAmount('40');
    const release = holdAnswer();
    await hammer(1);
    await openApp(bank, '/dashboard');
    const near = () => document.querySelector('.purse.near')!.textContent;
    await waitFor(() => expect(near()).toContain('$5,380.50'));
    await release();
    await screen.findByText(/Your \$40.00 transfer went through/);
    await wait(500);
    expect(near()).toContain('$5,380.50');
  });

  test('when the saved data is gone before the reply, the page doesn’t claim that no money moved', async () => {
    await openApp(bank, '/dashboard');
    await ownAmount('27.5');
    const release = holdAnswer();
    await hammer(1);
    expect(bank.made('Robin')).toBe(1);
    localStorage.clear();
    await release();
    await wait(3000);
    expect(screen.queryByText(/No money moved|wasn’t (sent|made)|Nothing was sent/)).toBeNull();
    expect(headline()).toBe('No reply from the bank.Did the $27.50 go?');
    expect(document.querySelector('.count')!.textContent).toBe('1 press · ? payments');
  });

  test('a press is written down before anything is sent', async () => {
    await openApp(bank, '/dashboard');
    await ownAmount('27.5');
    // Everything but the clock may run on.
    await act(async () => { send().click(); });
    expect(outstanding()).toMatchObject([{ userId: 'id-Robin', action: 'transfer', amount: 27.5, accountId: CHECKING, toAccountId: SAVINGS }]);
    expect(bank.keys).toHaveLength(0);
    const [{ key }] = outstanding();
    await wait(500);
    expect(bank.keys).toEqual([key]);
    expect(outstanding()).toEqual([]);
  });

  test.each([0, 1])('with %i accounts nobody else’s money stands on the piers', async (count) => {
    const handle = bank.handle;
    bank.handle = (path, ...rest) => {
      const reply = handle(path, ...rest);
      return path === '/accounts' ? { ...reply, data: (reply.data as unknown[]).slice(0, count) } : reply;
    };
    await openApp(bank, '/dashboard');
    await screen.findByRole('button', { name: /first account|second account/ });
    const piers = [...document.querySelectorAll('.purse')].map(purse => purse.textContent);
    expect(piers[0]).toContain(count ? '$5,420.50' : '');
    expect(piers.join()).not.toMatch(/You|Sam|\$1,000/);
    expect(piers[1]).toBe('');
  });
});
