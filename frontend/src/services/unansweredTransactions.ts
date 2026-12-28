import { storage, accessKey, ownerKey, journalKey } from './storageKeys';
import { isAxiosError } from 'axios';
import api, { PaymentSignInError } from './api';
import type { MoneyRequest, Transaction } from '../types';

type Action = MoneyRequest['action'];

export interface Pending {
  userId: string;
  key: string;
  action: Action;
  accountId: string;
  toAccountId?: string;
  amount: number;
  unreachable?: boolean;
}

export type Payment = Pick<Pending, 'action' | 'accountId' | 'amount' | 'toAccountId' | 'unreachable'> & { key?: string };

export function details({ action, data }: MoneyRequest): Payment {
  return { action, amount: data.amount, accountId: action === 'transfer' ? data.fromAccountId : data.accountId };
}

const nouns = { transfer: 'transfer', deposit: 'deposit', withdraw: 'withdrawal' };
const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
export function paymentLabel({ action, amount }: Payment) {
  return `${currency.format(amount)} ${nouns[action]}`;
}

export interface Decision extends Payment {
  made?: boolean;
  draft?: MoneyRequest;
  receipt?: Transaction;
  reason?: string;
}

interface Journal {
  // Forms prepared before a decision in another tab must never become fresh money requests.
  revision: string;
  open: Pending[];
  // A returning tab can match this to its last pending key, even after missing a storage event.
  result?: { key: string; made: boolean; reason?: string };
  damaged?: string;
}

// Keep the original storage key so upgrading doesn't forget earlier unanswered transfers.
export const storageKey = journalKey;
const newKey = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('');

function nonblank(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function accountId(value: unknown) {
  return nonblank(value) && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value);
}

function validEntry(entry: Pending) {
  return entry && nonblank(entry.userId) && nonblank(entry.key) && /^[!-~]+$/.test(entry.key)
    && accountId(entry.accountId)
    && (entry.action === 'transfer' ? accountId(entry.toAccountId) :
      (entry.action === 'deposit' || entry.action === 'withdraw') && entry.toAccountId === undefined)
    && Number.isFinite(entry.amount) && entry.amount > 0 && entry.amount <= 1_000_000
    && Number(entry.amount.toFixed(2)) === entry.amount
    && (entry.unreachable === undefined || typeof entry.unreachable === 'boolean');
}

export function readJournal(value = storage().getItem(storageKey)): Journal {
  const journal: Journal = { revision: '', open: [] };
  if (value === null) return journal;
  try {
    const saved = JSON.parse(value);
    const legacy = Array.isArray(saved);
    const entries = legacy ? saved : saved?.open;
    if (!legacy) {
      if (typeof saved?.revision === 'string') journal.revision = saved.revision;
      else journal.damaged = value;
    }
    if (!Array.isArray(entries)) return { ...journal, damaged: value };
    for (const entry of entries) {
      const pending = legacy ? {
        ...entry, action: entry?.action ?? 'transfer', accountId: entry?.accountId ?? entry?.fromAccountId,
      } : entry;
      if (validEntry(pending)) {
        const { userId, key, action, accountId, toAccountId, amount, unreachable } = pending;
        journal.open.push({ userId, key, action, accountId, toAccountId, amount, unreachable });
      } else journal.damaged = value;
    }
    const result = saved.result;
    if (result !== undefined) {
      if (nonblank(result?.key) && typeof result.made === 'boolean'
          && (result.reason === undefined || typeof result.reason === 'string')) {
        journal.result = { key: result.key, made: result.made, reason: result.reason };
      } else journal.damaged = value;
    }
  } catch {
    journal.damaged = value;
  }
  return journal;
}

type Publish = (journal: Journal, answer?: Decision) => void;

function save(journal: Journal, publish: Publish, answer?: Decision) {
  storage().setItem(storageKey, JSON.stringify(journal));
  publish(journal, answer);
}

// Web Locks cover the entire request, including token refresh. On older browsers an open IndexedDB
// connection blocks deletion until the owner closes or its tab dies. Only the creator can proceed
// if two opens queue together. The empty database holds no application data.
function acquire(name: string): Promise<IDBDatabase> {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const remove = indexedDB.deleteDatabase(name);
    remove.onerror = () => reject(remove.error);
    remove.onsuccess = () => {
      const open = indexedDB.open(name);
      let created = false;
      open.onupgradeneeded = () => { created = true; };
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        if (created) return resolve(open.result);
        open.result.close();
        // Another queued open created it first. Wait for that owner to close.
        resolve(acquire(name));
      };
    };
  });
}

export async function exclusive<T>(work: () => Promise<T>, name = 'financeflow-money'): Promise<T> {
  if (navigator.locks) return navigator.locks.request(name, work);
  const lock = await acquire(name);
  try {
    return await work();
  } finally {
    lock.close();
  }
}

const receiptTypes = { transfer: 'TRANSFER_OUT', deposit: 'DEPOSIT', withdraw: 'WITHDRAWAL' };

