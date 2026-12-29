import { useContext, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Skeleton } from '@mui/material';
import useTidePlayback from '../hooks/useTidePlayback';
import { armLoss } from '../demo/loss';
import { useAccounts } from '../hooks/useAccounts';
import { useQuery } from '@tanstack/react-query';
import { PaymentContext, useTransactions } from '../hooks/useTransactions';
import { snapshot } from '../bank/snapshot';
import { dayLabel, days, history, startDate } from '../bank/tides';
import { useAccountSummary } from '../hooks/useAnalytics';
import { useAuth } from '../hooks/useAuth';
import { ErrorAlert } from '../components/common';
import { DemoLinks } from '../components/DemoLabel';
import { CategoryIcon, Icon, Harbor, Shoreline, Stamp } from '../components/BankArt';
import BalanceTide from '../components/BalanceTide';
import { description, format, isIncoming, money as formatCurrency, signedAmount } from '../bank/format';
import './dashboard.css';

// The sample's summary covers the last 30 days, so it also has figures on the first of a month
const rolling = import.meta.env.MODE === 'demo';

function MonthlyFigure({ title, value, trend }: {
  title: string; value: string; trend?: { percent: number; isGood: boolean };
}) {
  return <div>
    <dt>{rolling ? title.replace(' This Month', '') : title}</dt>
    <dd>{value}
      {trend && <small className={trend.isGood ? 'positive' : ''}>
        {trend.percent > 0 ? '↑' : '↓'} {Math.abs(trend.percent)}% vs last month
      </small>}
    </dd>
  </div>;
}

