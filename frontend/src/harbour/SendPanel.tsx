import { useEffect, useRef } from 'react';
import { money } from '../bank/format';
import type { Account } from '../types';
import { fault, type Draft } from './draft';

/** Your own amount between your own accounts. Send in the harbour sends it. */
export default function SendPanel({ accounts, draft, change, close, blocked, again }: {
  accounts: Account[]; draft: Draft; change: (draft: Draft) => void; close: () => void;
  /** Another payment has come first, so this one isn't sent. */
  blocked?: string; again?: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, []);
  const pick = (side: 'from' | 'to', label: string) => <label>{label}
    <select value={draft[side]} onChange={e => {
      const other = side === 'from' ? 'to' : 'from';
      change({ ...draft, [side]: e.target.value, ...(draft[other] === e.target.value && { [other]: draft[side] }) });
    }}>{accounts.map(a => <option key={a.id} value={a.id}>{a.accountName} · {money(a.balance)}</option>)}</select></label>;
  const problem = blocked ?? fault(draft, accounts);
  return <section className="slip" aria-labelledby="send-title">
    <h2 id="send-title" ref={heading} tabIndex={-1}>Send your own</h2>
    <div className="pair">{pick('from', 'From')}{pick('to', 'To')}</div>
    <label>Amount <span className="cash"><i aria-hidden="true">$</i><input inputMode="decimal" value={draft.amount} maxLength={12} aria-invalid={!!problem}
      onFocus={e => e.target.select()} onChange={e => change({ ...draft, amount: e.target.value.trim() })} /></span></label>
    <p className="verdict" role="status">{problem ?? 'Now press Send.'}{again && <> <button className="again" onClick={again}>Start again</button></>}</p>
    <button className="shut" onClick={close}>Close</button>
  </section>;
}
