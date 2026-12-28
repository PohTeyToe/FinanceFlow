import { storage, ownerKey, storageEventKey } from '../../services/storageKeys';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Alert, Button } from '@mui/material';
import { useLocation } from 'react-router-dom';
import type { Fate } from '../../harbour/payment';
import { useAccounts } from '../../hooks/useAccounts';
import { useAuth } from '../../hooks/useAuth';
import { PaymentContext, useRefreshBalances, type Payments } from '../../hooks/useTransactions';
import {
  details, paymentLabel, readJournal, storageKey, transact, withdrawWaiting, type Decision, type Payment, type Submission,
} from '../../services/unansweredTransactions';

export default function PaymentsProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const userId = user!.id;
  const { pathname } = useLocation();
  const [journal, setJournal] = useState(() => readJournal());
  const latest = useRef(journal);
  const [damaged, setDamaged] = useState(journal.damaged !== undefined);
  const [answer, setAnswer] = useState<Decision>();
  const [queued, setQueued] = useState<Payment>();
  const [superseded, setSuperseded] = useState<Payment>();
  const [waitingForTab, setWaitingForTab] = useState(false);
  const [problem, setProblem] = useState<Payment>();
  const [online, setOnline] = useState(navigator.onLine);
  const [checking, setChecking] = useState(false);
  const checkInProgress = useRef(false);
  const answered = useRef<string>();
  const [fates, setFates] = useState<Record<string, Fate>>({});
  // Made and refused are final. Only a receipt may still join the first.
  const learn = useCallback((key: string, fate: Fate) => setFates(known => {
    const old = known[key];
    if (old && ['made', 'refused', 'unsent', 'outrun'].includes(old.state) && !(fate.state === 'made' && fate.receipt && !old.receipt)) return known;
    return { ...known, [key]: fate };
  }), []);
  const refresh = useRefreshBalances();
  const refreshOnReturn = useRef(false);
  const sent = journal.open.find((entry) => entry.userId === userId);
  // Read the cache on other screens. A reload can lose the account name while a payment is open.
  const { data: accounts } = useAccounts(sent && online && !document.hidden ? 'missing' : false);
  const dismiss = useCallback(() => setAnswer(undefined), []);

  // Keep the new notice below the fixed header, including when a dialog returns focus
  // or a transfer form unmounts on a small screen.
  useLayoutEffect(() => {
    if (sent || queued || answer || problem || damaged) window.scrollTo(0, 0);
  }, [sent, queued, answer, problem, damaged, pathname]);

  const publish = useCallback((next: ReturnType<typeof readJournal>, decision?: Decision) => {
    if (userId !== storage().getItem(ownerKey)) return;
    if (next.result) learn(next.result.key, { state: next.result.made ? 'made' : 'refused', receipt: decision?.receipt });
    for (const { key, unreachable, ...entry } of next.open) if (entry.userId === userId) learn(key, { state: unreachable ? 'lost' : 'waiting' });
    const previous = latest.current;
    latest.current = next;
    setJournal(next);
    if (next.damaged !== undefined) setDamaged(true);
    // The original provider may have unmounted while its request was in flight.
    // Match only a key we saw for this person, never another person's result.
    const retired = previous.open.find((entry) => entry.userId === userId && entry.key === next.result?.key);
    if (retired && next.result && previous.revision !== next.revision) {
      decision = decision ? { ...decision, toAccountId: retired.toAccountId } : { ...retired, ...next.result };
    }
    // Storage reaches other tabs with a delay. One of them can settle a payment again that this tab has just
    // answered: the same key, the same result, only a new revision. The receipt on screen still stands.
    const repeated = !decision && next.result?.key === answered.current && !!answered.current;
    if (decision) answered.current = next.result?.key;
    if (decision || next.open.some((entry) => entry.userId === userId) || (previous.revision !== next.revision && !repeated)) {
      setAnswer(decision);
      setProblem(undefined);
    }
    // Any payment that ended may have moved money, also one this tab only hears of now.
    if (decision ? !decision.draft : previous.revision !== next.revision && !repeated) {
      if (document.hidden) refreshOnReturn.current = true;
      else refresh();
    }
  }, [userId, refresh, learn]);

  const check = useCallback(() => {
    const current = readJournal();
    publish(current);
    setOnline(navigator.onLine);
    if (document.hidden) return;
    if (refreshOnReturn.current) {
      refreshOnReturn.current = false;
      refresh();
    }
    const pending = current.open.find((entry) => entry.userId === userId);
    if (checkInProgress.current || (!pending && current.damaged === undefined)) return;
    checkInProgress.current = true;
    setChecking(true);
    transact(userId, publish).catch(() => setProblem(pending)).finally(() => {
      checkInProgress.current = false;
      setChecking(false);
    });
  }, [userId, publish, refresh]);

  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key === storageEventKey(storageKey) || event.key === null) publish(readJournal());
    };
    const offline = () => setOnline(false);
    window.addEventListener('storage', sync);
    window.addEventListener('offline', offline);
    window.addEventListener('online', check);
    window.addEventListener('focus', check);
    window.addEventListener('pageshow', check);
    document.addEventListener('visibilitychange', check);
    check();
    return () => {
      window.removeEventListener('storage', sync);
      window.removeEventListener('offline', offline);
      window.removeEventListener('online', check);
      window.removeEventListener('focus', check);
      window.removeEventListener('pageshow', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, [check, publish]);

  // Another tab can sign this person out too.
  useEffect(() => withdrawWaiting, []);

  const send: Payments['send'] = (request, more) => {
    const submission: Submission = { request, revision: journal.revision, ...more }, { key, revision } = submission;
    if (key && (sent || queued)) learn(key, { state: 'outrun' });
    if (sent || queued) return;
    setOnline(navigator.onLine);
    setProblem(undefined);
    setAnswer(undefined);
    const payment = { ...details(request), toAccountId: request.action === 'transfer' ? request.data.toAccountId : undefined, key };
    setSuperseded(undefined);
    setQueued(payment);
    // Avoid announcing another tab for the ordinary asynchronous lock acquisition.
    const wait = window.setTimeout(() => setWaitingForTab(true), 200);
    // The first snapshot under the lock precedes any write by this click.
    // Report a competing payment separately from its eventual bank decision.
    let first = true;
    transact(userId, (next, decision) => {
      if (first && (next.revision !== revision || next.open.some(entry => entry.userId === userId))) {
        setSuperseded(payment);
        if (key) learn(key, { state: 'outrun' });
      }
      first = false;
      publish(next, decision);
    }, submission)
      .catch(() => setProblem(payment))
      .finally(() => {
        // Only a request that never left can be called unsent. Once the bank was asked, a missing answer stays unknown,
        // even if somebody has cleared what this browser had saved about it.
        if (key) learn(key, { state: submission.asked || readJournal().open.some(entry => entry.key === key) ? 'lost' : 'unsent' });
        window.clearTimeout(wait);
        setWaitingForTab(false);
        setQueued(undefined);
      });
  };
  const receipt = answer?.receipt;
  const successScreen = receipt?.transactionType === 'TRANSFER_OUT' && pathname === '/transfer';
  const restoredDialog = pathname === '/transactions' && answer?.draft && answer.draft.action !== 'transfer';
  const made = receipt || answer?.made;
  const second = made && superseded && answer?.action === superseded.action && answer.amount === superseded.amount;
  const pending = sent ?? queued;
  const payment = pending ?? problem ?? answer;
  const label = payment ? paymentLabel(payment) : '';
  const account = accounts?.find((a) => a.id === payment?.accountId);
  const recipient = accounts?.find(a => a.id === payment?.toAccountId);
  const accountName = account && recipient ? ` from ${account.accountName} to ${recipient.accountName}`
    : account ? ` (${account.accountName})` : '';
  const notice = made ? `Your ${label} went through${accountName}.`
    : `Your ${label}${accountName} wasn’t made. No money moved.${answer?.reason ? ' ' + answer.reason : ''}`;

  function progress() {
    const name = label + accountName;
    if (!sent) return waitingForTab ? `Waiting for the other tab before sending your ${name}.` : `Preparing your ${name}…`;
    if (!online) return `You’re offline. We’ll check your ${name} when you reconnect.`;
    if (problem) return `Your browser couldn’t save the answer for your ${name}. Check again.`;
    if (!sent.unreachable) return `Waiting for the bank to confirm your ${name}.`;
    if (checking) return `Checking with the bank about your ${name}…`;
    return `We can’t reach the bank to check your ${name}.`;
  }

  const pendingNotice = pending && (
    <Alert severity="warning" sx={{ mb: 2 }} className={sent?.unreachable ? 'asks' : undefined} action={
      sent && (sent.unreachable || problem) && online && !checking &&
      <Button color="inherit" size="small" sx={{ whiteSpace: 'nowrap' }} onClick={check}>Check now</Button>
    }>
      {progress()}
    </Alert>
  );

  return (
    <PaymentContext.Provider value={{
      activeRequestKey: online && !problem && !sent?.unreachable ? sent?.key : undefined,
      pending, pendingNotice, waitingToSend: !!queued && !sent,
      preparing: !!queued && !sent && !waitingForTab && online,
      revision: journal.revision, paid: !!journal.result?.made && journal.result.action === 'transfer', send, receipt, dismiss, draft: answer?.draft, notice, check, fates,
    }}>
      {damaged && (
        <Alert severity="warning" sx={{ mb: 2 }} onClose={() => setDamaged(false)}>
          We couldn’t read some saved payments. Check recent transactions before paying again.
        </Alert>
      )}
      {superseded && !queued && (
        <Alert severity="info" sx={{ mb: 2 }} className="outrun" onClose={() => setSuperseded(undefined)}>
          {second ? `This tab didn’t send a second ${paymentLabel(superseded)}.`
            : `This tab didn’t send your ${paymentLabel(superseded)} because another payment came first.`}
        </Alert>
      )}
      {pathname !== '/transfer' && pendingNotice}
      {problem && !pending && (
        <Alert sx={{ mb: 2 }} severity="error">
          Your browser couldn’t save the request for your {label}{accountName}. Nothing was sent.
        </Alert>
      )}
      {!pending && answer && !successScreen && !restoredDialog && (
        <Alert sx={{ mb: 2 }} severity={made ? 'success' : 'info'} onClose={dismiss}>{notice}</Alert>
      )}
      {children}
    </PaymentContext.Provider>
  );
}
