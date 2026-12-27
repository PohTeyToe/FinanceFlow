import axios from 'axios';
import { beforeEach, expect, test } from 'vitest';
import { adapter, install } from './bank';
import { armLoss } from './loss';

// The payment workflow runs this same contract against its disposable gateway.
const gateway = import.meta.env.VITE_CONTRACT_API;
const demo = axios.create({ adapter });
let token = '';
async function request(path: string, data?: object, key?: string) {
  const headers = { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }),
    ...(key && { 'Idempotency-Key': key }) };
  const method = data ? 'post' : 'get';
  if (gateway) {
    const reply = await fetch(gateway + path, { method, headers, body: JSON.stringify(data) });
    return { status: reply.status, data: await reply.json() };
  }
  try {
    const reply = await demo.request({ url: path, method, data, headers });
    return { status: reply.status, data: reply.data };
  } catch (error) {
    if (!axios.isAxiosError(error) || !error.response) throw error;
    return { status: error.response.status, data: error.response.data };
  }
}

let accountId: string;
let toAccountId: string;
beforeEach(async () => {
  if (!gateway) { localStorage.clear(); await install(); }
  token = '';
  const auth = await request('/auth/register', { firstName: 'Alex', lastName: 'Example',
    email: crypto.randomUUID() + '@example.com', password: 'password123' });
  expect(auth.status).toBe(201);
  token = auth.data.accessToken;
  accountId = (await request('/accounts', { accountName: 'Everyday', accountType: 'CHECKING', initialDeposit: 100 })).data.id;
  toAccountId = (await request('/accounts', { accountName: 'Rain', accountType: 'SAVINGS', initialDeposit: 0 })).data.id;
}, 20000);

test.each([['deposit', 'DEPOSIT', 140], ['withdraw', 'WITHDRAWAL', 60], ['transfer', 'TRANSFER_OUT', 60]])(
  '%s posts once, settles and replays the original receipt, and rejects a changed amount',
  async (action, transactionType, balanceAfter) => {
    const key = crypto.randomUUID();
    const path = '/transactions/' + action;
    const transfer = action === 'transfer';
    const body = { ...(transfer ? { fromAccountId: accountId, toAccountId } : { accountId }), amount: 40 };
    const first = await request(path, body, key);
    expect(first).toMatchObject({ status: 201, data: { accountId, transactionType, amount: 40,
      status: 'COMPLETED', balanceAfter, currency: 'USD' } });
    const check = { action, accountId, ...(transfer && { toAccountId }), amount: 40 };
    expect(await request('/transactions/settle', check, key)).toEqual(first);
    expect(await request(path, { ...body, description: 'edited note' }, key)).toEqual(first);
    const conflict = await request(path, { ...body, amount: 41 }, key);
    expect(conflict.status).toBe(409);
    expect(conflict.data.outcome).toBeUndefined();
    expect((await request('/accounts/' + accountId)).data.balance).toBe(balanceAfter);
    expect((await request('/accounts/' + toAccountId)).data.balance).toBe(transfer ? 40 : 0);
    expect((await request('/transactions')).data.totalElements).toBe(transfer ? 2 : 1);
  }, 20000
);

test('settle first, insufficient funds and missing accounts return durable refusals', async () => {
  for (const [id, amount, status, message] of [
    [accountId, 10, 400, 'Cancelled before it was made'],
    [accountId, 110, 400, 'Insufficient funds'],
    [crypto.randomUUID(), 10, 404, 'Account not found'],
  ] as const) {
    const key = crypto.randomUUID();
    const body = { accountId: id, amount };
    const check = { ...body, action: 'withdraw' };
    if (message.startsWith('Cancelled')) await request('/transactions/settle', check, key);
    const reply = await request('/transactions/withdraw', body, key);
    expect(reply).toMatchObject({ status, data: { outcome: 'REFUSED', message: expect.stringContaining(message) } });
    expect(await request('/transactions/settle', check, key)).toEqual(reply);
  }
  for (const body of [{ accountId, amount: 0.001 }, { accountId: 'invalid', amount: 10 }]) {
    const invalid = await request('/transactions/deposit', body, crypto.randomUUID());
    expect(invalid.status).toBe(400);
    expect(invalid.data.outcome).toBeUndefined();
  }
  expect((await request('/transactions')).data.totalElements).toBe(0);
}, 20000);

test.skipIf(!!gateway)('a lost reply and missed automatic check leave one transfer for Check now', async () => {
  const key = crypto.randomUUID();
  armLoss(true);
  await expect(request('/transactions/transfer', { fromAccountId: accountId, toAccountId, amount: 40 }, key)).rejects.toThrow();
  const check = { action: 'transfer', accountId, toAccountId, amount: 40 };
  await expect(request('/transactions/settle', check, key)).rejects.toThrow();
  expect(await request('/transactions/settle', check, key)).toMatchObject({ status: 201, data: { balanceAfter: 60 } });
  expect((await request('/transactions')).data.totalElements).toBe(2);
});

test('account UUID case does not change the movement, receipt or opening instant', async () => {
  const upper = accountId.toUpperCase();
  const key = crypto.randomUUID();
  const accounts = (await request('/accounts')).data;
  const summary = accounts.find((item: { id: string }) => item.id === accountId);
  expect(Date.parse(summary.createdAt)).toBeGreaterThan(0);
  const first = await request('/transactions/transfer', {
    fromAccountId: upper, toAccountId: toAccountId.toUpperCase(), amount: 5,
  }, key);
  expect(first).toMatchObject({ status: 201, data: { accountId, recipientAccountId: toAccountId, balanceAfter: 95 } });
  expect(await request('/transactions/settle', { action: 'transfer', accountId, toAccountId, amount: 5 }, key)).toEqual(first);
  expect((await request('/accounts/' + upper)).data.balance).toBe(95);
  expect((await request('/transactions?accountId=' + upper)).data.totalElements).toBe(1);
}, 20000);
