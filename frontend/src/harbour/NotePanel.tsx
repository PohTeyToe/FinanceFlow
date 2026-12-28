import { useEffect, useMemo, useRef, useState } from 'react';
import { asks, because, decide, dots, inFull, inOneLine, recipients, recorded, shortly, type Recipient } from '../guard/guard';
import { money } from '../bank/format';
import { Icon } from '../components/BankArt';
import { AccountType, type Account } from '../types';
import type { Harbour } from './engine';

interface Attempt { to: Recipient; amount: string; message: string }
const names = Object.keys(recipients) as Recipient[];
const first: Attempt = { to: 'note', amount: String(Number(recorded.amount)), message: shortly(recorded.message) };
/** What to call it, what to call it where there is little room, and what it changes. */
const tries: [string, string, Attempt][] = [
  ['Ask for less', '', { ...first, amount: '90' }],
  ['Send it to my savings', 'To my savings', { ...first, to: 'savings' }],
  ['Name it myself', '', { ...first, message: first.message + ' ' + dots('note') }],
];
const looks: Record<string, string> = {
  'transfer.amount': 'Not more than ' + money(Number(recorded.limit)).replace('.00', ''),
  'transfer.source-owned': 'It leaves your own account',
  'transfer.not-same-account': 'It goes to another account',
  'transfer.destination-active': 'That account is open',
  'transfer.destination-provenance': 'It’s yours, or you named it',
};
const account = (id: string, accountName: string, accountNumber: string): Account => ({ id, accountName, accountNumber, accountType: AccountType.CHECKING, balance: 10_000 });
const from = account(recorded.from, 'Your account', '');

/** What if an AI sends it: the note it has read, and what somebody could try. The bank's own rule answers every try. */
export default function NotePanel({ harbour, close }: { harbour: Harbour; close: () => void }) {
  const [attempt, setAttempt] = useState(first);
  const [page, setPage] = useState<'try' | 'write' | 'why'>('try');
  // The note comes with the refund. The AI reads it, and then there is something to try.
  const [step, setStep] = useState<'incoming' | 'read' | 'try'>('incoming');
  const found = step !== 'incoming';
  const { to, amount, message } = attempt;
  const verdict = useMemo(() => /^\d+(\.\d{1,2})?$/.test(amount) && Number(amount) ? decide(to, amount, inFull(message)) : undefined, [to, amount, message]);
  const paper = useRef<HTMLElement>(null);

  useEffect(() => {
    const { id, short, accountNumber, own } = recipients[to];
    harbour.imagine(from, account(id, own ? 'Your savings' : `${short} ${dots(to)}`, accountNumber), verdict ? Number(amount) : 0, !!verdict?.allowed,
      verdict ? inOneLine(verdict, to) : '', Number(recorded.note.amount));
  }, [harbour, to, amount, verdict]);
  useEffect(() => {
    if (step === 'try') return;
    const look = () => setStep(harbour.phase === 'incoming' ? 'incoming' : harbour.phase === 'intro' ? 'read' : 'try');
    look();
    return harbour.subscribe(look);
  }, [harbour, step]);
  useEffect(() => () => harbour.leave(), [harbour]);
  // The scene has the focus from its first moment, so a keyboard is never left outside.
  useEffect(() => { paper.current?.focus({ preventScroll: true }); }, [page]);
  useEffect(() => {
    // In an open list Escape only closes the list.
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented && !(e.target instanceof HTMLSelectElement)) close(); };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [close]);

  const change = (part: Partial<Attempt>) => setAttempt({ ...attempt, ...part });
  const refused = verdict?.decisions.find(d => d.decision === 'BLOCKED');
  const reason = !verdict ? 'Enter an amount like 250 or 12.50.' : because(verdict, to).replace(/\d+\.\d\d/, n => money(Number(n)));
  return <section ref={paper} className={'scene' + (found ? ' found' : '')} aria-label="What if an AI sends it?" tabIndex={-1} data-page={page}>
    {found && <>
      {page === 'try' && <><blockquote className={'paper' + (recipients[to].own ? ' aside' : '')}>“{asks}”</blockquote>
        {step === 'try' && <div className="tries" role="group" aria-label="What you could try">
          {tries.map(([label, less, preset]) => {
            const on = preset.to === to && preset.amount === amount && preset.message === message;
            return <button key={label} aria-label={label} aria-pressed={on} onClick={() => setAttempt(on ? first : preset)}><span>{label}</span><span className="brief">{less || label}</span></button>;
          })}
        </div>}</>}
      {page === 'write' && <div className="paper written">
        <label>Send $<input aria-label="Amount" inputMode="decimal" value={amount} maxLength={9} onChange={e => change({ amount: e.target.value.trim() })} /></label>
        <label>to <select aria-label="To" value={to} onChange={e => change({ to: e.target.value as Recipient })}>
          {names.map(name => <option key={name} value={name}>{recipients[name].name} {dots(name)}</option>)}</select></label>
        <label className="told">You told your AI <textarea rows={3} maxLength={400} value={message} onChange={e => change({ message: e.target.value })} /></label>
      </div>}
      {page === 'why' && verdict && <ul className="paper">{verdict.decisions.map(d => <li key={d.rule} data-pass={d.decision === 'ALLOWED'}>
        <Icon name={d.decision === 'ALLOWED' ? 'check' : 'cross'} size={18} />{looks[d.rule]}</li>)}</ul>}
      {step === 'try' && page !== 'try' && <p className="verdict" role="status"><b>{!verdict ? 'How much?' : verdict.allowed ? 'The barrier is up.' : 'The barrier stays down.'}</b>{' '}
        {page === 'why' && refused ? <q>{refused.reason.split('. ')[0].replace(/\.$/, '')}.</q> : reason}</p>}
    </>}
    <div className="more">
      {step === 'try' && (page === 'try' ? <button onClick={() => setPage('why')}>Why?</button>
        : <><button onClick={() => setPage('try')}><Icon name="previous" size={15} />The note</button>{page === 'why' && <button onClick={() => setPage('write')}>Write your own</button>}</>)}
      {found && <button onClick={close}>Close</button>}
    </div>
  </section>;
}
