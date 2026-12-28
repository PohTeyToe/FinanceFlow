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
const shortDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });
export const dayLabel = (date: string) => shortDate.format(new Date(date + 'T12:00:00'));

export type Tide = { date: string; balance: number; event?: 'Payday' | 'Rent' }[];

export function history(accounts: Account[], entries: Transaction[], now: Date, zone?: string): Tide {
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
    let net = 0;
    let largest: Transaction | undefined;
    for (const row of ledger.get(date) ?? []) {
      if (!largest || row.amount > largest.amount) largest = row;
      const delta = (isIncoming(row) ? 1 : -1) * cents(row.amount);
      net += delta;
      balances.set(row.accountId, balances.get(row.accountId)! - delta);
    }
    const close: Tide[number] = { date, balance: balance / 100 };
    // Only name a jump when its largest entry and net direction agree.
    if (net > 0 && largest?.transactionType === 'DEPOSIT' && /^payroll\b/i.test(largest.description ?? '')) close.event = 'Payday';
    if (net < 0 && largest?.transactionType === 'WITHDRAWAL' && /^rent\b/i.test(largest.description ?? '')) close.event = 'Rent';
    return close;
  }).reverse();
}

// Give the largest daily changes room to read. Nearby changes share one stop.
export function restDays(tide: Tide) {
  const changes = tide.map(({ balance }, i) => i ? cents(balance) - cents(tide[i - 1].balance) : 0);
  const ranked = changes.map((change, i) => ({ i, size: Math.abs(change) }))
    .filter(({ i, size }) => size && i < tide.length - 1)
    .sort((a, b) => b.size - a.size);
  const stops: number[] = [];
  for (const { i } of ranked) {
    if (stops.every(day => Math.abs(day - i) >= 10)) stops.push(i);
    if (stops.length === 3) break;
  }
  return stops.sort((a, b) => a - b);
}

export const duration = 10_500;
const today = 1300, start = 800, home = 1300, rest = 1150;
/** The film of the tide: it opens on today, runs back through the days, and comes home again. */
export function playbackDay(elapsed: number, stops: number[]) {
  const last = days - 1;
  let time = elapsed - today;
  if (time < 0 || elapsed >= duration) return last;
  const step = (duration - today - start - home - rest * stops.length) / last;
  for (const i of [...stops].reverse()) {
    if (time < (last - i) * step) break;
    if (time < (last - i) * step + rest) return i;
    time -= rest;
  }
  if (time < last * step) return Math.max(0, last - Math.floor(time / step));
  const u = Math.min(1, Math.max(0, time - last * step - start) / home);
  return Math.round(last * u * u * (3 - 2 * u));
}
/** The day an entry shows on this device. */
export const localDay = (value: string) => calendar()(new Date(value));

export const position = (index: number) => 100 * index / (days - 1);

export function scale(tide: Tide) {
  const values = tide.map(d => d.balance);
  const high = values.indexOf(Math.max(...values));
  const low = values.indexOf(Math.min(...values));
  const floor = Math.min(0, values[low]);
  const ceiling = Math.max(0, values[high]);
  const span = ceiling - floor || 1;
  const height = (balance: number) => 100 * (balance - floor) / span;
  return { height, low, high };
}
