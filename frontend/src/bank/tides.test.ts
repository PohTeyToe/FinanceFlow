import { expect, test } from 'vitest';
import { history, position, scale, startDate } from './tides';
import { AccountType, TransactionStatus, TransactionType, type Transaction } from '../types';

const now = new Date('2026-12-27T20:00:00Z');
const a = { id: '1', accountNumber: 'A', accountName: 'A', accountType: AccountType.CHECKING, balance: 33.01 };
const b = { ...a, id: '2', balance: 56.99 };
const row: Transaction = { id: '1', accountId: '1', amount: 12.99, transactionType: TransactionType.TRANSFER_OUT,
  createdAt: now.toISOString(), status: TransactionStatus.COMPLETED, currency: 'USD', referenceNumber: 'T', updatedAt: '' };
const entries = [row, { ...row, id: '2', transactionType: TransactionType.TRANSFER_IN, accountId: '2' },
  { ...row, id: '3', status: TransactionStatus.FAILED },
  { ...row, id: '4', transactionType: TransactionType.DEPOSIT, amount: 0.01, createdAt: '2026-12-26T23:59:59Z' }];

test('90 evenly spaced closes ignore failures and cancel internal movements only in the total', () => {
  const all = history([a, b], entries, now);
  expect(all).toHaveLength(90);
  expect(all[0].date).toBe('2026-09-29');
  expect(all.slice(-3).map(d => d.balance)).toEqual([89.99, 90, 90]);
  expect(history([a], entries, now).slice(-3).map(d => d.balance)).toEqual([45.99, 46, 33.01]);
  expect(history([{ ...b, createdAt: now.toISOString() }], [], now)[88].balance).toBe(0);
  expect(position(0)).toBe(0);
  expect(position(89)).toBe(100);
  for (let i = 1; i < 90; i++) expect(position(i) - position(i - 1)).toBeCloseTo(100 / 89, 10);
});

test.each([
  ['America/Toronto', '2026-12-27', '2026-09-28', 46],
  ['Asia/Tokyo', '2026-12-28', '2026-09-29', 33.01],
] as const)('local days in %s cover the preceding UTC date', (zone, today, start, yesterday) => {
  // The same UTC instant is Sunday evening in Toronto and Monday morning in Tokyo.
  const late = { ...row, createdAt: '2026-12-27T04:00:00Z' };
  const closes = history([a], [late, late], now, zone);
  expect(closes[89].date).toBe(today);
  expect(startDate(now, zone)).toBe(start);
  expect(closes[88].balance).toBe(33.01);
  expect(history([a], [{ ...late, createdAt: '2026-12-27T14:30:00Z' }], now, zone)[88].balance).toBe(yesterday);
});

test('an opening deposit appears on the local opening day, including across a clock change', () => {
  const account = { ...a, createdAt: '2026-03-08T04:30:00Z' };
  const closes = history([account], [], new Date('2026-03-09T08:00:00Z'), 'America/Toronto');
  expect(closes.slice(-4).map(d => [d.date, d.balance])).toEqual([
    ['2026-03-06', 0], ['2026-03-07', 33.01], ['2026-03-08', 33.01], ['2026-03-09', 33.01],
  ]);
});

test.each([[0, 0], [0, .02], [0, 1], [0, 370], [8044.54, 16126.51], [0, 1_000_000], [-1267.28, -500], [-301.22, 600]])(
  'the water, trace and marks use one signed scale from %s to %s', (low, high) => {
    const { height, ticks } = scale([{ date: '', balance: low }, { date: '', balance: high }]);
    const floor = Math.min(0, low);
    const ceiling = Math.max(0, high);
    expect(ticks).toContain(0);
    expect(height(low)).toBeLessThanOrEqual(height(high));
    if (high < 0) expect(height(0)).toBeCloseTo(100);
    for (const value of [low, high, ...ticks]) {
      expect(height(value)).toBeCloseTo((value - floor) * 100 / (ceiling - floor || 1), 8);
    }
  }
);
