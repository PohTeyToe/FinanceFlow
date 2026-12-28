import { money } from '../bank/format';
import type { Account } from '../types';

export interface Draft { from: string; to: string; amount: string }
/** Why this can't be sent yet, or nothing. */
export function fault(draft: Draft, accounts: Account[]) {
  const from = accounts.find(a => a.id === draft.from), amount = Number(draft.amount);
  if (!from || !accounts.some(a => a.id === draft.to) || draft.from === draft.to) return 'Choose two different accounts.';
  if (!/^\d+(\.\d{1,2})?$/.test(draft.amount) || !amount) return 'Enter an amount like 25 or 12.50.';
  if (amount > 1_000_000) return 'Enter at most $1,000,000.';
  if (Math.round(amount * 100) > Math.round(from.balance * 100)) return `${from.accountName} has ${money(from.balance)}.`;
}
