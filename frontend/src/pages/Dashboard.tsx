import { lazy, Suspense, useCallback, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useAccounts } from '../hooks/useAccounts';
import { useAuth } from '../hooks/useAuth';
import { PaymentContext, useTransactions } from '../hooks/useTransactions';
import { useAccountSummary } from '../hooks/useAnalytics';
import { money as formatCurrency } from '../bank/format';
import { Icon } from '../components/BankArt';
import { completeLedger } from '../bank/snapshot';
import { matchTransfer } from '../bank/receipt';
import { armLoss } from '../demo/loss';
import { ErrorAlert } from '../components/common';
import { DemoLinks } from '../components/DemoLabel';
import { Harbour } from '../harbour/engine';
import HarbourScene from '../harbour/HarbourScene';
import AccountView from '../harbour/AccountView';
import SendPanel from '../harbour/SendPanel';
import { fault, type Draft } from '../harbour/draft';
import { useHarbourRoot } from '../harbour/useHarbourRoot';
import { AccountType, type Account } from '../types';
import '../harbour/harbour.css';

const demo = import.meta.env.MODE === 'demo';
const NotePanel = demo ? lazy(() => import('../harbour/NotePanel')) : undefined;
const kinds = { [AccountType.CHECKING]: 'Checking', [AccountType.SAVINGS]: 'Savings', [AccountType.CREDIT]: 'Credit card' };
// Before the payment service is there, the page can still show what the accounts hold.
const idle = { pending: undefined, receipt: undefined, outcome: undefined, send() {}, check() {}, dismiss() {} };
// Stands in where the person has no account yet, so the sample's film still has two piers and something to send.
const nowhere = (id: string, accountType: AccountType): Account =>
  ({ id, accountType, accountName: kinds[accountType], accountNumber: '', balance: demo ? 1000 : 0 });

/** What is open lives in the address, so Back closes it and a reload keeps it. */
function useSee() {
  const [search, setSearch] = useSearchParams();
  const { key } = useLocation();
  const navigate = useNavigate();
  const see = search.get('see') ?? '';
  const open = useCallback((what: string, replace = false) => setSearch({ see: what }, { replace }), [setSearch]);
  const close = useCallback(() => { if (key === 'default') setSearch({}, { replace: true }); else navigate(-1); }, [key, navigate, setSearch]);
  useEffect(() => { window.scrollTo(0, 0); }, [see]);
  return { see, open, close };
}

