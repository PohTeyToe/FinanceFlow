import type { Account, Transaction } from '../types';
import { isIncoming } from './format';

export const days = 90;
const cents = (n: number) => Math.round(n * 100);
function calendar(timeZone?: string) {
  const date = new Intl.DateTimeFormat('en', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone });
  return (value: Date) => {
    const parts = Object.fromEntries(date.formatToParts(value).map(part => [part.type, part.value]));
    return [parts.year, parts.month, parts.day].join('-');
  };
}

// Only the calendar label is offset. A local day needn't last 24 hours.
function shift(date: string, offset: number) {
  const d = new Date(date);
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
}

// The bank's date filter uses UTC. Include the preceding day to cover local
// midnight in time zones east of Greenwich. There is no upper request bound.
export const startDate = (now: Date, zone?: string) => shift(calendar(zone)(now), -days);
export const dayLabel = (date: string) => new Date(date + 'T12:00:00').toLocaleDateString('en-US', {
  month: 'short', day: 'numeric',
});

export function history(accounts: Account[], entries: Transaction[], now: Date, zone?: string) {
  const day = calendar(zone);
  const today = day(now);
  const balances = new Map(accounts.map(a => [a.id, cents(a.balance)]));
  const opened = new Map(accounts.map(a => [a.id, a.createdAt ? day(new Date(a.createdAt)) : '']));
  const ledger = new Map<string, Transaction[]>();
  const seen = new Set<string>();
  for (const row of entries) {
    if (!balances.has(row.accountId) || row.status !== 'COMPLETED' || seen.has(row.id)) continue;
    seen.add(row.id);
    const date = day(new Date(row.createdAt));
    if (!ledger.has(date)) ledger.set(date, []);
    ledger.get(date)!.push(row);
  }
  return Array.from({ length: days }, (_, i) => {
    const date = shift(today, -i);
    let balance = 0;
    for (const account of accounts) {
      if (opened.get(account.id)! <= date) balance += balances.get(account.id)!;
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
  const floor = Math.min(0, values[low]);
  const ceiling = Math.max(0, values[high]);
  const span = ceiling - floor || 1;
  const power = 10 ** Math.floor(Math.log10(span / 3));
  const interval = Math.max(.01, [1, 2, 2.5, 5, 10].map(n => n * power).find(n => n >= span / 4)!);
  const ticks: number[] = [];
  for (let i = Math.ceil(floor / interval); i <= Math.floor(ceiling / interval); i++) {
    ticks.push(Math.round(i * interval * 100) / 100);
  }
  const height = (balance: number) => 100 * (balance - floor) / span;
  return { ticks, height, low, high };
}
