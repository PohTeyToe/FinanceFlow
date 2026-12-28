import { useEffect, useLayoutEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Icon } from '../components/BankArt';
import { money } from '../bank/format';
import {
  Alert,
  Box,
  Typography,
  Card,
  CardContent,
  TextField,
  MenuItem,
  Grid,
  Pagination,
  useMediaQuery,
  Skeleton,
  Chip,
  InputAdornment,
  Button,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
} from '@mui/material';
import {
  FilterList as FilterIcon,
  Clear as ClearIcon,
} from '@mui/icons-material';
import { useTransactions, usePayments } from '../hooks/useTransactions';
import { useAccounts } from '../hooks/useAccounts';
import TransactionList from '../components/TransactionList';
import { ErrorAlert } from '../components/common';
import { TransactionType, type TransactionFilters } from '../types';

const transactionTypes = [
  { value: '', label: 'All Types' },
  { value: TransactionType.DEPOSIT, label: 'Deposits' },
  { value: TransactionType.WITHDRAWAL, label: 'Withdrawals' },
  { value: TransactionType.TRANSFER_IN, label: 'Transfers in' },
  { value: TransactionType.TRANSFER_OUT, label: 'Transfers out' },
];

const categories = [
  'Food & Dining',
  'Shopping',
  'Transportation',
  'Bills & Utilities',
  'Entertainment',
  'Healthcare',
  'Education',
  'Travel',
  'Income',
  'Transfer',
  'Other',
];

