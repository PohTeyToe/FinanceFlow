import type { Transaction } from '../types';

const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
export const money = (value: number) => dollars.format(value);
export const day = (entry: Transaction) => new Date(entry.createdAt).toLocaleDateString('en-US', {
  month: 'short', day: 'numeric',
});
export const isIncoming = (entry: Transaction) => ['TRANSFER_IN', 'DEPOSIT'].includes(entry.transactionType);
export const signedAmount = (entry: Transaction) => (isIncoming(entry) ? '+' : '−') + money(entry.amount);
export const description = (entry: Transaction) => entry.description || ({
  DEPOSIT: 'Deposit', WITHDRAWAL: 'Withdrawal', TRANSFER_IN: 'Transfer in', TRANSFER_OUT: 'Transfer out',
})[entry.transactionType];
