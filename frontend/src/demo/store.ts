import { AccountType, TransactionStatus, TransactionType, type Account, type User } from '../types';
import { accessKey, refreshKey, ownerKey, journalKey, bindSessionStore, type SessionStore } from '../services/storageKeys';
import { exclusive } from '../services/unansweredTransactions';
import type { Books } from './ledger';
import { demoStatus } from './status';
import seed from './seed.json';

interface Person extends Books { user: User }
export type Bank = Record<string, Person>;
interface Saved { generation: string; asOf: string; changed: boolean; people: Bank }
const prefix = 'harbour.';
const store = 'harbour.bank.v2';
const previous = 'harbour.bank.v1';
const generationKey = 'harbour.generation';
const lock = 'financeflow-demo-bank';
const stamp = () => new Date().toISOString().slice(0, 10);
const strings = (object: object, keys: string[]) => keys.every(key => typeof Reflect.get(object, key) === 'string');
const record = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const instant = (value: unknown) => typeof value === 'string' && Number.isFinite(Date.parse(value));
const validRow = (t: unknown) => record(t) && strings(t, ['id', 'accountId', 'currency', 'referenceNumber']) &&
  t.currency === 'USD' && Object.values(TransactionType).includes(t.transactionType as TransactionType) && t.status === TransactionStatus.COMPLETED &&
  instant(t.createdAt) && typeof t.amount === 'number' && Number.isFinite(t.amount) && t.amount > 0 &&
  (!t.description || typeof t.description === 'string') && (!t.category || typeof t.category === 'string');

function valid(saved: Saved) {
  if (!record(saved) || !instant(saved.asOf) || typeof saved.changed !== 'boolean' || !saved.generation ||
      typeof saved.generation !== 'string' || !record(saved.people) || !saved.people[seed.user.id]) return false;
  return Object.entries(saved.people).every(([id, p]) =>
    record(p) && record(p.user) && p.user.id === id && strings(p.user, ['email', 'firstName', 'lastName']) &&
    Array.isArray(p.accounts) && p.accounts.every(a => record(a) && strings(a, ['id', 'accountName', 'accountNumber']) &&
      Number.isFinite(a.balance) && instant(a.createdAt) && Object.values(AccountType).includes(a.accountType as AccountType)) &&
    Array.isArray(p.transactions) && p.transactions.every(validRow) &&
    Array.isArray(p.closed) && p.closed.every(key => typeof key === 'string') &&
    record(p.decisions) && Object.values(p.decisions).every(d => record(d) && typeof d.shape === 'string' &&
      ('receipt' in d ? validRow(d.receipt) : Number.isInteger(d.status) && typeof d.message === 'string')));
}

function sample(): Person {
  const newest = Math.max(...seed.transactions.map(t => Date.parse(t.createdAt)));
  const shift = Date.now() - newest;
  const createdAt = new Date(Date.parse(seed.transactions[0].createdAt) + shift - 86400000).toISOString();
  return {
    user: { ...seed.user, createdAt }, decisions: {}, closed: [],
    accounts: seed.accounts.map(a => ({ ...a, createdAt } as Account)),
    transactions: seed.transactions.map(t => {
      const at = new Date(Date.parse(t.createdAt) + shift).toISOString();
      return { ...t, transactionType: t.transactionType as TransactionType, status: TransactionStatus.COMPLETED,
        currency: 'USD', createdAt: at, updatedAt: at };
    }).reverse(),
  };
}

export const token = (user: User) => 'fiction-' + user.id;
let generation: string;
let backing: SessionStore;
let temporary = false;

const current = () => backing.getItem(generationKey) === generation;

// Session and journal writes from an old page must not resurrect the previous
// bank, even when a payment was waiting behind a lock in another tab.
const session: SessionStore = {
  getItem: key => current() ? backing.getItem(prefix + key) : null,
  setItem: (key, value) => { if (current()) backing.setItem(prefix + key, value); },
  removeItem: key => { if (current()) backing.removeItem(prefix + key); },
};