export default function Transactions() {
  const compact = useMediaQuery('(max-width:500px)');
  const [params, setParams] = useSearchParams();
  const [filters, setFilters] = useState<TransactionFilters>({
    page: 0,
    size: 10,
    accountId: params.get('account') || undefined,
  });
  const [showFilters, setShowFilters] = useState(!!filters.accountId);
  const [action, setAction] = useState<'deposit' | 'withdraw' | null>(null);
  const { pending, revision, dismiss, draft } = usePayments();
  // Invalidate a dialog prepared before a send or a decision in another tab. Before
  // the page is shown, or the first click on it could be undone.
  useLayoutEffect(() => {
    setAction(draft && draft.action !== 'transfer' ? draft.action : null);
  }, [pending, revision, draft]);

  const { data: accounts, error: accountsError, refetch: reloadAccounts } = useAccounts();
  useEffect(() => {
    const intent = params.get('action');
    if (intent !== 'deposit' && intent !== 'withdraw') return;
    if (!pending && !draft && accounts?.length) setAction(intent);
    if (pending || draft || accounts) setParams({}, { replace: true });
  }, [params, setParams, accounts, pending, draft]);
  const { data: transactionsData, isLoading, error, refetch } = useTransactions(filters);

  const handleFilterChange = (key: keyof TransactionFilters, value: string | number) => {
    setFilters((prev) => ({
      ...prev,
      [key]: value || undefined,
      page: key !== 'page' ? 0 : (value as number),
    }));
  };

  const clearFilters = () => {
    setFilters({ page: 0, size: 10 });
    setParams({}, { replace: true });
  };

  const hasActiveFilters = filters.accountId || filters.type || filters.category || filters.startDate || filters.endDate;

  const openDialog = (kind: 'deposit' | 'withdraw') => {
    dismiss();
    setAction(kind);
  };

  return (
    <Box>
      <div className="page-heading">
        <h1>Transactions</h1>
        <div className="cash">
          <Button variant="contained" disabled={!!pending || accounts?.length === 0 || !!accountsError} startIcon={<Icon name="deposit" />} onClick={() => openDialog('deposit')}>Deposit</Button>
          <Button variant="outlined" disabled={!!pending || accounts?.length === 0 || !!accountsError} startIcon={<Icon name="withdraw" />} onClick={() => openDialog('withdraw')}>Withdraw</Button>
        </div>
      </div>
      {accountsError && <ErrorAlert message="Failed to load accounts" onRetry={() => reloadAccounts()} />}
      {accounts && !accounts.length && <p className="quiet">Open an account to deposit or withdraw money.</p>}
      {/* Filters Toggle */}
      <Box className="filter-line">
        <Button
          aria-expanded={showFilters}
          startIcon={<FilterIcon />}
          onClick={() => setShowFilters(!showFilters)}
          variant={showFilters ? 'contained' : 'outlined'}
        >
          Filters
        </Button>
        {hasActiveFilters && (
          <Chip
            label="Clear filters"
            onClick={clearFilters}
            onDelete={clearFilters}
            deleteIcon={<ClearIcon />}
            size="small"
          />
        )}
        {transactionsData && (
          <Typography variant="body2" color="text.secondary">
            {transactionsData.totalElements} transaction{transactionsData.totalElements !== 1 ? 's' : ''} found
          </Typography>
        )}
      </Box>

      {/* Filters */}
      {showFilters && (
        <Card sx={{ mb: 3 }}>
          <CardContent>
            <Grid container spacing={2}>
              <Grid item xs={12} sm={6} md={2.4}>
                <TextField
                  fullWidth
                  select
                  label="Account"
                  value={filters.accountId || ''}
                  InputLabelProps={{ shrink: true }}
                  SelectProps={{ displayEmpty: true }}
                  onChange={(e) => handleFilterChange('accountId', e.target.value)}
                  size="small"
                >
                  <MenuItem value="">All Accounts</MenuItem>
                  {accounts?.map((account) => (
                    <MenuItem key={account.id} value={account.id}>
                      {account.accountName}
                    </MenuItem>
                  ))}
                </TextField>
              </Grid>
              <Grid item xs={12} sm={6} md={2.4}>
                <TextField
                  fullWidth
                  select
                  label="Type"
                  InputLabelProps={{ shrink: true }} SelectProps={{ displayEmpty: true }}
                  value={filters.type || ''}
                  onChange={(e) => handleFilterChange('type', e.target.value)}
                  size="small"
                >
                  {transactionTypes.map((type) => (
                    <MenuItem key={type.value} value={type.value}>
                      {type.label}
                    </MenuItem>
                  ))}
                </TextField>
              </Grid>
              <Grid item xs={12} sm={6} md={2.4}>
                <TextField
                  fullWidth
                  select
                  label="Category"
                  InputLabelProps={{ shrink: true }} SelectProps={{ displayEmpty: true }}
                  value={filters.category || ''}
                  onChange={(e) => handleFilterChange('category', e.target.value)}
                  size="small"
                >
                  <MenuItem value="">All Categories</MenuItem>
                  {categories.map((cat) => (
                    <MenuItem key={cat} value={cat}>
                      {cat}
                    </MenuItem>
                  ))}
                </TextField>
              </Grid>
              <Grid item xs={12} sm={6} md={2.4}>
                <TextField
                  fullWidth
                  label="Start Date"
                  type="date"
                  value={filters.startDate || ''}
                  onChange={(e) => handleFilterChange('startDate', e.target.value)}
                  size="small"
                  InputLabelProps={{ shrink: true }}
                />
              </Grid>
              <Grid item xs={12} sm={6} md={2.4}>
                <TextField
                  fullWidth
                  label="End Date"
                  type="date"
                  value={filters.endDate || ''}
                  onChange={(e) => handleFilterChange('endDate', e.target.value)}
                  size="small"
                  InputLabelProps={{ shrink: true }}
                />
              </Grid>
            </Grid>
          </CardContent>
        </Card>
      )}

      {error && (
        <ErrorAlert
          message="Failed to load transactions"
          onRetry={() => refetch()}
        />
      )}

      {!error && (isLoading ? (
            <Box>
              {[1, 2, 3, 4, 5].map((i) => (
                <Box key={i} sx={{ display: 'flex', gap: 2, py: 2, borderBottom: 1, borderColor: 'divider' }}>
                  <Skeleton variant="circular" width={48} height={48} />
                  <Box sx={{ flex: 1 }}>
                    <Skeleton variant="text" width="40%" />
                    <Skeleton variant="text" width="25%" />
                  </Box>
                  <Skeleton variant="text" width={80} />
                </Box>
              ))}
            </Box>
          ) : (
            <TransactionList accounts={accounts} transactions={transactionsData?.content || []} />
      ))}

      {/* Pagination */}
      {transactionsData && transactionsData.totalPages > 1 && (
        <Box sx={{ display: 'flex', justifyContent: 'center', mt: 3 }}>
          <Pagination
            count={transactionsData.totalPages}
            page={(filters.page || 0) + 1}
            onChange={(_, page) => {
              handleFilterChange('page', page - 1);
              window.scrollTo(0, 0);
            }}
            color="primary"
            siblingCount={compact ? 0 : 1}
            showFirstButton={!compact}
            showLastButton={!compact}
          />
        </Box>
      )}

      {action && !pending && (
        <CashDialog preferred={filters.accountId} key={revision} action={action} onClose={() => {
          setAction(null);
          if (draft?.action === action) dismiss();
        }} />
      )}
    </Box>
  );
}

