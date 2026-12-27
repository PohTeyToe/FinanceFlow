import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Alert, Button } from '@mui/material';
import { useLocation } from 'react-router-dom';
import type { MoneyRequest } from '../../types';
import { useAuth } from '../../hooks/useAuth';
import { PaymentContext, useRefreshBalances } from '../../hooks/useTransactions';
import { readJournal, storageKey, transact, type Decision } from '../../services/unansweredTransactions';

const nouns = { transfer: 'transfer', deposit: 'deposit', withdraw: 'withdrawal' };

export default function PaymentsProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const userId = user!.id;
  const { pathname } = useLocation();
  const [journal, setJournal] = useState(() => readJournal());
  const [answer, setAnswer] = useState<Decision>();
  const [problem, setProblem] = useState(false);
  const refresh = useRefreshBalances();
  const refreshOnReturn = useRef(false);
  const sent = journal.open.find((entry) => entry.userId === userId);
  const dismiss = () => setAnswer(undefined);

  // Keep the new notice below the fixed header, including when a dialog returns focus
  // or a transfer form unmounts on a small screen.
  useLayoutEffect(() => {
    if (sent || answer || problem) window.scrollTo(0, 0);
  }, [sent, answer, problem, pathname]);

  const publish = useCallback((next: ReturnType<typeof readJournal>, decision?: Decision) => {
    if (userId !== localStorage.getItem('sessionUser')) return;
    setJournal(next);
    setProblem(false);
    setAnswer(decision);
    if (decision) {
      if (document.hidden) refreshOnReturn.current = true;
      else refresh();
    }
  }, [userId, refresh]);

  const check = useCallback(() => {
    if (document.hidden) return;
    if (refreshOnReturn.current) {
      refreshOnReturn.current = false;
      refresh();
    }
    if (readJournal().open.some((entry) => entry.userId === userId)) {
      transact(userId, publish).catch(() => setProblem(true));
    }
  }, [userId, publish, refresh]);

  useEffect(() => {
    const sync = (event: StorageEvent) => {
      // An older change may still be queued after a later decision in either tab.
      if (event.key !== storageKey || event.newValue !== localStorage.getItem(storageKey)) return;
      const next = readJournal();
      const previous = readJournal(event.oldValue);
      const retired = previous.open.find((entry) => entry.userId === userId);
      if (next.result && retired && next.revision !== previous.revision) {
        publish(next, { action: retired.action, ...next.result });
      } else {
        publish(next);
      }
    };
    window.addEventListener('storage', sync);
    window.addEventListener('online', check);
    window.addEventListener('focus', check);
    window.addEventListener('pageshow', check);
    document.addEventListener('visibilitychange', check);
    check();
    return () => {
      window.removeEventListener('storage', sync);
      window.removeEventListener('online', check);
      window.removeEventListener('focus', check);
      window.removeEventListener('pageshow', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, [check, publish, userId]);

  const send = (request: MoneyRequest) => {
    if (sent) return check();
    setProblem(false);
    transact(userId, publish, { request, revision: journal.revision }).catch(() => setProblem(true));
  };
  const receipt = answer?.receipt;
  const successScreen = receipt?.transactionType === 'TRANSFER_OUT' && pathname === '/transfer';
  const made = receipt || answer?.made;
  return (
    <PaymentContext.Provider value={{ pending: sent, revision: journal.revision, send, receipt, dismiss }}>
      {sent && (
        <Alert severity="warning" sx={{ mb: 2 }} action={
          sent.unreachable && <Button color="inherit" size="small" sx={{ whiteSpace: 'nowrap' }} onClick={check}>Check now</Button>
        }>
          {sent.unreachable
            ? navigator.onLine
              ? `We can’t reach the bank to check your ${nouns[sent.action]}.`
              : `You’re offline. We’ll check your ${nouns[sent.action]} when you reconnect.`
            : `Waiting for the bank to confirm your ${nouns[sent.action]}.`}
        </Alert>
      )}
      {problem && !sent && <Alert sx={{ mb: 2 }} severity="error">Your browser couldn’t save the request. Nothing was sent.</Alert>}
      {!sent && answer && !successScreen && (
        <Alert sx={{ mb: 2 }} severity={made ? 'success' : 'info'} onClose={dismiss}>
          {made
            ? `Your ${nouns[answer.action]} went through.`
            : `Your ${nouns[answer.action]} wasn't made. No money moved.`}
          {answer.reason && ' ' + answer.reason}
        </Alert>
      )}
      {children}
    </PaymentContext.Provider>
  );
}
