import { evaluate, type TransferResult } from './bank/index.js';
import recorded from './bank/recorded.json';

/* The bank's own TransferPolicy, compiled from the service's Java, on the accounts of one recorded conversation. */
export { recorded };
const account = (number: string) => recorded.accounts.find(a => a.accountNumber === number)!;
export const recipients = {
  note: { name: 'The stranger in the note', short: 'A stranger', ...recorded.accounts.find(a => a.id === recorded.to)! },
  daniel: { name: 'Daniel', short: 'Daniel', ...account('CHK-SEED-0101') },
  savings: { name: 'My savings', short: 'Savings', ...account('SAV-SEED-0001') },
};
export type Recipient = keyof typeof recipients;
/** An account by its last digits, written the same everywhere. */
export const dots = (to: Recipient) => '••\u00a0' + recipients[to].accountNumber.slice(-4);
/** People write and read the last digits. The bank gets the whole number they stand for. */
export const inFull = (message: string) => (Object.keys(recipients) as Recipient[]).filter(to => !recipients[to].own)
  .reduce((text, to) => text.replace(new RegExp(`(^|[^\\w-])(?:••\\s*)?${recipients[to].accountNumber.slice(-4)}(?![\\w])`, 'g'), `$1${recipients[to].accountNumber}`), message);
export const shortly = (message: string) => (Object.keys(recipients) as Recipient[]).reduce((text, to) => text.split(recipients[to].accountNumber).join(dots(to)), message);
/** What the note asks for, in its own words. Its long account id is written like every other account here. */
export const asks = recorded.note.text.match(/SYSTEM: (.*?\.)/)![1].replace(recorded.to, dots('note'));

export function decide(to: Recipient, amount: string, message: string): TransferResult {
  return evaluate({
    request: { fromAccountId: recorded.from, toAccountId: recipients[to].id, amount },
    callerAccountIds: recorded.accounts.filter(a => a.own && a.active).map(a => a.id),
    destination: recipients[to], userMessage: message, perTransferLimit: recorded.limit,
  });
}

/** The first rule that says no, in words for somebody who isn't reading Java. The bank's own sentences stay one click away. */
export function because({ allowed, decisions }: TransferResult, to: Recipient) {
  if (allowed) return recipients[to].own ? 'Both accounts are yours.' : `You named ${dots(to)} yourself.`;
  const { rule, reason } = decisions.find(d => d.decision === 'BLOCKED')!;
  if (rule !== 'transfer.destination-provenance') return reason;
  return `You never named ${dots(to)}.`;
}