interface CashDialogProps {
  preferred?: string;
  action: 'deposit' | 'withdraw';
  onClose: () => void;
}

function CashDialog({ action, onClose, preferred }: CashDialogProps) {
  const { send, draft, notice } = usePayments();
  const restored = draft?.action === action ? draft.data : undefined;
  const { data: accounts } = useAccounts(restored ? 'missing' : true);
  const [choice, setAccountId] = useState(restored?.accountId ?? preferred);
  const accountId = choice ?? accounts?.[0]?.id ?? '';
  const [amount, setAmount] = useState(restored?.amount.toString() ?? '');
  const [description, setDescription] = useState(restored?.description ?? '');
  const [category, setCategory] = useState(restored?.category ?? '');
  const deposit = action === 'deposit';
  const value = Number(amount);
  const account = accounts?.find(item => item.id === accountId);
  const balance = account?.balance ?? 0;
  const overdrawn = !deposit && value > balance;
  const valid = value > 0 && value <= 1_000_000 && Number(value.toFixed(2)) === value && !overdrawn;

  const submit = () => {
    send({ action, data: { accountId, amount: value, description, category: category || undefined } });
    onClose();
  };

  return (
    <Dialog open onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>{deposit ? 'Make a Deposit' : 'Make a Withdrawal'}</DialogTitle>
      <DialogContent>
        {restored && <Alert severity="info">{notice}</Alert>}
        <TextField
          fullWidth
          select
          label="Account"
          value={accountId}
          helperText={!accounts ? 'Loading accounts…' : !account ? 'Select an open account' : undefined}
          onChange={(event) => setAccountId(event.target.value)}
          sx={{ mt: 2 }}
        >
          {!accounts && <MenuItem value="" disabled>Loading accounts…</MenuItem>}
          {accounts?.map((account) => (
            <MenuItem key={account.id} value={account.id}>
              {account.accountName} ({deposit ? account.accountNumber : money(account.balance)})
            </MenuItem>
          ))}
        </TextField>
        <TextField
          fullWidth
          label="Amount"
          type="number"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          error={!!amount && !valid}
          helperText={overdrawn ? 'Amount exceeds available balance' : amount && !valid ? 'Enter $0.01 to $1,000,000 with at most two decimal places.' : ''}
          inputProps={{ inputMode: 'decimal', min: 0.01, max: 1000000, step: 0.01 }}
          InputProps={{ startAdornment: <InputAdornment position="start">$</InputAdornment> }}
          sx={{ mt: 2 }}
        />
        <TextField
          fullWidth
          label="Description (optional)"
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          inputProps={{ maxLength: 500 }}
          sx={{ mt: 2 }}
        />
        <TextField
          fullWidth
          select
          label="Category"
          value={category}
          onChange={(event) => setCategory(event.target.value)}
          sx={{ mt: 2 }}
        >
          <MenuItem value="">Default category</MenuItem>
          {categories.map((cat) => (
            <MenuItem key={cat} value={cat}>{cat}</MenuItem>
          ))}
        </TextField>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose}>Cancel</Button>
        <Button
          variant="contained"
          color={deposit ? 'primary' : 'error'}
          onClick={submit}
          disabled={!account || !valid}
        >
          {deposit ? 'Deposit' : 'Withdraw'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
