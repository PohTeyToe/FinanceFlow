import { afterEach, beforeEach, expect, test } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { AuthProvider } from '../context/AuthContext';
import Transfer from './Transfer';
import { accounts, CHECKING, Providers, SAVINGS, serve } from '../test/server';

beforeEach(() => localStorage.setItem('accessToken', 'a'));

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const button = (name: string) => screen.getByRole('button', { name });

async function pick(user: UserEvent, label: string, option: RegExp) {
  await user.click(screen.getByRole('combobox', { name: label }));
  await user.click(await screen.findByRole('option', { name: option }));
}

async function fillIn(user: UserEvent, amount: string) {
  await pick(user, 'From Account', /Primary Checking/);
  await pick(user, 'To Account', /Emergency Fund/);
  await user.click(button('Continue'));
  await user.type(screen.getByRole('spinbutton', { name: 'Amount' }), amount);
  await user.click(button('Continue'));
}

function serveTransfers(...answers: Array<{ status: number; data?: unknown } | 'down' | 'timeout'>) {
  const requests = serve((method, path) => {
    if (method === 'POST') return answers.shift()!;
    return { status: 200, data: path === '/auth/me' ? { id: 'robin' } : accounts };
  });
  return () =>
    requests
      .filter((r) => r.method === 'post')
      .map((r) => ({ url: r.url, key: r.headers.get('Idempotency-Key'), body: JSON.parse(r.data) }));
}

test('moves money between two of the accounts the API lists', async () => {
  const user = userEvent.setup();
  const sent = serveTransfers({ status: 201, data: {} });
  render(<AuthProvider><Transfer /></AuthProvider>, { wrapper: Providers });

  await fillIn(user, '25.50');
  await user.click(button('Confirm Transfer'));

  await screen.findByText('Transfer Successful!');
  expect(sent()).toEqual([
    {
      url: '/transactions/transfer',
      key: expect.stringMatching(/^[0-9a-f]{32}$/),
      body: { fromAccountId: CHECKING, toAccountId: SAVINGS, amount: 25.5, description: '' },
    },
  ]);
}, 20_000);

test('keeps the key when the same form is sent again, and only then', async () => {
  const user = userEvent.setup();
  const sent = serveTransfers('timeout', 'down', { status: 503 }, { status: 201, data: {} }, { status: 201, data: {} });
  render(<AuthProvider><Transfer /></AuthProvider>, { wrapper: Providers });

  await fillIn(user, '40');
  await user.click(button('Confirm Transfer'));
  await screen.findByText(/won't be made twice/);
  await user.click(button('Confirm Transfer'));
  await screen.findByText(/won't be made twice/);

  // A different amount is a different transfer
  await user.click(button('Back'));
  const amount = screen.getByRole('spinbutton', { name: 'Amount' });
  await user.clear(amount);
  await user.type(amount, '41');
  await user.click(button('Continue'));
  await user.click(button('Confirm Transfer'));
  await screen.findByText(/won't be made twice/);
  await user.click(button('Confirm Transfer'));
  await screen.findByText('Transfer Successful!');

  // So is a second transfer with the same details, once the first is done
  await user.click(button('Make Another Transfer'));
  await fillIn(user, '41');
  await user.click(button('Confirm Transfer'));
  await screen.findByText('Transfer Successful!');

  const keys = sent().map((r) => r.key);
  expect(keys).toHaveLength(5);
  expect(keys[1]).toBe(keys[0]);
  expect(keys[3]).toBe(keys[2]);
  expect(new Set(keys).size).toBe(3);
}, 30_000);

test('says when the bank refused, without inviting a retry', async () => {
  const user = userEvent.setup();
  serveTransfers({ status: 400, data: { message: `Insufficient funds in account ${CHECKING}. Requested: 25.00` } });
  render(<AuthProvider><Transfer /></AuthProvider>, { wrapper: Providers });

  await fillIn(user, '25');
  await user.click(button('Confirm Transfer'));

  await screen.findByText("The transfer wasn't made: there isn't enough money in that account.");
}, 20_000);
