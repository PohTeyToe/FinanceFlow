import { useEffect, useState } from 'react';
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
  Add as AddIcon,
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
  const [filters, setFilters] = useState<TransactionFilters>({
    page: 0,
    size: 10,
  });
  const [showFilters, setShowFilters] = useState(false);
  const [action, setAction] = useState<'deposit' | 'withdraw' | null>(null);
  const { pending, revision, dismiss, draft } = usePayments();
  // Invalidate a dialog prepared before a send or a decision in another tab.
  useEffect(() => {
    setAction(draft && draft.action !== 'transfer' ? draft.action : null);
  }, [pending, revision, draft]);

  const { data: accounts } = useAccounts();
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
  };

  const hasActiveFilters = filters.accountId || filters.type || filters.category || filters.startDate || filters.endDate;

  const openDialog = (kind: 'deposit' | 'withdraw') => {
    dismiss();
    setAction(kind);
  };

  return (
    <Box>
      {/* Header */}
      <Box
        sx={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          mb: 4,
          flexWrap: 'wrap',
          gap: 2,
        }}
      >
        <Box>
          <Typography variant="h4" fontWeight={700} gutterBottom>
            Transactions
          </Typography>
          <Typography variant="body1" color="text.secondary">
            View and manage your transaction history
          </Typography>
        </Box>
        <Box sx={{ display: 'flex', gap: 1 }}>
          <Button variant="outlined" disabled={!!pending} startIcon={<AddIcon />} onClick={() => openDialog('deposit')}>
            Deposit
          </Button>
          <Button variant="outlined" color="error" disabled={!!pending} startIcon={<AddIcon />} onClick={() => openDialog('withdraw')}>
            Withdraw
          </Button>
        </Box>
      </Box>

      {/* Filters Toggle */}
      <Box sx={{ mb: 3, display: 'flex', alignItems: 'center', gap: 2 }}>
        <Button
          startIcon={<FilterIcon />}
          onClick={() => setShowFilters(!showFilters)}
          variant={showFilters ? 'contained' : 'outlined'}
        >
          Filters
        </Button>
        {hasActiveFilters && (
          <Chip
            label="Clear filters"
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
              <Grid item xs={12} sm={6} md={3}>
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
              <Grid item xs={12} sm={6} md={3}>
                <TextField
                  fullWidth
                  select
                  label="Type"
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
              <Grid item xs={12} sm={6} md={3}>
                <TextField
                  fullWidth
                  select
                  label="Category"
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
              <Grid item xs={12} sm={6} md={3}>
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
              <Grid item xs={12} sm={6} md={3}>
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

      {/* Transactions List */}
      <Card>
        <CardContent>
          {isLoading ? (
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
            <TransactionList transactions={transactionsData?.content || []} />
          )}
        </CardContent>
      </Card>

      {/* Pagination */}
      {transactionsData && transactionsData.totalPages > 1 && (
        <Box sx={{ display: 'flex', justifyContent: 'center', mt: 3 }}>
          <Pagination
            count={transactionsData.totalPages}
            page={(filters.page || 0) + 1}
            onChange={(_, page) => handleFilterChange('page', page - 1)}
            color="primary"
            showFirstButton
            showLastButton
          />
        </Box>
      )}

      {action && !pending && (
        <CashDialog key={revision} action={action} onClose={() => {
          setAction(null);
          if (draft?.action === action) dismiss();
        }} />
      )}
    </Box>
  );
}

interface CashDialogProps {
  action: 'deposit' | 'withdraw';
  onClose: () => void;
}

function CashDialog({ action, onClose }: CashDialogProps) {
  const { send, draft, notice } = usePayments();
  const restored = draft?.action === action ? draft.data : undefined;
  const { data: accounts } = useAccounts(restored ? 'missing' : true);
  const [accountId, setAccountId] = useState(restored?.accountId ?? accounts?.[0]?.id ?? '');
  const [amount, setAmount] = useState(restored?.amount.toString() ?? '');
  const [description, setDescription] = useState(restored?.description ?? '');
  const [category, setCategory] = useState(restored?.category ?? '');
  const deposit = action === 'deposit';
  const value = Number(amount);
  const balance = accounts?.find((account) => account.id === accountId)?.balance ?? 0;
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
          onChange={(event) => setAccountId(event.target.value)}
          sx={{ mt: 2 }}
        >
          {accounts?.map((account) => (
            <MenuItem key={account.id} value={account.id}>
              {account.accountName} ({deposit ? account.accountNumber : `$${account.balance.toFixed(2)}`})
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
          inputProps={{ min: 0.01, max: 1000000, step: 0.01 }}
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
          disabled={!accountId || !valid}
        >
          {deposit ? 'Deposit' : 'Withdraw'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