const write = (saved: Saved) => backing.setItem(store, JSON.stringify(saved));
function fresh() {
  const person = sample();
  const { user } = person;
  const next = crypto.randomUUID();
  const saved = { generation: next, asOf: stamp(), changed: false, people: { [user.id]: person } };
  backing.removeItem(previous);
  backing.removeItem(store);
  backing.removeItem(prefix + journalKey);
  for (const key of Object.keys(backing)) {
    if (key.startsWith(prefix + journalKey + '.unreadable.')) backing.removeItem(key);
  }
  write(saved);
  backing.setItem(generationKey, next);
  backing.setItem(prefix + accessKey, token(user));
  backing.setItem(prefix + refreshKey, token(user));
  backing.setItem(prefix + ownerKey, user.id);
  return saved;
}

function refresh(saved: Saved) {
  // Only move the original sample. Added transactions keep their actual times.
  const person = saved.people[seed.user.id];
  const original = sample();
  const seeded = new Set(original.transactions.map(t => t.id));
  person.transactions = [...person.transactions.filter(t => !seeded.has(t.id)), ...original.transactions]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  saved.asOf = stamp();
  write(saved);
}

function open() {
  const raw = backing.getItem(store);
  let saved: Saved | undefined;
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (valid(parsed) && parsed.generation === backing.getItem(generationKey)) saved = parsed;
    } catch { /* An unreadable ledger is not safe to use. */ }
  }
  if (!saved) {
    if (raw !== null || backing.getItem(previous) !== null || backing.getItem(generationKey)) {
      demoStatus.notice = 'We couldn’t read your saved demo, so we started a fresh one.';
    }
    saved = fresh();
  } else if (saved.asOf !== stamp()) {
    if (!saved.changed && !backing.getItem(prefix + journalKey)) refresh(saved);
    else demoStatus.canRefresh = true;
  }
  generation = saved.generation;
}

function reload() {
  window.location.hash = '/dashboard';
  window.location.reload();
}
function onReset(event: StorageEvent) {
  if (!temporary && event.key === generationKey && event.newValue !== generation) reload();
}

function locked<T>(work: () => T): Promise<T> {
  // The in-memory fallback cannot be shared with another page.
  if (temporary) return Promise.resolve(work());
  return exclusive(async () => work(), lock);
}

export async function openBank() {
  demoStatus.notice = '';
  demoStatus.canRefresh = false;
  temporary = false;
  try {
    if (!navigator.locks && !window.indexedDB) throw new Error('No shared lock available');
    backing = window.localStorage;
    backing.setItem('harbour.probe', '1');
    backing.removeItem('harbour.probe');
    await locked(open);
  } catch {
    temporary = true;
    const memory = new Map<string, string>();
    backing = {
      getItem: k => memory.get(k) ?? null,
      setItem: (k, v) => { memory.set(k, v); },
      removeItem: k => { memory.delete(k); },
    };
    open();
    demoStatus.notice = 'Storage is unavailable. This fresh demo lasts until you reload.';
  }
  bindSessionStore(session, prefix);
  window.addEventListener('storage', onReset);
}

export function checkGeneration() {
  if (!current()) throw new Error('This demo was reset');
}

export function changeBank<T>(mutate: boolean, work: (people: Bank) => T) {
  const run = () => {
    checkGeneration();
    const saved: Saved = JSON.parse(backing.getItem(store)!);
    if (saved.generation !== generation) throw new Error('This demo was reset');
    const result = work(saved.people);
    if (mutate) {
      saved.changed = true;
      write(saved);
    }
    return result;
  };
  return mutate ? locked(run) : Promise.resolve(run());
}

export async function resetDemo(onlyDates = false) {
  await locked(() => {
    checkGeneration();
    if (onlyDates) refresh(JSON.parse(backing.getItem(store)!));
    else fresh();
  });
  reload();
}
