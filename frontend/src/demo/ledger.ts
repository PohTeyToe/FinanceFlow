import { TransactionStatus, TransactionType, type Account, type Transaction } from '../types';

export class Rejection extends Error {
  constructor(public status: number, message: string, public refused = false) {
    super(message);
  }
}

type Receipt = Transaction & { balanceAfter: number };
type Decision = { shape: string } & ({ receipt: Receipt } | { status: number; message: string });
export interface Books {
  accounts: Account[];
  transactions: Transaction[];
  decisions: Record<string, Decision>;
  closed: string[];
}

export function find(books: Books, id: string) {
  const account = books.accounts.find(a => a.id === id.toLowerCase());
  if (!account) throw new Rejection(404, 'Account not found with ID: ' + id);
  return account;
}

interface Request {
  amount: number;
  action?: string;
  fromAccountId?: string;
  accountId?: string;
  toAccountId?: string;
  description?: string;
  category?: string;
}

export const validAmount = (n: number) => Number.isFinite(n) && n >= 0 && n <= 1_000_000 && +n.toFixed(2) === n;
const validId = (id?: string) => !!id && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id);
const cents = (n: number) => Math.round(n * 100);
const types = { deposit: TransactionType.DEPOSIT, withdraw: TransactionType.WITHDRAWAL, transfer: TransactionType.TRANSFER_OUT };

/** Match the transaction service's per-person journal. Only an original may post entries.
 * A check which arrives first closes the key, including against a delayed original. */
export function move(books: Books, endpoint: string, request: Request, key = ''): Receipt {
  const settling = endpoint === 'settle';
  const action = settling ? request.action : endpoint;
  const { amount } = request;
  const toAccountId = request.toAccountId?.toLowerCase();
  const accountId = (settling ? request.accountId ?? request.fromAccountId :
    action === 'transfer' ? request.fromAccountId : request.accountId)?.toLowerCase();
  if (!accountId || !validId(accountId) || (toAccountId != null && !validId(toAccountId)) ||
      !validAmount(amount) || !amount || !['withdraw', 'deposit', 'transfer'].includes(action ?? '') ||
      (action === 'transfer') !== !!toAccountId || (settling && !key.trim()) ||
      (!settling && ((request.description?.length ?? 0) > 500 || (request.category?.length ?? 0) > 50))) {
    throw new Rejection(400, 'Invalid request');
  }
  const shape = JSON.stringify([action, accountId, toAccountId, cents(amount)]);
  const id = 'key:' + key;
  const earlier = books.decisions[id];
  if (earlier) {
    if (earlier.shape !== shape) throw new Rejection(409, 'Idempotency key was already used for a different request');
    if ('receipt' in earlier) return earlier.receipt;
    throw new Rejection(earlier.status, earlier.message, true);
  }
  try {
    if (settling) throw new Rejection(400, 'Cancelled before it was made');
    if (accountId === toAccountId) throw new Rejection(400, 'Cannot transfer to the same account');
    const from = find(books, accountId);
    const to = toAccountId ? find(books, toAccountId) : undefined;
    const credit = action === 'deposit';
    if (!credit && cents(from.balance) < cents(amount)) {
      throw new Rejection(400, 'Insufficient funds in account ' + accountId +
        '. Requested: ' + amount.toFixed(2) + ', Available: ' + from.balance.toFixed(2));
    }
    const at = new Date().toISOString();
    const ref = 'DEMO-' + crypto.randomUUID();
    const entry = (account: Account, transactionType: TransactionType, incoming: boolean, recipient?: Account): Receipt => ({
      id: crypto.randomUUID(), accountId: account.id, recipientAccountId: recipient?.id, transactionType,
      amount, balanceAfter: (cents(account.balance) + (incoming ? 1 : -1) * cents(amount)) / 100,
      status: TransactionStatus.COMPLETED, currency: 'USD', description: request.description,
      category: recipient ? 'Transfer' : request.category ?? (credit ? 'Income' : 'Other'),
      referenceNumber: ref + (recipient ? incoming ? '-IN' : '-OUT' : ''), createdAt: at, updatedAt: at,
    });
    const receipt = entry(from, types[action as keyof typeof types], credit, to);
    if (to) {
      const other = entry(to, TransactionType.TRANSFER_IN, true, from);
      to.balance = other.balanceAfter;
      books.transactions.unshift(other);
    }
    from.balance = receipt.balanceAfter;
    books.transactions.unshift(receipt);
    if (key.trim()) books.decisions[id] = { shape, receipt };
    return receipt;
  } catch (error) {
    if (!(error instanceof Rejection) || !key.trim()) throw error;
    books.decisions[id] = { shape, status: error.status, message: error.message };
    throw new Rejection(error.status, error.message, true);
  }
}
