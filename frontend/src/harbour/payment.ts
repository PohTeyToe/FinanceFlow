import { TransactionStatus, TransactionType, type Account, type Transaction } from '../types';
import { move, type Books } from '../demo/ledger';
import { matchTransfer } from '../bank/receipt';

/** ready: nothing sent. sent: on its way. lost: no answer came, so nobody here knows. refused and settled are final. */
export type State = 'ready' | 'sent' | 'lost' | 'refused' | 'settled';
/** What the app has learned about one payment, by its key. */
/** outrun: another payment came first, so this one was never sent. */
export interface Fate { state: 'waiting' | 'lost' | 'made' | 'refused' | 'unsent' | 'outrun'; receipt?: Transaction }
/** The way between the page and the sample bank. The harbour says when a request arrives and when its answer is home. */
export interface Wire { deliver: () => void; reply: (home: boolean) => void }

const cents = (n: number) => Math.round(n * 100);
const newKey = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');

/* One payment. It is made once, when somebody presses Send, and it owns its key, amount, accounts and state until it is
 * finished. Headline, button, counter, balances, crate and spoken text are only read from it, and a changed form makes
 * another payment instead of changing this one. */
export class Payment {
  state: State = 'ready';
  presses = 0;
  /** The bank has it. The near side doesn't learn that before the answer. */
  posted = false;
  wasLost = false;
  /** No answer had come, the light found nobody, and the same crate went on. */
  missing = false;
  /** No answer had come, and then it turned out to be there. */
  found = false;
  /** Another payment came first, so this one was never sent. That one may well have moved money. */
  outrun = false;
  /** When the answer was heard. */
  endedAt?: number;
  receipt?: Transaction;
  proof?: ReturnType<typeof matchTransfer>;
  wire?: Wire;
  /** What the film pays for, and how its question names it. */
  trip?: { first: string; thing: string };
  /** Sent from this page, so the harbour itself says how it ends. Any other payment keeps the app's own notice. */
  here = false;

  constructor(readonly kind: 'film' | 'yours' | 'whatif', readonly amount: number, readonly from: Account, readonly to: Account,
    readonly key = newKey()) {}

  get finished() { return this.state === 'settled' || this.state === 'refused'; }
  get unfinished() { return this.state === 'sent' || this.state === 'lost'; }
  /** Payments made, or undefined while nobody on the near side can know. */
  get payments(): number | undefined { return this.unfinished ? undefined : +(this.state === 'settled'); }
  /** What both accounts hold, worked out from what they held before this page sent the payment. Only for one with `here`. */
  get balances(): [number, number] {
    const { from, to, state, receipt, proof } = this;
    if (state !== 'settled') return [from.balance, to.balance];
    return [receipt?.balanceAfter ?? (cents(from.balance) - cents(this.amount)) / 100, proof?.[1].after ?? (cents(to.balance) + cents(this.amount)) / 100];
  }
  get sides() { return this.state === 'settled' ? this.proof : undefined; }

  press() { this.presses++; if (this.state === 'ready') this.state = 'sent'; }
  /** A request with this key reaches the bank. */
  deliver() { this.wire?.deliver(); }
  /** The answer reaches the near side. */
  answer() { this.wire?.reply(true); }
  lose() { if (this.state === 'sent') { this.state = 'lost'; this.wasLost = true; } }
  settle(receipt?: Transaction) {
    if (receipt) this.receipt ??= receipt;
    if (!this.finished) { this.state = 'settled'; this.posted = true; this.endedAt = Date.now(); }
  }
  refuse() { if (!this.finished) this.state = 'refused'; }
  hear({ state, receipt }: Fate) {
    if (state === 'made') this.settle(receipt);
    else if (state === 'refused' || state === 'unsent') this.refuse();
    else if (state === 'outrun') { this.outrun = !this.finished; this.refuse(); }
    else if (state === 'lost') { this.wire = undefined; this.lose(); }
  }
}

/** A payment of the film or of the "what if": it lives in a ledger of its own and can't reach anybody's accounts. */
export class Example extends Payment {
  private books: Books = { accounts: structuredClone([this.from, this.to]), transactions: [], decisions: {}, closed: [] };
  /** Entries in that ledger, never a number that is only shown. */
  get entries() { return this.books.transactions.filter(t => t.transactionType === TransactionType.TRANSFER_OUT && t.status === TransactionStatus.COMPLETED).length; }
  get payments() { return this.unfinished ? undefined : this.state === 'settled' ? this.entries : 0; }
  deliver() {
    const receipt = move(this.books, 'transfer', { fromAccountId: this.from.id, toAccountId: this.to.id, amount: this.amount }, this.key);
    if (this.receipt && this.receipt !== receipt) throw new Error('One payment, two receipts');
    this.receipt = receipt;
    this.posted = true;
  }
  answer() {
    if (!this.receipt) return;
    this.proof = matchTransfer(this.receipt, this.books.transactions);
    this.settle(this.receipt);
  }
}