export default function Dashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const payments = useContext(PaymentContext);
  const { data: current, error: accountsError, refetch } = useAccounts();
  const { data: summary, error: summaryError, refetch: refreshSummary } = useAccountSummary();
  const { data, error: historyError, refetch: refreshHistory } = useTransactions({ size: 5 });
  const [selected, setSelected] = useState('');
  const start = startDate(new Date());
  const feed = useQuery({ queryKey: ['transactions', 'tide', start], queryFn: () => snapshot(start) });
  const loaded = !feed.error && !feed.isFetching ? feed.data : undefined;
  const accounts = loaded?.accounts ?? current;
  const transactions = data?.content ?? [];
  const account = accounts?.find(a => a.id === selected);
  const tide = useMemo(() => history(account ? [account] : accounts ?? [], loaded?.entries ?? [], new Date()),
    [account, accounts, loaded]);
  const empty = accounts?.length === 0;
  const playback = useTidePlayback(tide, !!loaded && !!accounts?.length);
  const { index, select } = playback;
  const live = index === days - 1 || !loaded || !accounts?.length;
  const owed = accounts?.reduce((sum, a) => sum + Math.max(0, -Math.round(a.balance * 100)), 0) ?? 0;
  const totalBalance = accounts?.reduce((sum, account) => sum + account.balance, 0) || 0;
  const { date, balance: close } = tide[live ? days - 1 : index];
  const balance = live ? account?.balance ?? totalBalance : close;
  const dateLabel = dayLabel(date);
  const cash = (action: string) => navigate('/transactions?' + new URLSearchParams({
    action, ...(account && { account: account.id }),
  }));
  const from = account && account.balance >= 40 ? account : accounts?.find(a => a.balance >= 40);
  const to = accounts?.find(a => a.id !== from?.id);
  const totalExpenses = summary?.thisMonthSpending || 0;
  const spendingChangePercent = summary?.comparedToLastMonth || 0;

  return <>
    <section className={empty ? 'overview no-accounts' : 'overview'}>
      <Harbor />
      <div className="headline">
        <h1 className="sr-only">Welcome back, {user?.firstName}</h1>
        {!empty && !feed.error && <p className="tide-intro">90 days · More water means more money.</p>}
        <div className="balance-label">
          {accounts?.length ? <label><b>{account?.accountName || 'Total balance'}</b> <Icon name="down" size={17} />
            <select aria-label="Balance for" value={account?.id ?? ''} onChange={e => { select(days - 1); setSelected(e.target.value); }}>
              <option value="">Total balance</option>
              {accounts?.map(a => <option key={a.id} value={a.id}>{a.accountName} · {a.accountNumber}</option>)}
            </select>
          </label> : 'Total balance'}
          {!empty && <span> · {live ? 'Today' : dateLabel}</span>}{balance < 0 && <span> · Debt</span>}
        </div>
        <div className={'balance' + (formatCurrency(balance).length > 12 ? ' compact' : '')}>
          {accounts && (!playback.playing || loaded || feed.error || empty) ? formatCurrency(balance) : '—'}
        </div>
        {empty ? <button className="solid" onClick={() => navigate('/accounts')}>Create your first account</button> :
          <div className="actions">
          <button className="solid" aria-label="Transfer money" onClick={() => navigate('/transfer', { state: { from: account?.id } })}>
            <Icon name="transfer" />Transfer
          </button>
          <button disabled={!!payments?.pending} className="glass" onClick={() => cash('deposit')}>
            <Icon name="deposit" />Deposit
          </button>
          <button disabled={!!payments?.pending} className="glass" onClick={() => cash('withdraw')}>
            <Icon name="withdraw" />Withdraw
          </button>
        </div>}
        {import.meta.env.MODE === 'demo' && payments && from && to && <button className="try-lost"
          aria-description={`Move $40 of made-up money from ${from.accountName} to ${to.accountName}.`}
          disabled={!!payments.pending} onClick={() => {
            armLoss('late');
            payments.send({ action: 'transfer', data: { fromAccountId: from.id, toAccountId: to.id, amount: 40 } });
            navigate('/transfer');
          }}>
          Send $40. What if the reply is late?
        </button>}
      </div>
      {accounts?.length && loaded ? <BalanceTide tide={tide} playback={playback} /> :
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
        <div className="ledger-title"><h2>Accounts today</h2>
          <button onClick={() => navigate('/accounts')}>View all <Icon name="next" size={17} /></button></div>
        {!accountsError && owed > 0 && <p className="debt-note">Your total includes <strong>{formatCurrency(owed / 100)}</strong> of debt.</p>}
        {accountsError ? <ErrorAlert message="Failed to load accounts" onRetry={() => refetch()} /> :
          !accounts ? <Skeleton height={200} /> :
          empty ? <p className="empty">No accounts yet</p> :
          accounts.slice(0,4).map(account =>
            <button className="ledger-row account" key={account.id}
              onClick={() => navigate('/transactions?account=' + encodeURIComponent(account.id))}>
              <Stamp account={account} />
              <span className="row-label"><strong>{account.accountName}</strong>
                <small>{account.accountType.toLowerCase()} · {account.accountNumber}</small></span>
              <b className="value">{formatCurrency(account.balance)}</b><Icon name="right" size={16} />
            </button>)}
        <div className="monthly">
          <div className="ledger-title"><h2>{rolling ? 'Last 30 days' : 'This month'}</h2>
            <button aria-label="View analytics" onClick={() => navigate('/analytics')}>Analytics <Icon name="next" size={17} /></button></div>
          {summaryError ? <ErrorAlert message="Failed to load analytics" onRetry={() => refreshSummary()} /> :
            !summary ? <Skeleton height={64} /> : <dl>
              <MonthlyFigure title="Income This Month" value={formatCurrency(summary.thisMonthIncome || 0)} />
              {totalExpenses ? <>
                <MonthlyFigure title="Expenses This Month" value={formatCurrency(totalExpenses)}
                  trend={spendingChangePercent !== 0 ? {
                    percent: spendingChangePercent,
                    isGood: spendingChangePercent < 0,
                  } : undefined} />
                <MonthlyFigure title="Top category" value={summary.topSpendingCategory || 'Uncategorized'} />
              </> : <MonthlyFigure title="Expenses This Month" value="No spending yet" />}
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
            <span className="symbol"><CategoryIcon category={row.category} /></span>
            <span className="row-label"><strong>{description(row)}</strong>
              <small>{row.category || row.transactionType.toLowerCase()} · <time dateTime={row.createdAt}>
                {format(new Date(row.createdAt), 'MMM dd, yyyy • h:mm a')}
              </time></small></span>
            <span className={'value' + (isIncoming(row) ? ' positive' : '')}>{signedAmount(row)}
              <small className={import.meta.env.MODE === 'demo' && row.status === 'COMPLETED' ? 'sr-only' : ''}>{row.status.toLowerCase()}</small></span>
          </button>)}
      </section>
    </div>
    {rolling && <DemoLinks />}
  </>;
}
