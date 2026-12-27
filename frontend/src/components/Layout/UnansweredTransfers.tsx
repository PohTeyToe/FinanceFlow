import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { Alert, Box } from '@mui/material';
import { useAccounts } from '../../hooks/useAccounts';
import { useRefreshBalances, useUnansweredTransfers } from '../../hooks/useTransactions';
import type { UnansweredTransfer } from '../../services/unansweredTransfers';

const CHECK_EVERY_MS = 15_000;

/** The warning above every page while the bank hasn't said what happened to a transfer. */
export default function UnansweredTransfers() {
  const { pathname } = useLocation();
  // The transfer page itself says "Processing..." until the first answer is due
  const transfers = useUnansweredTransfers().filter((transfer) => !(transfer.pending && pathname === '/transfer'));
  return transfers.length > 0 ? <Warning transfers={transfers} /> : null;
}

function Warning({ transfers }: { transfers: UnansweredTransfer[] }) {
  const { data: accounts } = useAccounts();
  const refresh = useRefreshBalances();
  const recent = transfers.some((transfer) => transfer.recent);
  const lastSent = Math.max(...transfers.map((transfer) => transfer.sentAt));

  // The bank can finish a transfer after giving up on answering, so one refetch isn't enough
  useEffect(() => {
    if (!recent) return;
    refresh();
    const timer = setInterval(() => {
      if (!document.hidden) refresh();
    }, CHECK_EVERY_MS);
    return () => clearInterval(timer);
  }, [recent, lastSent, refresh]);

  useEffect(() => {
    const onReturn = () => {
      if (!document.hidden) refresh();
    };
    document.addEventListener('visibilitychange', onReturn);
    return () => document.removeEventListener('visibilitychange', onReturn);
  }, [refresh]);

  const describe = ({ fromAccountId, toAccountId, amount, sentAt }: UnansweredTransfer) => {
    const name = (id: string) => accounts?.find((account) => account.id === id)?.accountName ?? 'another account';
    const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(amount);
    const time = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short' }).format(sentAt);
    return `${money} from ${name(fromAccountId)} to ${name(toAccountId)}, sent ${time}`;
  };
  const many = transfers.length > 1;

  return (
    <Alert severity="warning" sx={{ mb: 3 }}>
      We haven't heard back from the bank about {many ? 'these transfers' : 'this transfer'}:
      <Box component="ul" sx={{ my: 0.5, pl: 2.5 }}>
        {transfers.map((transfer) => (
          <li key={transfer.key}>{describe(transfer)}</li>
        ))}
      </Box>
      {many ? 'They' : 'It'} may have gone through{recent && ', so what you see here may be out of date'}. To make
      sure, send the same transfer again: it won't be made twice.
    </Alert>
  );
}
