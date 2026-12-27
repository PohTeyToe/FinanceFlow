import { isAxiosError } from 'axios';
import api from './api';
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

export interface Decision {
  made?: boolean;
  action: Action;
  receipt?: Transaction;
  reason?: string;
}

interface Journal {
  // Forms prepared before a decision in another tab must never become fresh money requests.
  revision: string;
  open: Pending[];
  // Other tabs receive the retired request in the storage event's oldValue.
  result?: { made: boolean; reason?: string };
}

// Keep the original storage key so upgrading doesn't forget earlier unanswered transfers.
export const storageKey = 'unansweredTransfers';
const newKey = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('');

export function readJournal(value = localStorage.getItem(storageKey)): Journal {
  const saved = JSON.parse(value ?? '[]');
  if (!Array.isArray(saved)) return saved;
  return {
    revision: '',
    open: saved.map(({ userId, key, action, accountId, fromAccountId, toAccountId, amount }) => ({
      userId, key, action: action ?? 'transfer', accountId: accountId ?? fromAccountId, toAccountId, amount,
    })),
  };
}

type Publish = (journal: Journal, answer?: Decision) => void;

function save(journal: Journal, publish: Publish, answer?: Decision) {
  localStorage.setItem(storageKey, JSON.stringify(journal));
  publish(journal, answer);
}

// Web Locks cover the entire request, including token refresh. On older browsers an open IndexedDB
// connection blocks deletion until the owner closes or its tab dies. Only the creator can proceed
// if two opens queue together. The empty database holds no application data.
async function exclusive(work: () => Promise<void>): Promise<void> {
  const name = 'financeflow-money';
  if (navigator.locks) return navigator.locks.request(name, work);
  const lock = await new Promise<IDBDatabase>((resolve, reject) => {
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
        reject(new Error('Another tab is using the bank'));
      };
    };
  });
  try {
    await work();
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
      return { action, receipt };
    }
  } catch (error) {
    if (isAxiosError(error) && error.config?.url === url && error.response?.data?.outcome === 'REFUSED'
      && [400, 404].includes(error.response.status)) {
      const message = error.response.data.message;
      const reason = message?.startsWith('Insufficient funds') ? 'There wasn’t enough money in that account.'
        : message?.startsWith('Account not found') ? 'The account is unavailable.'
        : message === 'Cancelled before it was made' ? undefined : 'The bank declined the request.';
      return { action, reason };
    }
  }
}

/**
 * Checking never sends the original again. Read storage inside the lock, even if the caller
 * saw an empty list. A click that finds earlier work can only settle it, never start a second payment.
 */
export function transact(
  userId: string,
  publish: Publish,
  submission?: { request: MoneyRequest; revision: string },
): Promise<void> {
  return exclusive(async () => {
    const stillSignedIn = () => localStorage.getItem('sessionUser') === userId && !!localStorage.getItem('accessToken');
    if (!stillSignedIn()) return;
    let journal = readJournal();
    const pending = journal.open.filter((sent) => sent.userId === userId);
    let original: MoneyRequest | undefined;
    if (!pending.length && submission && submission.revision === journal.revision) {
      original = submission.request;
      const { action, data } = original;
      const sent: Pending = {
        userId, key: newKey(), action, amount: data.amount,
        accountId: action === 'transfer' ? data.fromAccountId : data.accountId,
        toAccountId: action === 'transfer' ? data.toAccountId : undefined,
      };
      pending.push(sent);
      journal = { revision: journal.revision, open: [...journal.open, sent] };
      // No write, no send. In particular this must finish before the tab can be closed mid-request.
      save(journal, publish);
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
        result: { made: !!decision.receipt, reason: decision.reason },
      };
      save(journal, publish, decision);
    }
  });
}
