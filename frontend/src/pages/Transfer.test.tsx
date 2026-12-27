import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CHECKING, SAVINGS, openApp, openBank } from '../test/bank';

beforeEach(() => {
  localStorage.setItem('accessToken', 'Robin');
  localStorage.setItem('refreshToken', 'Robin');
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
});

const form = {
  revision: '',
  request: {
    action: 'transfer' as const,
    data: { fromAccountId: CHECKING, toAccountId: SAVINGS, amount: 40, description: 'Lunch' },
  },
};

test('a transfer cannot exceed the balance or include fractional cents', async () => {
  const user = userEvent.setup();
  await openApp(openBank(), '/transfer');
  await user.click(screen.getByRole('combobox', { name: 'From Account' }));
  await user.click(await screen.findByRole('option', { name: /Primary Checking/ }));
  await user.click(screen.getByRole('combobox', { name: 'To Account' }));
  await user.click(await screen.findByRole('option', { name: /Emergency Fund/ }));
  const next = screen.getByRole('button', { name: 'Continue' });
  await user.click(next);
  const field = screen.getByRole('spinbutton');
  await user.type(field, '5420.51');
  await screen.findByText('Amount exceeds available balance');
  expect(next.hasAttribute('disabled')).toBe(true);
  await user.clear(field);
  await user.type(field, '0.123');
  await screen.findByText('Use at most two decimals');
  expect(next.hasAttribute('disabled')).toBe(true);
}, 20_000);

test.each([400, 403, 404, 408, 409, 422, 429, 500, 502, 503, 504])(
  'unmarked %i on the original and the check cannot discard the first receipt',
  async (status) => {
    const bank = openBank();
    await openApp(bank, '/transfer');
    const { default: axios } = await import('axios');
    const { readJournal, transact } = await import('../services/unansweredTransactions');
    vi.spyOn(axios, 'post').mockRejectedValue(new Error('Refresh unavailable'));
    bank.next = bank.check = { status };
    const publish = vi.fn();
    await transact('id-Robin', publish, form);
    expect(bank.keys).toHaveLength(1);
    expect(bank.checks).toEqual(bank.keys);
    expect(readJournal().open).toHaveLength(1);
    expect(publish.mock.calls.every(([, decision]) => !decision)).toBe(true);
    bank.check = 'answer';
    await transact('id-Robin', publish);
    expect(readJournal().open).toHaveLength(0);
    expect(publish).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({
      receipt: expect.objectContaining({ amount: 40 }),
    }));
    expect(bank.keys).toHaveLength(1);
  }, 20_000
);

test('two tabs with fresh forms serialize even when the first reply is a late 429', async () => {
  const bank = openBank();
  await openApp(bank, '/transfer');
  const first = await import('../services/unansweredTransactions');
  const { default: api } = await import('../services/api');
  vi.resetModules();
  const second = await import('../services/unansweredTransactions');
  (await import('../services/api')).default.defaults.adapter = api.defaults.adapter;
  bank.next = { status: 429 };
  bank.check = 'down';
  let release!: () => void;
  bank.hold = new Promise((resolve) => { release = resolve; });
  const a = first.transact('id-Robin', vi.fn(), form);
  const b = second.transact('id-Robin', vi.fn(), form);
  await vi.waitFor(() => expect(bank.keys).toHaveLength(1));
  expect(bank.checks).toHaveLength(0);
  release();
  await Promise.all([a, b]);
  expect(second.readJournal().open[0].key).toBe(bank.keys[0]);
  bank.check = 'answer';
  await second.transact('id-Robin', vi.fn());
  // An old confirmation queued across that decision must not become a fresh request.
  await first.transact('id-Robin', vi.fn(), form);
  expect(bank.keys).toHaveLength(1);
  expect(bank.made('Robin')).toBe(1);
  expect(first.readJournal().open).toEqual([]);
});

test('a new action can only check an unresolved one, even if the action is different', async () => {
  const bank = openBank();
  await openApp(bank, '/transfer');
  const { transact, readJournal } = await import('../services/unansweredTransactions');
  bank.next = bank.check = 'down';
  await transact('id-Robin', vi.fn(), form);
  const deposit = { action: 'deposit' as const, data: { accountId: CHECKING, amount: 19 } };
  await transact('id-Robin', vi.fn(), { request: deposit, revision: '' });
  expect(bank.keys).toHaveLength(1);
  expect(readJournal().open[0].action).toBe('transfer');
  bank.check = 'answer';
  await transact('id-Robin', vi.fn(), { request: deposit, revision: '' });
  expect(bank.keys).toHaveLength(1);
  expect(readJournal().open).toEqual([]);
});

test('a payment withdrawn while it waits is never saved or sent', async () => {
  const bank = openBank();
  await openApp(bank, '/transfer');
  const { transact, readJournal, withdrawWaiting } = await import('../services/unansweredTransactions');
  const waiting = transact('id-Robin', vi.fn(), form);
  withdrawWaiting();
  await waiting;
  expect(bank.keys).toHaveLength(0);
  expect(readJournal().open).toEqual([]);
});

test('storage failure prevents any payment from leaving the browser', async () => {
  const bank = openBank();
  await openApp(bank, '/transfer');
  const { transact } = await import('../services/unansweredTransactions');
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Storage full'); });
  await expect(transact('id-Robin', vi.fn(), form)).rejects.toThrow('Storage full');
  expect(bank.keys).toHaveLength(0);
});

test('a reply after another person signs in cannot clear the first person’s request', async () => {
  const bank = openBank();
  await openApp(bank, '/transfer');
  const { transact, readJournal } = await import('../services/unansweredTransactions');
  let release!: () => void;
  bank.hold = new Promise((resolve) => { release = resolve; });
  const sending = transact('id-Robin', vi.fn(), form);
  await vi.waitFor(() => expect(bank.made('Robin')).toBe(1));
  localStorage.setItem('accessToken', 'Sam');
  localStorage.setItem('sessionUser', 'id-Sam');
  release();
  await sending;
  await transact('id-Robin', vi.fn());
  await transact('id-Robin', vi.fn(), form);
  expect(bank.checks).toEqual([]);
  expect(bank.keys).toHaveLength(1);
  expect(readJournal().open[0].userId).toBe('id-Robin');
  expect(bank.made('Sam')).toBe(0);
  localStorage.setItem('accessToken', 'Robin');
  localStorage.setItem('sessionUser', 'id-Robin');
  await transact('id-Robin', vi.fn());
  expect(readJournal().open).toEqual([]);
  expect(bank.checks).toEqual(bank.keys);
});
