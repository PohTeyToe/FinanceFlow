import { useContext, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Skeleton } from '@mui/material';
import { useAccounts } from '../hooks/useAccounts';
import { useQuery } from '@tanstack/react-query';
import { PaymentContext, useTransactions } from '../hooks/useTransactions';
import transactionService from '../services/transactionService';
import { days, history, isoDay } from '../bank/tides';
import { useAccountSummary } from '../hooks/useAnalytics';
import { useAuth } from '../hooks/useAuth';
import { ErrorAlert } from '../components/common';
import { Icon, Harbor, Shoreline, Stamp } from '../components/BankArt';
import BalanceTide from '../components/BalanceTide';
import { description, isIncoming, money, signedAmount } from '../bank/format';
import type { Transaction } from '../types';
import './dashboard.css';

const symbols: Record<string, 'food' | 'shopping' | 'power' | 'film' | 'transfer' | 'deposit'> = {
  'Food & Dining': 'food', Shopping: 'shopping', 'Bills & Utilities': 'power',
  Entertainment: 'film', Transfer: 'transfer', Income: 'deposit',
};

async function ledger(startDate: string) {
  const rows: Transaction[] = [];
  for (let page = 0; ; page++) {
    const result = await transactionService.getTransactions({ startDate, page, size: 200 });
    rows.push(...result.content);
    if (result.last || !result.totalPages || page + 1 >= result.totalPages) return rows;
  }
}

