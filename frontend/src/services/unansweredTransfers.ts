import type { TransferRequest } from '../types';

/**
 * Transfers sent without an answer yet. This is the only place that remembers them, so any page can say so and
 * sending one again always uses the same key. They are kept in localStorage to outlive a reload or a new sign-in,
 * and each belongs to the person who sent it.
 */
interface SentTransfer {
  userId: string;
  fromAccountId: string;
  toAccountId: string;
  amount: number;
  key: string;
  sentAt: number;
}

export interface UnansweredTransfer extends SentTransfer {
  /** This tab is still waiting for the first answer. */
  pending: boolean;
  /** Sent so recently that the bank may still be working on it. */
  recent: boolean;
}

/** The transfer may or may not have been made. */
export class NoAnswerError extends Error {}

const STORAGE_KEY = 'unansweredTransfers';

// The bank keeps a key for as long as it keeps the transfer, so this only decides when the same details mean a
// new transfer again.
const REMEMBER_MS = 24 * 60 * 60 * 1000;
const RECENT_MS = 5 * 60 * 1000;

const pendingKeys = new Set<string>();
const listeners = new Set<() => void>();

// getRandomValues rather than randomUUID, which browsers only offer over HTTPS and on localhost
const newKey = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('');

function read(): SentTransfer[] {
  try {
    const saved: SentTransfer[] = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    return saved.filter((sent) => Date.now() - sent.sentAt < REMEMBER_MS);
  } catch {
    return [];
  }
}

function write(sent: SentTransfer[]) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(sent));
  listeners.forEach((listener) => listener());
}

/** The same transfer as the bank sees it: the description doesn't count. */
export function isSameTransfer(a: TransferRequest, b: Omit<TransferRequest, 'description'>): boolean {
  return a.fromAccountId === b.fromAccountId && a.toAccountId === b.toAccountId && a.amount === b.amount;
}

export function listUnanswered(userId: string): UnansweredTransfer[] {
  return read()
    .filter((sent) => sent.userId === userId)
    .map((sent) => ({
      ...sent,
      pending: pendingKeys.has(sent.key),
      recent: Date.now() - sent.sentAt < RECENT_MS,
    }));
}

/**
 * Call before sending, so a transfer is remembered even if the tab closes before the answer. `promised` is the
 * transfer the person was just told is safe to send again.
 */
export function rememberTransfer(userId: string, form: TransferRequest, promised?: SentTransfer) {
  const all = read();
  const earlier = promised ?? all.find((sent) => sent.userId === userId && isSameTransfer(form, sent));
  const key = earlier?.key ?? newKey();
  if (!earlier) pendingKeys.add(key);
  const { fromAccountId, toAccountId, amount } = form;
  write([
    ...all.filter((sent) => sent.key !== key),
    { userId, fromAccountId, toAccountId, amount, key, sentAt: Date.now() },
  ]);
  return { key, sentBefore: !!earlier };
}

/** The bank answered, so what happened to this transfer is known. */
export function forgetTransfer(key: string) {
  pendingKeys.delete(key);
  write(read().filter((sent) => sent.key !== key));
}

/** No answer is coming. The transfer stays remembered. */
export function stopWaiting(key: string) {
  pendingKeys.delete(key);
  write(read());
}

/** Also fires for other tabs, and as time passes. */
export function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener('storage', listener);
  const clock = setInterval(listener, 5000);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', listener);
    clearInterval(clock);
  };
}
