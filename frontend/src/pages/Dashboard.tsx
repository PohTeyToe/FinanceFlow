import { lazy, Suspense, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useAccounts } from '../hooks/useAccounts';
import { useAuth } from '../hooks/useAuth';
import { PaymentContext, useTransactions } from '../hooks/useTransactions';
import { useAccountSummary } from '../hooks/useAnalytics';
import { money as formatCurrency } from '../bank/format';
import { Icon } from '../components/BankArt';
import { completeLedger } from '../bank/snapshot';
import { matchTransfer } from '../bank/receipt';
import { layWire } from '../demo/wire';
import { showExample } from '../demo/loss';
import example from '../harbour/example.json';
import { ErrorAlert } from '../components/common';
import { DemoLinks } from '../components/DemoLabel';
import { Harbour } from '../harbour/engine';
import { Payment, type Fate } from '../harbour/payment';
import HarbourScene, { type Pier } from '../harbour/HarbourScene';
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
const idle = { pending: undefined, fates: {} as Record<string, Fate>, revision: '', paid: false, send() {}, check() {}, dismiss() {} };
// The film's own people. They have nothing to do with anybody's accounts.
const cast = example as Account[];
// Whoever has no account yet has no pier with a balance either.
const nobody: Account = { ...cast[0], id: '', accountName: '', balance: 0 };

/** What is open lives in the address, so Back closes it and a reload keeps it. The form is the exception, see below. */
function useSee() {
  const [search, setSearch] = useSearchParams();
  const { key } = useLocation();
  const navigate = useNavigate();
  const see = search.get('see') ?? '';
  const open = useCallback((what: string, replace = false) => setSearch({ see: what }, { replace }), [setSearch]);
  const drop = useCallback(() => setSearch({}, { replace: true }), [setSearch]);
  const close = useCallback(() => { if (key === 'default') drop(); else navigate(-1); }, [key, navigate, drop]);
  useEffect(() => { window.scrollTo(0, 0); }, [see]);
  return { see, open, close, drop };
}