function FirstPage({ accounts, total, latest, monthly }: { accounts: Account[]; total: number; latest: ReturnType<typeof useTransactions>; monthly: ReactNode }) {
  const { see, open, close } = useSee();
  const { pending, receipt, outcome, send, check, dismiss } = useContext(PaymentContext) ?? idle;
  const enough = accounts.length > 1;
  const [draft, setDraft] = useState<Draft>(() => {
    const from = accounts.find(a => a.balance >= 40) ?? accounts[0];
    return { from: from?.id ?? '', to: accounts.find(a => a.id !== from?.id)?.id ?? '', amount: '40' };
  });
  // The film keeps the accounts and the amount of the last payment that was really sent.
  const [route, setRoute] = useState(draft);
  const from = accounts.find(a => a.id === route.from) ?? nowhere('00000000-0000-4000-8000-000000000001', AccountType.CHECKING);
  const to = accounts.find(a => a.id === route.to) ?? nowhere('00000000-0000-4000-8000-000000000002', AccountType.SAVINGS);
  // The film never tries to send more than there is.
  const affordable = [Number(route.amount), 40].find(sum => sum && sum <= from.balance);
  const payer = affordable ? from : nowhere('00000000-0000-4000-8000-000000000001', AccountType.CHECKING);
  const [harbour] = useState(() => new Harbour(payer, to, affordable ?? 40, demo));
  const [mine, setMine] = useState(false);
  const [before, setBefore] = useState<[number, number]>();
  const problem = fault(draft, accounts);
  // The harbour changes by itself. This page only follows whose payment is on the water.
  const own = useSyncExternalStore(harbour.subscribe, () => harbour.pay.own);
  const amount = problem ? 0 : Number(draft.amount);
  useEffect(() => {
    if (see !== 'send' || !enough) return;
    harbour.offer(amount);
  }, [see, enough, amount, harbour]);
  useEffect(() => see === 'send' ? () => { if (!harbour.pay.presses) harbour.finishOwn(); } : undefined, [see, harbour]);

  // The bank's rule comes in after the first round is under way. Without it the film has no $900 round.
  useEffect(() => {
    if (!demo) return;
    let gone = false;
    const timer = window.setTimeout(() => void import('../guard/guard').then(({ decide, recorded }) => {
      if (!gone) harbour.note = { amount: Number(recorded.amount), allowed: decide('note', recorded.amount, recorded.message).allowed };
    }, () => {}), 1500);
    return () => { gone = true; window.clearTimeout(timer); };
  }, [harbour]);

  // A real payment, sent here or left open on another page, is what the tug carries.
  useEffect(() => {
    if (pending?.action === 'transfer') {
      if (!harbour.pay.own || harbour.pay.own.receipt || harbour.pay.own.refused) {
        harbour.send({ amount: pending.amount });
        // Sent from another page, or before a reload: the piers are this payment's accounts.
        setRoute({ from: pending.accountId, to: pending.toAccountId!, amount: String(pending.amount) });
      }
      harbour.report({ lost: !!pending.unreachable });
    } else if (!pending && harbour.pay.presses && harbour.pay.own && !harbour.pay.own.receipt) {
      if (receipt) harbour.report({ receipt });
      else if (outcome === 'refused') harbour.report({ refused: true });
    }
  }, [pending, receipt, outcome, harbour]);
  useEffect(() => {
    if (!receipt?.recipientAccountId || !mine) return;
    let gone = false;
    const date = receipt.createdAt.slice(0, 10);
    completeLedger({ startDate: date, endDate: date }).then(rows => { if (!gone) harbour.report({ proof: matchTransfer(receipt, rows) }); }, () => {});
    return () => { gone = true; };
  }, [receipt, mine, harbour]);
  // Some time after it arrived, the film goes on from the balances it left behind.
  useEffect(() => {
    if (!own || pending || !harbour.pay.presses) return;
    const timer = window.setTimeout(() => { if (mine) dismiss(); setMine(false); harbour.finishOwn(); }, demo ? 9000 : 60_000);
    return () => window.clearTimeout(timer);
  }, [own, mine, pending, dismiss, harbour]);
  useEffect(() => { if (demo && !mine && !pending && !own) harbour.use(payer, to, affordable ?? 40); });

  function press() {
    if (pending) { if (demo || own) harbour.press(); if (pending.unreachable) check(); return; }
    if (see !== 'send' && demo) { harbour.press(); return; }
    if (see !== 'send') { open('send'); return; }
    if (problem || !enough) return;
    setBefore([accounts.find(a => a.id === draft.from)!.balance, accounts.find(a => a.id === draft.to)!.balance]);
    // Fog on the way back really loses the sample bank's first reply. The app then asks about the same payment.
    if (demo && harbour.fog.back.on) armLoss('late');
    setRoute(draft); setMine(true);
    harbour.send({ amount });
    send({ action: 'transfer', data: { fromAccountId: draft.from, toAccountId: draft.to, amount } });
    close();
  }

  if (see === 'all' || accounts.some(a => a.id === see)) {
    return <AccountView accounts={accounts} total={total} latest={latest} selected={see} monthly={monthly} open={id => open(id, true)} close={close} />;
  }
  const real: [number, number] = [from.balance, to.balance];
  const kind = (a: Account) => from.accountType === to.accountType ? a.accountName : kinds[a.accountType] ?? a.accountName;
  return <>
    <HarbourScene harbour={harbour} running mine={mine}
      names={[kind(from), kind(to)]} balances={own || !demo ? real : undefined} before={mine ? before : undefined}
      sendAmount={see === 'send' ? amount : undefined}
      onPress={press} disabled={!demo && !enough} slip={see === 'send' || see === 'note' || (!demo && !enough)}
      onPier={accounts.length ? side => open(accounts.find(a => a.id === (side ? to : from).id)?.id ?? 'all') : undefined}
      onNote={demo && see !== 'note' ? () => open('note') : undefined}
      onOwn={enough && see !== 'send' && !pending ? () => { setMine(false); open('send'); } : undefined}>
      {!enough && !demo && <NewAccount first={!accounts.length} />}
      {see === 'send' && enough && <SendPanel accounts={accounts} draft={draft} change={setDraft} close={close} />}
      {see === 'note' && NotePanel && <Suspense fallback={null}><NotePanel harbour={harbour} close={close} /></Suspense>}
    </HarbourScene>
    {demo && <DemoLinks />}
  </>;
}

/** The harbour before its accounts are in. The header already lies where it will stay. */
function Arriving({ children }: { children: ReactNode }) {
  useHarbourRoot('arriving');
  return <div className="harbour empty">{children}</div>;
}

function NewAccount({ first }: { first: boolean }) {
  const navigate = useNavigate();
  return <section className="slip"><button className="chip" onClick={() => navigate('/accounts')}>
    {first ? 'Create your first account' : 'Open a second account to send between them'}</button></section>;
}

function MonthlyFigure({ title, value, trend }: {
  title: string; value: string; trend?: { percent: number; isGood: boolean };
}) {
  return <div>
    <dt>{demo ? title.replace(' This Month', '') : title}</dt>
    <dd>{value}
      {trend && <small className={trend.isGood ? 'less' : undefined}>{trend.percent > 0 ? '↑' : '↓'} {Math.abs(trend.percent)}% vs last month</small>}
    </dd>
  </div>;
}

export default function Dashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();
  // Everything behind the piers is asked for at once, so a pier opens without a wait.
  const { data: accounts, error, refetch } = useAccounts();
  const { data: summary, error: summaryError, refetch: refreshSummary } = useAccountSummary();
  const latest = useTransactions({ size: 5 });
  const totalBalance = accounts?.reduce((sum, account) => sum + account.balance, 0) || 0;
  const totalExpenses = summary?.thisMonthSpending || 0;
  const spendingChangePercent = summary?.comparedToLastMonth || 0;
  // The sample's summary covers the last 30 days, so it also has figures on the first of a month.
  const monthly = <div className="monthly">
    <div className="title"><h2>{demo ? 'Last 30 days' : 'This month'}</h2>
      <button aria-label="View analytics" onClick={() => navigate('/analytics')}>Analytics <Icon name="next" size={17} /></button></div>
    {summaryError ? <ErrorAlert message="Failed to load analytics" onRetry={() => refreshSummary()} /> : summary && <dl>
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
  </div>;
  return <>
    <h1 className="sr-only">Welcome back, {user?.firstName}</h1>
    {accounts ? <FirstPage accounts={accounts} total={totalBalance} latest={latest} monthly={monthly} /> : <Arriving>
      {error ? <ErrorAlert message="Failed to load accounts" onRetry={() => refetch()} /> : <span role="status">Loading accounts…</span>}</Arriving>}
  </>;
}