export default function Dashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const payments = useContext(PaymentContext);
  const { data: accounts, error: accountsError, refetch } = useAccounts();
  const { data: summary, error: summaryError, refetch: refreshSummary } = useAccountSummary();
  const { data, error: historyError, refetch: refreshHistory } = useTransactions({ size: 5 });
  const [selected, setSelected] = useState('');
  const [index, setIndex] = useState(days - 1);
  const now = new Date();
  const start = isoDay(now, 1 - days);
  const feed = useQuery({ queryKey: ['transactions', 'tide', start], queryFn: () => ledger(start) });
  const transactions = data?.content ?? [];
  const account = accounts?.find(a => a.id === selected);
  const tide = history(account ? [account] : accounts ?? [], feed.data ?? [], now);
  const empty = accounts?.length === 0;
  const live = index === days - 1 || !feed.data || !accounts?.length;
  const { date, balance } = tide[live ? days - 1 : index];
  const dateLabel = new Date(date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  const canTry = import.meta.env.MODE === 'demo' && (accounts?.length ?? 0) >= 2 && accounts?.some(a => a.balance >= 40);
  const trend = summary?.comparedToLastMonth || 0;

  return <>
    <section className={empty ? 'overview no-accounts' : 'overview'}>
      <div className="dawn" aria-hidden="true" style={{ opacity: live ? 0 : (days - 1 - index) / days }} />
      <Harbor />
      <div className="headline">
        <h1 className="sr-only">Welcome back, {user?.firstName}</h1>
        <div className="balance-label">
          {accounts?.length ? <label><b>{account?.accountName || 'Total balance'}</b> <Icon name="down" size={17} />
            <select aria-label="Balance for" value={account?.id ?? ''} onChange={e => setSelected(e.target.value)}>
              <option value="">Total balance</option>
              {accounts?.map(a => <option key={a.id} value={a.id}>{a.accountName} · {a.accountNumber}</option>)}
            </select>
          </label> : 'Total balance'}
          {!live && <span> · {dateLabel} UTC</span>}{balance < 0 && <span> · Debt</span>}
        </div>
        <div className={'balance' + (money(balance).length > 12 ? ' compact' : '')}>
          {accounts ? money(balance) : '—'}
        </div>
        {empty ? <button className="solid" onClick={() => navigate('/accounts')}>Create your first account</button> :
          live ? <div className="actions">
          <button className="solid" aria-label="Transfer money" onClick={() => navigate('/transfer')}>
            <Icon name="transfer" />Transfer
          </button>
          <button disabled={!!payments?.pending} className="glass" onClick={() => navigate('/transactions?action=deposit')}>
            <Icon name="deposit" />Deposit
          </button>
          <button disabled={!!payments?.pending} className="glass" onClick={() => navigate('/transactions?action=withdraw')}>
            <Icon name="withdraw" />Withdraw
          </button>
        </div> : <button className="glass" onClick={() => setIndex(days - 1)}><Icon name="reset"/>Back to today</button>}
        {live && import.meta.env.MODE === 'demo' && canTry && <button className="try-lost"
          disabled={!!payments?.pending} onClick={() => { payments?.dismiss(); navigate('/transfer', { state: { lose: true } }); }}>
          Try a lost reply · See money move once <Icon name="next" size={17} />
        </button>}
      </div>
      {accounts?.length && feed.data ? <BalanceTide tide={tide} index={index} onChange={setIndex} /> :
        <>
          {!empty && <div className="tide-fallback">
            {feed.error ? <ErrorAlert message="Failed to load balance history" onRetry={() => feed.refetch()} /> :
              !accountsError && <span role="status">Loading balances…</span>}
          </div>}
          <Shoreline />
        </>}
    </section>

    <div className="wrap ledgers">
      <section>
        <div className="ledger-title"><h2>Your accounts</h2>
          <button onClick={() => navigate('/accounts')}>View all <Icon name="next" size={17} /></button></div>
        {accountsError ? <ErrorAlert message="Failed to load accounts" onRetry={() => refetch()} /> :
          !accounts ? <Skeleton height={200} /> :
          empty ? <p className="empty">No accounts yet</p> :
          accounts.slice(0,4).map(account =>
            <button className="ledger-row account" key={account.id}
              onClick={() => navigate('/transactions?account=' + encodeURIComponent(account.id))}>
              <Stamp account={account} />
              <span className="row-label"><strong>{account.accountName}</strong>
                <small>{account.accountType.toLowerCase()} · {account.accountNumber}</small></span>
              <b className="value">{money(account.balance)}</b><Icon name="right" size={16} />
            </button>)}
        <div className="monthly">
          <div className="ledger-title"><h2>This month</h2>
            <button aria-label="View analytics" onClick={() => navigate('/analytics')}>Analytics <Icon name="next" size={17} /></button></div>
          {summaryError ? <ErrorAlert message="Failed to load analytics" onRetry={() => refreshSummary()} /> :
            !summary ? <Skeleton height={64} /> : <dl>
              <div><dt>Income</dt><dd>{money(summary.thisMonthIncome || 0)}</dd></div>
              <div><dt>Expenses</dt><dd>{money(summary.thisMonthSpending || 0)}
                {trend !== 0 && <small>{trend > 0 ? '↑' : '↓'} {Math.abs(trend)}% vs last month</small>}</dd></div>
              <div><dt>Top category</dt><dd>{summary.topSpendingCategory || 'N/A'}</dd></div>
            </dl>}
        </div>
      </section>
      <section>
        <div className="ledger-title"><h2>Recent transactions</h2>
          <button onClick={() => navigate('/transactions')}>View all <Icon name="next" size={17} /></button></div>
        {historyError ? <ErrorAlert message="Failed to load transactions" onRetry={() => refreshHistory()} /> :
          !data ? <Skeleton height={200} /> :
          !transactions.length ? <p className="empty">No transactions found</p> :
          transactions.map(row => <button className="ledger-row activity" key={row.id}
            onClick={() => navigate('/transactions?account=' + encodeURIComponent(row.accountId))}>
            <span className="symbol"><Icon name={symbols[row.category || ''] ?? 'receipt'} size={22} /></span>
            <span className="row-label"><strong>{description(row)}</strong>
              <small>{row.category || row.transactionType.toLowerCase()} · <time dateTime={row.createdAt}>
                {new Date(row.createdAt).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}
              </time></small></span>
            <span className={'value' + (isIncoming(row) ? ' positive' : '')}>{signedAmount(row)}
              <small>{row.status.toLowerCase()}</small></span>
          </button>)}
      </section>
    </div>
  </>;
}
