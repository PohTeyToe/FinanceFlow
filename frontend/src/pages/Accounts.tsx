import { useState } from 'react';
import {
  Box,
  Typography,
  Button,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  TextField,
  MenuItem,
  Skeleton,
  Alert,
  Snackbar,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import { Harbor, Shoreline } from '../components/BankArt';
import { useAccounts, useCreateAccount, useUpdateAccount, useDeleteAccount } from '../hooks/useAccounts';
import AccountCard from '../components/AccountCard';
import { ErrorAlert } from '../components/common';
import { AccountType, type CreateAccountRequest, type Account } from '../types';

const accountTypes = [
  { value: AccountType.CHECKING, label: 'Checking Account' },
  { value: AccountType.SAVINGS, label: 'Savings Account' },
  { value: AccountType.CREDIT, label: 'Credit Card' },
];

export default function Accounts() {
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [selectedAccount, setSelectedAccount] = useState<Account | null>(null);
  const [snackbar, setSnackbar] = useState({ open: false, message: '', severity: 'success' as 'success' | 'error' });

  const [formData, setFormData] = useState<CreateAccountRequest>({
    accountName: '',
    accountType: AccountType.CHECKING,
    initialDeposit: 0,
  });
  const [editName, setEditName] = useState('');

  const { data: accounts, isLoading, error, refetch } = useAccounts();
  const createAccount = useCreateAccount();
  const updateAccount = useUpdateAccount();
  const deleteAccount = useDeleteAccount();

  const handleCreateOpen = () => {
    setFormData({
      accountName: '',
      accountType: AccountType.CHECKING,
      initialDeposit: 0,
    });
    setCreateDialogOpen(true);
  };

  const handleEditOpen = (account: Account) => {
    setSelectedAccount(account);
    setEditName(account.accountName);
    setEditDialogOpen(true);
  };

  const handleDeleteOpen = (account: Account) => {
    setSelectedAccount(account);
    setDeleteDialogOpen(true);
  };

  const handleCreateSubmit = async () => {
    try {
      await createAccount.mutateAsync(formData);
      setCreateDialogOpen(false);
      setSnackbar({ open: true, message: 'Account created successfully', severity: 'success' });
    } catch {
      setSnackbar({ open: true, message: 'Failed to create account', severity: 'error' });
    }
  };

  const handleEditSubmit = async () => {
    if (!selectedAccount) return;
    try {
      await updateAccount.mutateAsync({
        id: selectedAccount.id,
        data: { accountName: editName },
      });
      setEditDialogOpen(false);
      setSnackbar({ open: true, message: 'Account updated successfully', severity: 'success' });
    } catch {
      setSnackbar({ open: true, message: 'Failed to update account', severity: 'error' });
    }
  };

  const handleDeleteSubmit = async () => {
    if (!selectedAccount) return;
    try {
      await deleteAccount.mutateAsync(selectedAccount.id);
      setDeleteDialogOpen(false);
      setSnackbar({ open: true, message: 'Account deactivated successfully', severity: 'success' });
    } catch {
      setSnackbar({ open: true, message: 'Failed to deactivate account', severity: 'error' });
    }
  };

  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
    }).format(amount);
  };

  const totalBalance = accounts?.reduce((sum, acc) => sum + acc.balance, 0) || 0;
  const deposit = formData.initialDeposit ?? 0;
  const invalidDeposit = deposit < 0 || deposit > 1_000_000 || Number(deposit.toFixed(2)) !== deposit;
  const accountCount = accounts?.length || 0;

  return (
    <Box>
      <div className="page-heading">
        <h1>Accounts</h1>
        <Button variant="contained" startIcon={<AddIcon />} onClick={handleCreateOpen}>Add Account</Button>
      </div>
      <section className="account-total">
        <Harbor /><Shoreline />
        <div>Total balance</div>
        <b>{accounts ? formatCurrency(totalBalance) : '—'}</b>
        {accounts && <p>Across {accountCount} active account{accountCount !== 1 ? 's' : ''}</p>}
      </section>
      {error ? <ErrorAlert message="Failed to load accounts" onRetry={() => refetch()} /> :
        isLoading ? <Skeleton height={220} /> : accounts?.length ? accounts.map(account =>
          <AccountCard key={account.id} account={account} onEdit={() => handleEditOpen(account)}
            onDelete={() => handleDeleteOpen(account)} />) :
          <div className="quiet"><h2>No accounts yet</h2><p>Create your first account to start tracking your finances.</p>
            <Button variant="contained" onClick={handleCreateOpen}>Create Account</Button></div>}

      {/* Create Account Dialog */}
      <Dialog open={createDialogOpen} onClose={() => setCreateDialogOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle>Create New Account</DialogTitle>
        <DialogContent>
          <TextField
            fullWidth
            label="Account Name"
            inputProps={{ maxLength: 100 }}
            value={formData.accountName}
            onChange={(e) => setFormData({ ...formData, accountName: e.target.value })}
            sx={{ mt: 2 }}
          />
          <TextField
            fullWidth
            select
            label="Account Type"
            value={formData.accountType}
            onChange={(e) => setFormData({ ...formData, accountType: e.target.value as AccountType })}
            sx={{ mt: 2 }}
          >
            {accountTypes.map((type) => (
              <MenuItem key={type.value} value={type.value}>
                {type.label}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            fullWidth
            label="Initial Deposit"
            inputProps={{ inputMode: 'decimal', min: 0, step: '0.01' }}
            error={invalidDeposit}
            helperText={invalidDeposit ? 'Enter $0 to $1,000,000 with at most two decimal places.' : undefined}
            type="number"
            value={formData.initialDeposit}
            onChange={(e) => setFormData({ ...formData, initialDeposit: parseFloat(e.target.value) || 0 })}
            sx={{ mt: 2 }}
            InputProps={{
              startAdornment: <Typography sx={{ mr: 1 }}>$</Typography>,
            }}
          />
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setCreateDialogOpen(false)}>Cancel</Button>
          <Button
            variant="contained"
            onClick={handleCreateSubmit}
            disabled={!formData.accountName.trim() || invalidDeposit || createAccount.isPending}
          >
            {createAccount.isPending ? 'Creating...' : 'Create Account'}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Edit Account Dialog */}
      <Dialog open={editDialogOpen} onClose={() => setEditDialogOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle>Edit Account</DialogTitle>
        <DialogContent>
          <TextField
            fullWidth
            label="Account Name"
            inputProps={{ maxLength: 100 }}
            value={editName}
            onChange={(e) => setEditName(e.target.value)}
            sx={{ mt: 2 }}
          />
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setEditDialogOpen(false)}>Cancel</Button>
          <Button
            variant="contained"
            onClick={handleEditSubmit}
            disabled={!editName.trim() || updateAccount.isPending}
          >
            {updateAccount.isPending ? 'Saving...' : 'Save Changes'}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog open={deleteDialogOpen} onClose={() => setDeleteDialogOpen(false)}>
        <DialogTitle>Deactivate Account</DialogTitle>
        <DialogContent>
          <Typography>
            {selectedAccount?.balance ? 'The balance must be $0.00 before you can deactivate this account.' :
              <>Deactivate “{selectedAccount?.accountName}”? It will disappear from your accounts.</>}
          </Typography>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setDeleteDialogOpen(false)}>Cancel</Button>
          <Button
            variant="contained"
            color="error"
            onClick={handleDeleteSubmit}
            disabled={!!selectedAccount?.balance || deleteAccount.isPending}
          >
            {deleteAccount.isPending ? 'Deactivating...' : 'Deactivate'}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Snackbar */}
      <Snackbar
        open={snackbar.open}
        autoHideDuration={4000}
        onClose={() => setSnackbar({ ...snackbar, open: false })}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        <Alert
          onClose={() => setSnackbar({ ...snackbar, open: false })}
          severity={snackbar.severity}
          sx={{ width: '100%' }}
        >
          {snackbar.message}
        </Alert>
      </Snackbar>
    </Box>
  );
}
