import type { Transaction } from '../types';

// A successful response is authoritative, even if the account was later
// closed. Only add a count and balances when both ledger legs can prove them.
export function matchTransfer(receipt: Transaction, entries: Transaction[]) {
  if (!receipt.referenceNumber?.endsWith('-OUT') || !receipt.recipientAccountId) return;
  const ref = receipt.referenceNumber.slice(0, -4);
  const matched = entries.filter(row => row.referenceNumber === ref + '-OUT' || row.referenceNumber === ref + '-IN');
  if (matched.length !== 2 || matched.some(row => row.status !== 'COMPLETED' || row.amount !== receipt.amount ||
      row.currency !== receipt.currency || !Number.isFinite(row.balanceAfter))) return;
  const debit = matched.find(row => row.id === receipt.id && row.transactionType === 'TRANSFER_OUT' &&
    row.referenceNumber === receipt.referenceNumber && row.accountId === receipt.accountId &&
    row.recipientAccountId === receipt.recipientAccountId);
  const credit = matched.find(row => row.id !== receipt.id && row.transactionType === 'TRANSFER_IN' &&
    row.referenceNumber === ref + '-IN' && row.accountId === receipt.recipientAccountId &&
    row.recipientAccountId === receipt.accountId);
  if (!debit || !credit) return;
  return [debit, credit].map((row, i) => {
    const after = row.balanceAfter!;
    const delta = (i ? 1 : -1) * Math.round(row.amount * 100);
    return { row, before: (Math.round(after * 100) - delta) / 100, after };
  });
}