function FirstPage({ accounts, read, total, latest, monthly }: { accounts: Account[]; /** When the bank last said so. */ read: number; total: number; latest: ReturnType<typeof useTransactions>; monthly: ReactNode }) {
  const { see, open, close, drop } = useSee();
  const { pending, fates, revision, paid, send, check, dismiss } = useContext(PaymentContext) ?? idle;
  const enough = accounts.length > 1;
  const payer = accounts.find(a => a.balance >= 40) ?? accounts[0], payee = accounts.find(a => a.id !== payer?.id);
  const start = { from: payer?.id ?? '', to: payee?.id ?? '', amount: '40' };
  const [draft, setDraft] = useState<Draft>(start);
  const [harbour] = useState(() => new Harbour(demo ? cast : [payer ?? nobody, payee ?? nobody], demo));
  useSyncExternalStore(harbour.subscribe, harbour.snapshot);
  const { pay, yours } = harbour;
  // The button that opened the scene was gone meanwhile. Whoever closes the scene is back on it.
  const seen = useRef(see);
  useEffect(() => {
    if (seen.current === 'note' && !see) document.querySelector<HTMLElement>('.harbour .ask')?.focus({ preventScroll: true });
    seen.current = see;
  }, [see]);
  // A form exists from the press that opened it in this page until a payment takes the stage or the page goes. It carries the
  // last payment that had ended by then, whoever sent that one. An address alone opens no form, so nothing that comes back
  // out of the history can pay.
  const form = useRef<string>();
  const writing = () => see === 'send' && enough && form.current !== undefined;
  const slip = writing(), late = slip && form.current !== revision, stray = see === 'send' && !slip;
  useEffect(() => { if (stray) drop(); }, [stray, drop]);
  const blocked = slip && pending ? 'Another payment is still waiting for its answer.' : late ? 'Another payment came first.' : undefined;
  const problem = blocked ?? fault(draft, accounts);

  const from = accounts.find(a => a.id === draft.from), to = accounts.find(a => a.id === draft.to), amount = problem ? 0 : Number(draft.amount);
  const fromId = from?.id, toId = to?.id;
  useEffect(() => {
    if (!slip || !from || !to) return;
    harbour.offer(amount, from, to);
    // A balance that is read again isn't another draft.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slip, fromId, toId, amount, harbour]);
  useEffect(() => slip ? () => { if (!harbour.pay.presses) harbour.leave(); } : undefined, [slip, harbour]);
  useEffect(() => { if (!demo) harbour.rest([payer ?? nobody, payee ?? nobody]); }, [payer, payee, harbour]);

  // What the app hears from the bank goes to the payment with that key, and to no other.
  useEffect(() => {
    const id = pending?.action === 'transfer' ? pending.key : undefined;
    if (pending && id && harbour.yours?.key !== id && !harbour.yours?.unfinished) {
      // Sent from another page or tab, or before a reload.
      const known = (find?: string): Account => accounts.find(a => a.id === find) ?? { ...cast[0], id: find ?? '', accountName: 'Account', balance: 0 };
      const found = new Payment('yours', pending.amount, known(pending.accountId), known(pending.toAccountId), id);
      found.press();
      form.current = undefined;
      harbour.take(found);
    }
  }, [pending, accounts, harbour]);
  useEffect(() => {
    if (!yours) return;
    const fate = fates[yours.key];
    if (!fate) return;
    const before = yours.state;
    yours.hear(fate);
    if (yours.state !== before || fate.receipt) harbour.changed();
    const { receipt } = yours;
    if (!receipt || yours.proof) return;
    let gone = false;
    const date = receipt.createdAt.slice(0, 10);
    completeLedger({ startDate: date, endDate: date }).then(rows => { if (!gone) { yours.proof = matchTransfer(receipt, rows); harbour.changed(); } }, () => {});
    return () => { gone = true; };
  }, [yours, fates, harbour]);
  // On every other page the app itself follows the payment. A reply that was lost stays lost until it has asked.
  useEffect(() => () => {
    const { yours: left, pay: shown } = harbour;
    if (left?.wire && left.unfinished) {
      if (left === shown && (harbour.fog.back.on || left.state === 'lost')) showExample({ key: left.key, phase: 'sailing' });
      harbour.finish(false);
    }
  }, [harbour]);
  const stage = pay === yours && yours.finished;
  const shown = useRef(stage);
  useEffect(() => { if (shown.current && !stage) dismiss(); shown.current = stage; }, [stage, dismiss]);

  /** One completed press of Send from somebody who has nothing under way: this is where a payment is made. */
  function pays(value: number, payFrom: Account, payTo: Account, drawnUp: string) {
    const payment = new Payment('yours', value, payFrom, payTo);
    payment.here = true;
    if (demo) payment.wire = layWire(payment.key, () => { payment.posted = true; harbour.changed(); });
    form.current = undefined;
    harbour.take(payment);
    harbour.press();
    // It is written down at once. The button answers first, and only the request follows two frames later.
    send({ action: 'transfer', data: { fromAccountId: payFrom.id, toAccountId: payTo.id, amount: value } },
      { key: payment.key, revision: drawnUp, pause: () => new Promise(resolve => { window.setTimeout(resolve, 34); }) });
  }
  function press() {
    const mine = harbour.yours;
    if (writing()) {
      if (problem || !from || !to) return;
      pays(amount, from, to, form.current!);
      close();
    } else if (mine && harbour.pay === mine) {
      // However often: the same payment, and at most a question about it.
      harbour.press();
      if (mine.state === 'lost' && !mine.wire) check();
    } else if (mine && harbour.told.pay === mine) {
      // It has ended and is about to leave the button. This press belongs to it and to nothing else.
    } else if (!demo) {
      // The real quay is empty: Send opens the form, unless the bank still owes an answer about something else.
      if (!pending) write();
    } else {
      // What the button says is what is sent. Without that much money the press goes to the film.
      const { value } = harbour.told, by = accounts.find(a => a.balance >= value), other = accounts.find(a => a.id !== by?.id);
      if (see !== 'note' && !pending && by && other) pays(value, by, other, revision);
      else harbour.press();
    }
  }
  function write() {
    form.current = revision;
    setDraft({ ...start, ...(harbour.yours && { from: harbour.yours.from.id, to: harbour.yours.to.id }) });
    open('send');
  }

  if (see === 'all' || accounts.some(a => a.id === see)) {
    return <AccountView accounts={accounts} total={total} latest={latest} selected={see} monthly={monthly} open={id => open(id, true)} close={close} />;
  }
  /** Looking into an account asks the bank, so a payment on the water is settled before the page opens. */
  const look = (what: string) => { harbour.finish(); if (harbour.pay === harbour.yours) harbour.settle(() => harbour.phase === 'home' || harbour.phase === 'pier', 6); open(what); };
  const pier = (side: 0 | 1): Pier => {
    const { pay } = harbour.told;
    const account = side ? pay.to : pay.from;
    if (pay.kind !== 'yours') return { name: account.accountName };
    const twin = (side ? pay.from : pay.to).accountType === account.accountType, there = accounts.find(a => a.id === account.id);
    if (!there) return { name: account.accountName };
    // The page only does sums for a payment it sent itself, from the very accounts it sent it with, and only until they are
    // read again. After that, and for any other payment, it shows what the bank last said.
    const sums = pay.here && there === account && !(pay.endedAt && read > pay.endedAt);
    return { name: twin ? account.accountName : kinds[account.accountType] ?? account.accountName,
      balance: sums ? pay.balances[side] : there.balance, open: () => look(account.id) };
  };
  const unfinished = !!yours?.unfinished;
  return <>
    <HarbourScene harbour={harbour} piers={[pier(0), pier(1)]} mine={pay === yours && !!yours?.here} total={total} disabled={!demo && !enough}
      slip={slip || see === 'note' || !demo && !enough} onPress={press} onAccounts={() => look('all')}
      sendLabel={demo && harbour.told.pay.kind === 'film' && (paid || yours?.payments) ? 'Send another ' + formatCurrency(harbour.told.value).replace(/\.00$/, '') : undefined}
      onAsk={demo && see !== 'note' && !slip && !unfinished ? () => open('note') : undefined}
      own={enough && !slip && see !== 'note' && !unfinished && !pending ? { label: yours && pay === yours ? 'New payment' : 'Other amount', open: write } : undefined}>
      {!enough && !demo && <NewAccount first={!accounts.length} />}
      {slip && <SendPanel accounts={accounts} draft={draft} change={setDraft} close={close}
        blocked={blocked} again={late && !pending ? () => { form.current = revision; setDraft({ ...draft }); } : undefined} />}
      {see === 'note' && NotePanel && !unfinished && <Suspense fallback={null}><NotePanel harbour={harbour} close={close} /></Suspense>}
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
  const { data: accounts, dataUpdatedAt, error, refetch } = useAccounts();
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
    {accounts ? <FirstPage accounts={accounts} read={dataUpdatedAt} total={totalBalance} latest={latest} monthly={monthly} /> : <Arriving>
      {error ? <ErrorAlert message="Failed to load accounts" onRetry={() => refetch()} /> : <span role="status">Loading accounts…</span>}</Arriving>}
  </>;
}
