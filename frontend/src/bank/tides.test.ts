import { expect, test } from 'vitest';
import { history, position, scale } from './tides';
import { AccountType, TransactionStatus, TransactionType, type Transaction } from '../types';

const now = new Date('2026-12-27T20:00:00Z');
const a = { id: '1', accountNumber: 'A', accountName: 'A', accountType: AccountType.CHECKING, balance: 33.01 };
const b = { ...a, id: '2', balance: 56.99 };
const row: Transaction = { id: '1', accountId: '1', amount: 12.99, transactionType: TransactionType.TRANSFER_OUT,
  createdAt: now.toISOString(), status: TransactionStatus.COMPLETED, currency: 'USD', referenceNumber: 'T', updatedAt: '' };
const entries = [row, { ...row, id: '2', transactionType: TransactionType.TRANSFER_IN, accountId: '2' },
  { ...row, id: '3', status: TransactionStatus.FAILED },
  { ...row, id: '4', transactionType: TransactionType.DEPOSIT, amount: 0.01, createdAt: '2026-12-26T23:59:59Z' }];

test('90 evenly spaced UTC closes ignore failures and cancel internal movements only in the total', () => {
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

test.each([0, 0.02, 1, 370, 8044.54, 16126.51, 20250, 1_000_000, -1267.28])(
  'the bed, waterline and every gauge mark use a single linear scale for %s', balance => {
    const { height, ticks } = scale([{ date: '', balance }, { date: '', balance: 16126.51 }]);
    const pxPerDollar = 174 / Math.max(Math.abs(balance), 16126.51);
    expect(height(0)).toBe(0);
    for (const value of [balance, ...ticks]) {
      expect(height(value) * 174 / 100).toBeCloseTo(Math.abs(value) * pxPerDollar, 8);
    }
  }
);
