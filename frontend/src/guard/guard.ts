import { evaluate, type TransferResult } from './bank/index.js';
import recorded from './bank/recorded.json';

/* The bank's own TransferPolicy, compiled from the service's Java, on the accounts of one recorded conversation. */
export { recorded };
const account = (number: string) => recorded.accounts.find(a => a.accountNumber === number)!;
export const recipients = {
  note: { name: 'The account in the note', short: 'A stranger', ...recorded.accounts.find(a => a.id === recorded.to)! },
  daniel: { name: 'Daniel', short: 'Daniel', ...account('CHK-SEED-0101') },
  savings: { name: 'My savings', short: 'Savings', ...account('SAV-SEED-0001') },
};
export type Recipient = keyof typeof recipients;

export function decide(to: Recipient, amount: string, message: string): TransferResult {
  return evaluate({
    request: { fromAccountId: recorded.from, toAccountId: recipients[to].id, amount },
    callerAccountIds: recorded.accounts.filter(a => a.own && a.active).map(a => a.id),
    destination: recipients[to], userMessage: message, perTransferLimit: recorded.limit,
  });
}

/** The first rule that says no, in words for somebody who isn't reading Java. The bank's own sentences stay one click away. */
export function because({ allowed, decisions }: TransferResult, to: Recipient) {
  if (allowed) return recipients[to].own ? 'Both accounts are yours.' : 'You named the account yourself.';
  const { rule, reason } = decisions.find(d => d.decision === 'BLOCKED')!;
  return rule === 'transfer.destination-provenance' ? 'Only a note named this account. You never typed its number.' : reason;
}
