import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { changeBank, openBank } from './store';
import { demoStatus } from './status';
import { storage, ownerKey } from '../services/storageKeys';
import seed from './seed.json';
import { analytics } from './reports';
import { move } from './ledger';

const key = 'harbour.bank.v2';
const sample = () => changeBank(false, people => people[seed.user.id]);

beforeEach(() => {
  Object.defineProperty(navigator, 'locks', {
    configurable: true,
    value: { request: (_: string, work: () => Promise<void>) => work() },
  });
  localStorage.clear();
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-27T17:00:00Z'));
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

test.each(['invalid', '{}', '[]', '{"people":null}', '{"people":{"bad":{}}}'])('damaged saved bank %s gets a new session', async raw => {
  localStorage.setItem(key, raw);
  await openBank();
  expect(demoStatus.notice).toContain('fresh');
  expect((await sample()).accounts).toHaveLength(3);
  expect(storage().getItem(ownerKey)).toBe(seed.user.id);
});

test('a broken transaction inside a current bank is detected', async () => {
  await openBank();
  const saved = JSON.parse(localStorage.getItem(key)!);
  saved.people[seed.user.id].transactions[0].amount = 'money';
  localStorage.setItem(key, JSON.stringify(saved));
  await openBank();
  expect(demoStatus.notice).toContain('fresh');
});

test('an older schema is retired and explained once', async () => {
  localStorage.setItem('harbour.bank.v1', '{}');
  await openBank();
  expect(demoStatus.notice).toContain('fresh');
  await openBank();
  expect(demoStatus.notice).toBe('');
});

test('an invalid currency cannot reach the currency formatter', async () => {
  await openBank();
  const saved = JSON.parse(localStorage.getItem(key)!);
  saved.people[seed.user.id].transactions[0].currency = 'broken';
  localStorage.setItem(key, JSON.stringify(saved));
  await openBank();
  expect(demoStatus.notice).toContain('fresh');
});

test('blocked storage gives the visitor a working temporary bank', async () => {
  vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => { throw new Error('Blocked'); });
  await openBank();
  expect(demoStatus.notice).toContain('Storage is unavailable');
  expect((await sample()).transactions.length).toBeGreaterThan(1);
  expect(storage().getItem(ownerKey)).toBe(seed.user.id);
});

test.each([
  '2026-12-27T17:00:00Z', '2027-01-01T01:30:00Z', '2027-01-01T00:00:15Z', '2027-01-02T09:00:00Z', '2027-03-01T12:00:00Z',
])('the summary holds at %s, on either side of a month', async now => {
  vi.setSystemTime(new Date(now));
  await openBank();
  const summary = analytics(await sample(), 'summary', new URLSearchParams());
  expect(summary).toMatchObject({ thisMonthIncome: 5708.12, thisMonthSpending: 3191.25, comparedToLastMonth: 0 });
  expect(summary.topSpendingCategory).toBe('Bills & Utilities');
});

test('an untouched ledger follows today but a changed one is preserved', async () => {
  await openBank();
  vi.setSystemTime(new Date('2027-02-18T06:45:00Z'));
  await openBank();
  const date = (await sample()).transactions[0].createdAt;
  expect(date.slice(0, 10)).toBe('2027-02-18');
  await changeBank(true, people => { people[seed.user.id].accounts[0].accountName = 'Mine'; });
  vi.setSystemTime(new Date('2027-04-10T09:00:00Z'));
  await openBank();
  expect((await sample()).transactions[0].createdAt).toBe(date);
  expect((await sample()).accounts[0].accountName).toBe('Mine');
  expect(demoStatus.canRefresh).toBe(true);
});

test('resetting another tab invalidates pending writes and stale sessions', async () => {
  await openBank();
  const before = localStorage.getItem(key);
  localStorage.setItem('harbour.generation', 'new-bank');
  storage().setItem(ownerKey, 'old');
  expect(storage().getItem(ownerKey)).toBeNull();
  expect(() => changeBank(false, () => null)).toThrow('reset');
  expect(localStorage.getItem(key)).toEqual(before);
});

test('an internal transfer stays internal after closing the source', async () => {
  await openBank();
  const person = await sample();
  const [from, to] = person.accounts;
  person.transactions = [];
  move(person, 'transfer', { fromAccountId: from.id, toAccountId: to.id, amount: from.balance }, 'close');
  person.closed.push(from.id);
  person.accounts.shift();
  expect(analytics(person, 'summary', new URLSearchParams())).toMatchObject({ thisMonthIncome: 0, thisMonthSpending: 0 });
});
