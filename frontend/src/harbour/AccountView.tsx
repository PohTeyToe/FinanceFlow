import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import useTidePlayback from '../hooks/useTidePlayback';
import { usePayments, useTransactions } from '../hooks/useTransactions';
import { snapshot } from '../bank/snapshot';
import { dayLabel, days, history, startDate } from '../bank/tides';
import { description, format, isIncoming, money, signedAmount } from '../bank/format';
import { ErrorAlert } from '../components/common';
import { CategoryIcon, Icon } from '../components/BankArt';
import BalanceTide from '../components/BalanceTide';
import type { Account } from '../types';
import { useHarbourRoot } from './useHarbourRoot';
import './account.css';

/** Behind a pier: what the account holds, ninety days of its tide, and what came and went. */
export default function AccountView({ accounts: current, total, latest, selected, monthly, open, close }: {
  accounts: Account[]; total: number; latest: ReturnType<typeof useTransactions>; selected: string; monthly: ReactNode; open: (id: string) => void; close: () => void;
}) {
  useHarbourRoot('account');
  const navigate = useNavigate();
  const payments = usePayments();
  const start = startDate(new Date());
  const feed = useQuery({ queryKey: ['transactions', 'tide', start], queryFn: () => snapshot(start) });
  const loaded = !feed.error && !feed.isFetching ? feed.data : undefined;
  const accounts = loaded?.accounts ?? current;
  const account = accounts.find(a => a.id === selected);
  const own = useTransactions({ size: 5, ...(account && { accountId: account.id }) });
  const recent = account ? own : latest;
  const tide = useMemo(() => history(account ? [account] : accounts, loaded?.entries ?? [], new Date()), [account, accounts, loaded]);
  const playback = useTidePlayback(tide, !!loaded);
  const { index, select } = playback;
  const live = index === days - 1 || !loaded;
  const balance = live ? account?.balance ?? total : tide[index].balance;
  const owed = accounts.reduce((sum, a) => sum + Math.max(0, -Math.round(a.balance * 100)), 0);
  const cash = (action: string) => navigate('/transactions?' + new URLSearchParams({ action, ...(account && { account: account.id }) }));
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => { back.current?.focus({ preventScroll: true }); }, []);

  return <article className="account-view">
    <div className="overview">
      <div className="headline">
        <button ref={back} className="to-harbour" onClick={close}><Icon name="previous" size={18} />Harbour</button>
        <div className="balance-label">
          <label><b>{account?.accountName ?? 'Total balance'}</b> <Icon name="down" size={17} />
            <select aria-label="Balance for" value={account?.id ?? 'all'} onChange={e => { select(days - 1); open(e.target.value); }}>
              <option value="all">Total balance</option>
              {accounts.map(a => <option key={a.id} value={a.id}>{a.accountName} · {a.accountNumber}</option>)}
            </select>
          </label>
          <span> · {live ? 'Today' : dayLabel(tide[index].date)}</span>{balance < 0 && <span> · Debt</span>}
        </div>
        <div className="balance">{!playback.playing || loaded || feed.error ? money(balance) : '—'}</div>
        <div className="actions">
          <button aria-label="Transfer money" onClick={() => navigate('/transfer', { state: { from: account?.id } })}><Icon name="transfer" />Transfer</button>
          <button disabled={!!payments.pending} onClick={() => cash('deposit')}><Icon name="deposit" />Deposit</button>
          <button disabled={!!payments.pending} onClick={() => cash('withdraw')}><Icon name="withdraw" />Withdraw</button>
        </div>
      </div>
      {loaded ? <BalanceTide tide={tide} playback={playback} /> : <div className="tide-fallback">
        {feed.error ? <ErrorAlert message="Failed to load balance history" onRetry={() => feed.refetch()} /> : <span role="status">Loading balances…</span>}
      </div>}
    </div>
    <div className="behind">
      <section>
        <div className="title"><h2>Came and went</h2>
          <button onClick={() => navigate('/transactions' + (account ? '?account=' + encodeURIComponent(account.id) : ''))}>All transactions <Icon name="next" size={17} /></button></div>
        {recent.error ? <ErrorAlert message="Failed to load transactions" onRetry={() => recent.refetch()} /> :
          !recent.data ? <p role="status">Loading…</p> : !recent.data.content.length ? <p>Nothing yet.</p> :
          <ul className="moves">{recent.data.content.map(row => <li key={row.id}>
            <CategoryIcon category={row.category} />
            <span><strong>{description(row)}</strong><time dateTime={row.createdAt}>{format(new Date(row.createdAt), 'MMM dd, yyyy • h:mm a')}</time></span>
            <b className={isIncoming(row) ? 'in' : ''}>{signedAmount(row)}{row.status !== 'COMPLETED' && <small>{row.status.toLowerCase()}</small>}</b>
          </li>)}</ul>}
      </section>
      <section>
        <div className="title"><h2>All accounts</h2><button onClick={() => navigate('/accounts')}>Manage <Icon name="next" size={17} /></button></div>
        <ul className="holdings">{accounts.map(a => <li key={a.id}><button aria-current={a.id === account?.id ? 'true' : undefined} onClick={() => { select(days - 1); open(a.id); }}>
          <span>{a.accountName}<small>{a.accountNumber}</small></span><b>{money(a.balance)}</b></button></li>)}</ul>
        {owed > 0 && <p className="debt-note">You owe <strong>{money(owed / 100)}</strong> of this.</p>}
        {monthly}
      </section>
    </div>
  </article>;
}
