import type { Transaction } from '../types';

const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
export const money = (value: number) => dollars.format(value);

const month = new Intl.DateTimeFormat('en-US', { month: 'short' });
const monthYear = new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric' });
const day = new Intl.DateTimeFormat('en-US', { month: 'short', day: '2-digit', year: 'numeric' });
const time = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' });

// Named display formats use the viewer's calendar and local clock.
export function format(date: Date, pattern: 'MMM' | 'MMM yyyy' | 'MMM dd, yyyy • h:mm a') {
  switch (pattern) {
    case 'MMM': return month.format(date);
    case 'MMM yyyy': return monthYear.format(date);
    case 'MMM dd, yyyy • h:mm a': return day.format(date) + ' • ' + time.format(date);
  }
}
export const monthLabel = (key: string, year = false) =>
  format(new Date(key + '-01T12:00:00'), year ? 'MMM yyyy' : 'MMM');

export const isIncoming = (entry: Transaction) => ['TRANSFER_IN', 'DEPOSIT'].includes(entry.transactionType);
export function signedAmount(entry: Transaction) {
  const currency = entry.currency && entry.currency !== 'USD'
    ? new Intl.NumberFormat('en-US', { style: 'currency', currency: entry.currency }) : dollars;
  return (isIncoming(entry) ? '+' : '-') + currency.format(Math.abs(entry.amount));
}
export const description = (entry: Transaction) => entry.description || ({
  DEPOSIT: 'Deposit', WITHDRAWAL: 'Withdrawal', TRANSFER_IN: 'Transfer in', TRANSFER_OUT: 'Transfer out',
})[entry.transactionType];
