import { expect, test } from 'vitest';
import { matchTransfer } from './receipt';
import { TransactionStatus, TransactionType } from '../types';

const debit = { id: '1', accountId: 'a', recipientAccountId: 'b', amount: 40, balanceAfter: 9937.83,
  transactionType: TransactionType.TRANSFER_OUT, status: TransactionStatus.COMPLETED,
  currency: 'USD', referenceNumber: 'AB-OUT', createdAt: '', updatedAt: '' };
const credit = { ...debit, id: '2', transactionType: TransactionType.TRANSFER_IN, referenceNumber: 'AB-IN',
  accountId: 'b', recipientAccountId: 'a', balanceAfter: 7455.96 };

test('the receipt counts a single reciprocal pair and uses its posted balances', () => {
  const entries = [credit, { ...debit, referenceNumber: 'XY-OUT' }, debit];
  expect(matchTransfer(debit, entries)).toEqual([
    { row: debit, before: 9977.83, after: 9937.83 }, { row: credit, before: 7415.96, after: 7455.96 },
  ]);
  expect(matchTransfer(debit, [debit])).toBeUndefined();
  expect(matchTransfer(debit, [debit, credit, credit])).toBeUndefined();
  expect(matchTransfer(debit, [debit, { ...credit, accountId: 'c' }])).toBeUndefined();
  expect(matchTransfer(debit, [debit, { ...credit, balanceAfter: undefined }])).toBeUndefined();
});
