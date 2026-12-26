import { afterEach, expect, test } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import TransactionList from './TransactionList';
import { TransactionStatus, TransactionType, type Transaction } from '../../types';
import { CHECKING } from '../../test/server';

afterEach(cleanup);

test.each([
  ['DEPOSIT', '+$3,500.00'],
  ['TRANSFER_IN', '+$3,500.00'],
  ['WITHDRAWAL', '-$3,500.00'],
  ['TRANSFER_OUT', '-$3,500.00'],
] as const)('%s shows the right sign', (type, shown) => {
  const transaction: Transaction = {
    id: '1',
    accountId: CHECKING,
    transactionType: TransactionType[type],
    amount: 3500,
    currency: 'USD',
    status: TransactionStatus.COMPLETED,
    referenceNumber: 'REF-1',
    createdAt: '2026-11-26T00:59:19Z',
    updatedAt: '2026-11-26T00:59:19Z',
  };
  render(<TransactionList transactions={[transaction]} />);
  expect(screen.getByText(shown)).toBeTruthy();
});
