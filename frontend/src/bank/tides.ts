import type { Account, Transaction } from '../types';
import { isIncoming } from './format';

export const days = 90;
const day = 86400000;
export const isoDay = (now: Date, offset = 0) => new Date(now.getTime() + day * offset).toISOString().slice(0, 10);
const cents = (n: number) => Math.round(n * 100);

// UTC closing balances, from the open accounts and their complete ledger. The two
// legs of an internal transfer cancel in the total. An opening deposit belongs
// to the account from its creation date, even without a separate ledger entry.
export function history(accounts: Account[], entries: Transaction[], now: Date) {
  const balances = new Map(accounts.map(a => [a.id, cents(a.balance)]));
  const ledger = new Map<string, Transaction[]>();
  for (const row of entries) {
    if (!balances.has(row.accountId) || row.status !== 'COMPLETED') continue;
    const date = isoDay(new Date(row.createdAt));
    if (!ledger.has(date)) ledger.set(date, []);
    ledger.get(date)!.push(row);
  }
  return Array.from({ length: days }, (_, i) => {
    const date = isoDay(now, -i);
    let balance = 0;
    for (const account of accounts) {
      if (!account.createdAt || account.createdAt.slice(0, 10) <= date) balance += balances.get(account.id)!;
    }
    for (const row of ledger.get(date) ?? []) {
      balances.set(row.accountId, balances.get(row.accountId)! - (isIncoming(row) ? 1 : -1) * cents(row.amount));
    }
    return { date, balance: balance / 100 };
  }).reverse();
}

export type Tide = ReturnType<typeof history>;

export const position = (index: number) => 100 * index / (days - 1);
export function scale(tide: Tide) {
  const values = tide.map(d => d.balance);
  const high = values.indexOf(Math.max(...values));
  const low = values.indexOf(Math.min(...values));
  const peak = Math.max(1, Math.abs(values[low]), Math.abs(values[high]));
  const power = 10 ** Math.floor(Math.log10(peak / 3));
  const interval = [1, 2, 2.5, 5, 10].map(n => n * power).find(n => n >= peak / 4)!;
  const ticks = Array.from({ length: Math.floor(peak / interval) + 1 }, (_, i) => i * interval);
  // One coordinate system, measured up from the $0 bed. Negative figures use
  // a labelled debt gauge with the same scale and reversed signs.
  const height = (balance: number) => 100 * Math.abs(balance) / peak;
  return { ticks, height, low, high, peak };
}