/** A gateway error, validation error or failed sign-in refresh is never a bank decision. */
async function ask(sent: Pending, original?: MoneyRequest): Promise<Decision | undefined> {
  const { action, accountId, toAccountId, amount, key } = sent;
  const url = '/transactions/' + (original ? action : 'settle');
  const data = original?.data ?? { action, accountId, toAccountId, amount };
  try {
    const config = { moneyOwner: sent.userId, headers: { 'Idempotency-Key': key } };
    const { data: receipt } = await api.post<Transaction>(url, data, config);
    if (receipt?.id && receipt.status === 'COMPLETED' && receipt.transactionType === receiptTypes[action]
      && receipt.accountId === accountId && (receipt.recipientAccountId ?? undefined) === toAccountId
      && receipt.amount === amount) {
      return { action, accountId, amount, receipt };
    }
  } catch (error) {
    if (original && error instanceof PaymentSignInError) {
      return { action, accountId, amount, draft: original, reason: 'We couldn’t renew your sign-in. Try again or sign in again.' };
    }
    if (isAxiosError(error) && error.config?.url === url && error.response?.data?.outcome === 'REFUSED'
      && [400, 404].includes(error.response.status)) {
      const message = error.response.data.message;
      if (!nonblank(message)) return;
      const reason = message.startsWith('Insufficient funds') ? 'There wasn’t enough money in that account.'
        : message.startsWith('Account not found') ? 'The account is unavailable.'
        : message === 'Cancelled before it was made' ? undefined : 'The bank declined the request.';
      return { action, accountId, amount, reason };
    }
  }
}

let withdrawals = 0;
/** Signing out withdraws clicks that still wait for the lock. Nothing was saved, so nobody would hear of them. */
export const withdrawWaiting = () => { withdrawals++; };

/**
 * Writes a payment down with the press itself, before anything is sent. If the page is gone a moment later, the next one
 * finds the key and asks the bank about it. `revision` is the last payment that had ended when this one was drawn up.
 */
export function jot(userId: string, request: MoneyRequest, key: string, revision: string) {
  const journal = readJournal();
  if (journal.damaged !== undefined || journal.revision !== revision || journal.open.some(entry => entry.userId === userId)) return;
  const toAccountId = request.action === 'transfer' ? request.data.toAccountId : undefined;
  try {
    storage().setItem(storageKey, JSON.stringify({ ...journal, open: [...journal.open, { userId, ...details(request), toAccountId, key }] }));
  } catch { /* Sending writes it down again, and says so if that fails too. */ }
}

/**
 * Checking never sends the original again. Read storage inside the lock, even if the caller
 * saw an empty list. A click that finds earlier work can only settle it, never start a second payment.
 */
export function transact(
  userId: string,
  publish: Publish,
  /** A payment made on the first page brings its own key. */
  submission?: { request: MoneyRequest; revision: string; key?: string; asked?: boolean },
): Promise<void> {
  const clicked = withdrawals;
  return exclusive(async () => {
    const stillSignedIn = () => storage().getItem(ownerKey) === userId && !!storage().getItem(accessKey);
    if (!stillSignedIn()) return;
    let journal = readJournal();
    if (journal.damaged !== undefined) {
      // Preserve the entire original before replacing anything. A full store stops the send.
      storage().setItem(storageKey + '.unreadable.' + newKey(), journal.damaged);
      delete journal.damaged;
      save(journal, publish);
    } else {
      // Another tab or an earlier sign-in may have finished while we waited for the lock.
      publish(journal);
    }
    const pending = journal.open.filter((sent) => sent.userId === userId);
    // Written down with its own press and not sent yet: this is that payment, not an earlier one.
    if (pending.length === 1 && pending[0].key === submission?.key && clicked === withdrawals && submission.revision === journal.revision) {
      journal.open.splice(journal.open.indexOf(pending.pop()!), 1);
    }
    let original: MoneyRequest | undefined;
    if (!pending.length && submission && clicked === withdrawals && submission.revision === journal.revision) {
      original = submission.request;
      const { action, data } = original;
      const sent: Pending = {
        userId, key: newKey(), ...details(original),
        toAccountId: action === 'transfer' ? data.toAccountId : undefined,
        ...(submission.key && { key: submission.key }),
      };
      pending.push(sent);
      journal = { revision: journal.revision, open: [...journal.open, sent] };
      // No write, no send. In particular this must finish before the tab can be closed mid-request.
      save(journal, publish);
      submission.asked = true;
    }
    for (const sent of pending) {
      if (!stillSignedIn()) return;
      let decision = original ? await ask(sent, original) : undefined;
      if (!decision && stillSignedIn()) decision = await ask(sent);
      // The reply may have arrived after a logout or a switch in another tab. Keep this
      // person's request for their next sign-in, even if the reply was a receipt.
      if (!stillSignedIn()) return;
      if (!decision) {
        const open = journal.open.map((entry) => entry === sent ? { ...entry, unreachable: true } : entry);
        save({ ...journal, open }, publish);
        return;
      }
      journal = {
        revision: newKey(),
        open: journal.open.filter((entry) => entry.key !== sent.key || entry.userId !== userId),
        result: { key: sent.key, made: !!decision.receipt, reason: decision.reason },
      };
      save(journal, publish, decision);
    }
  });
}
