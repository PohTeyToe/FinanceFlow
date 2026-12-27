import type { Account, Transaction } from '../types';
import accountService from '../services/accountService';
import transactionService from '../services/transactionService';

function unchanged(before: Account[], after: Account[]) {
  const byId = new Map(after.map(a => [a.id, a]));
  return before.length === after.length && before.every(a => byId.get(a.id)?.balance === a.balance);
}

// The API has separate reads. Bracket the complete ledger with balances and
// reject a shifting page boundary, so a retry always starts from scratch.
export async function snapshot(startDate: string) {
  const before = await accountService.getAccounts();
  const entries = await completeLedger(startDate);
  const accounts = await accountService.getAccounts();
  if (!unchanged(before, accounts)) throw new Error('Balances changed during refresh');
  return { accounts, entries };
}

export async function completeLedger(startDate: string, endDate?: string) {
  const entries: Transaction[] = [];
  const ids = new Set<string>();
  let count: number | undefined;
  for (let page = 0; ; page++) {
    const result = await transactionService.getTransactions({ startDate, endDate, page, size: 200 });
    count ??= result.totalElements;
    if (count !== result.totalElements) throw new Error('History changed during refresh');
    for (const row of result.content) {
      if (ids.has(row.id)) throw new Error('History changed between pages');
      ids.add(row.id);
      entries.push(row);
    }
    if (result.last || !result.totalPages || page + 1 >= result.totalPages) break;
  }
  if (entries.length !== count) throw new Error('History incomplete');
  return entries;
}
