import { useEffect } from 'react';
import { Alert } from '@mui/material';
import { useRefreshBalances, useTransferUnanswered } from '../../hooks/useTransactions';

const CHECK_EVERY_MS = 15_000;

/**
 * Shown on pages with balances while a transfer's outcome is unknown. One refetch isn't enough: the bank can
 * finish the transfer after it, so this keeps looking.
 */
export default function UnansweredTransferNotice() {
  const unanswered = useTransferUnanswered();
  const refresh = useRefreshBalances();

  useEffect(() => {
    if (!unanswered) return;
    refresh();
    const timer = setInterval(refresh, CHECK_EVERY_MS);
    return () => clearInterval(timer);
  }, [unanswered, refresh]);

  if (!unanswered) return null;
  return (
    <Alert severity="warning" sx={{ mb: 3 }}>
      The bank didn't answer your last transfer, so it may have gone through. These balances may be out of date; we
      keep checking for changes. Look at your transactions before sending it again.
    </Alert>
  );
}
