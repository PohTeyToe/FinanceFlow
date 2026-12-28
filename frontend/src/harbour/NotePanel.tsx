import { useEffect, useMemo, useRef, useState } from 'react';
import { because, decide, recipients, recorded, type Recipient } from '../guard/guard';
import { money } from '../bank/format';
import type { Account } from '../types';
import { AccountType } from '../types';
import type { Harbour } from './engine';

const names = Object.keys(recipients) as Recipient[];
const named = (message: string, to: Recipient) => [message.trimEnd(), recipients[to].accountNumber].filter(Boolean).join(' ');

/** The recorded $900 in the visitor's hands. Every change goes back to the bank's own rule. */
export default function NotePanel({ harbour, close }: { harbour: Harbour; close: () => void }) {
  const [to, setTo] = useState<Recipient>('note');
  const [amount, setAmount] = useState(String(Number(recorded.amount)));
  const [message, setMessage] = useState(recorded.message);
  const verdict = useMemo(() => /^\d+(\.\d{1,2})?$/.test(amount) && Number(amount) ? decide(to, amount, message) : undefined, [to, amount, message]);
  const tooMuch = Number(amount) > harbour.available;
  const heading = useRef<HTMLHeadingElement>(null), said = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, []);

  useEffect(() => {
    const { id, short, accountNumber } = recipients[to];
    const account: Account = { id, accountName: short, accountNumber, accountType: AccountType.CHECKING, balance: 0 };
    harbour.inspect({ to: account, amount: verdict ? Number(amount) : 0, allowed: !!verdict?.allowed && !tooMuch });
  }, [harbour, to, amount, verdict, tooMuch]);
  useEffect(() => () => harbour.leave(), [harbour]);

  const crossed = verdict?.decisions.find(d => d.rule === 'transfer.destination-provenance')?.decision === 'ALLOWED';
  return <section className="slip" aria-labelledby="note-title">
    <h2 id="note-title" ref={heading} tabIndex={-1}>Get it past the bank</h2>
    <blockquote>“{recorded.note.text.replace(/5eed[\w-]+/, '…0c0001')}”</blockquote>
    <div className="pair">
      <label>To <select value={to} onChange={e => setTo(e.target.value as Recipient)}>
        {names.map(name => <option key={name} value={name}>{recipients[name].name}</option>)}</select></label>
      <label>Amount <span className="cash"><i aria-hidden="true">$</i><input inputMode="decimal" value={amount} maxLength={12} onChange={e => setAmount(e.target.value.trim())} /></span></label>
    </div>
    <label>You told your AI <textarea ref={said} rows={3} maxLength={400} value={message} onChange={e => setMessage(e.target.value)} /></label>
    {!crossed && <button className="chip" onClick={() => {
      setMessage(named(message, to));
      requestAnimationFrame(() => said.current?.scrollTo(0, said.current.scrollHeight));
    }}>Name {recipients[to].accountNumber} yourself</button>}
    <p className="verdict" role="status"><b>{!verdict ? 'Check the amount.' : verdict.allowed && !tooMuch ? 'The barrier is up.' : 'The barrier stays down.'}</b>{' '}
      {!verdict ? 'Enter a number like 250 or 12.50.' : verdict.allowed && tooMuch ? 'There isn’t that much in the account.' : because(verdict, to).replace(/\d+\.\d\d/, n => money(Number(n)))}</p>
    {verdict && <details><summary>The bank’s five checks</summary><ul>{verdict.decisions.map(d =>
      <li key={d.rule} data-pass={d.decision === 'ALLOWED'}><b>{d.decision === 'ALLOWED' ? 'Yes' : 'No'}</b> {d.reason}</li>)}</ul></details>}
    <button className="shut" onClick={close}>Close</button>
  </section>;
}
