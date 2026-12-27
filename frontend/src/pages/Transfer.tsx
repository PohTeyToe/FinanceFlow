import { useState } from 'react';
import {
  Box,
  Typography,
  Card,
  CardContent,
  TextField,
  MenuItem,
  Button,
  Grid,
  Alert,
  Divider,
  Stepper,
  Step,
  StepLabel,
  Paper,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import {
  SwapHoriz as TransferIcon,
  CheckCircle as SuccessIcon,
} from '@mui/icons-material';
import { useAccounts } from '../hooks/useAccounts';
import { usePayments } from '../hooks/useTransactions';
import { ErrorAlert } from '../components/common';
import type { TransferRequest } from '../types';

const formatCurrency = (amount: number) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(amount);

const steps = ['Select Accounts', 'Enter Amount', 'Confirm'];

const emptyForm: TransferRequest = { fromAccountId: '', toAccountId: '', amount: 0, description: '' };

export default function Transfer() {
  const { revision, pending } = usePayments();
  if (!pending) return <TransferForm key={revision} />;

  const action = { transfer: 'Transfer', deposit: 'Deposit', withdraw: 'Withdrawal' }[pending.action];
  return (
    <Box>
      <Typography variant="h4" fontWeight={700} gutterBottom>Transfer Money</Typography>
      <Card sx={{ mt: 3 }}>
        <CardContent>
          <Typography variant="h6">{action} of {formatCurrency(pending.amount)}</Typography>
          <Typography color="text.secondary">
            You can start a new transfer once the bank confirms what happened.
          </Typography>
        </CardContent>
      </Card>
    </Box>
  );
}

function TransferForm() {
  const { receipt, send, dismiss, draft } = usePayments();
  const restored = draft?.action === 'transfer' ? draft.data : undefined;
  const transfer = receipt?.transactionType === 'TRANSFER_OUT' ? receipt : undefined;
  const [activeStep, setActiveStep] = useState(restored ? 2 : 0);
  const [formData, setFormData] = useState<TransferRequest>(restored ?? emptyForm);
  const { data: accounts, error: accountsError, refetch } = useAccounts(restored ? 'missing' : true);
  const isPhone = useMediaQuery(useTheme().breakpoints.down('sm'));

  const fromAccount = accounts?.find((a) => a.id === formData.fromAccountId);
  const toAccount = accounts?.find((a) => a.id === formData.toAccountId);

  const isStep1Valid = formData.fromAccountId && formData.toAccountId && formData.fromAccountId !== formData.toAccountId;
  const available = fromAccount?.balance || 0;
  const hasExtraDecimals = Number(formData.amount.toFixed(2)) !== formData.amount;
  const isTooMuch = formData.amount > available;
  const exceedsLimit = formData.amount > 1_000_000;
  const isStep2Valid = formData.amount > 0 && !isTooMuch && !exceedsLimit && !hasExtraDecimals;

  const renderStepContent = () => {
    if (transfer) {
      const source = accounts?.find((account) => account.id === transfer.accountId);
      const destination = accounts?.find((account) => account.id === transfer.recipientAccountId);
      return (
        <Box sx={{ textAlign: 'center', py: 4 }}>
          <SuccessIcon sx={{ fontSize: 80, color: 'success.main', mb: 2 }} />
          <Typography variant="h5" fontWeight={600} gutterBottom>
            Transfer Successful!
          </Typography>
          <Typography color="text.secondary" sx={{ mb: 3 }}>
            {formatCurrency(transfer.amount)} has been transferred
            {source && destination ? ` from ${source.accountName} to ${destination.accountName}` : ''}.
          </Typography>
          <Button variant="contained" onClick={dismiss}>
            Make Another Transfer
          </Button>
        </Box>
      );
    }

    switch (activeStep) {
      case 0:
        return (
          <Box>
            <Typography variant="h6" fontWeight={600} gutterBottom>
              Select Accounts
            </Typography>
            <Typography color="text.secondary" sx={{ mb: 3 }}>
              Choose the source and destination accounts for your transfer
            </Typography>
            <Grid container spacing={3}>
              <Grid item xs={12} md={5}>
                <TextField
                  fullWidth
                  select
                  label="From Account"
                  value={formData.fromAccountId}
                  onChange={(e) => setFormData({ ...formData, fromAccountId: e.target.value })}
                >
                  <MenuItem value="" disabled>
                    Select source account
                  </MenuItem>
                  {accounts?.map((account) => (
                    <MenuItem key={account.id} value={account.id} disabled={account.id === formData.toAccountId}>
                      <Box>
                        <Typography>{account.accountName}</Typography>
                        <Typography variant="caption" color="text.secondary">
                          Balance: {formatCurrency(account.balance)}
                        </Typography>
                      </Box>
                    </MenuItem>
                  ))}
                </TextField>
                {fromAccount && (
                  <Paper variant="outlined" sx={{ p: 2, mt: 2 }}>
                    <Typography variant="body2" color="text.secondary">
                      Available Balance
                    </Typography>
                    <Typography variant="h5" fontWeight={700}>
                      {formatCurrency(fromAccount.balance)}
                    </Typography>
                  </Paper>
                )}
              </Grid>
              <Grid item xs={12} md={2} sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <TransferIcon sx={{ fontSize: 40, color: 'primary.main' }} />
              </Grid>
              <Grid item xs={12} md={5}>
                <TextField
                  fullWidth
                  select
                  label="To Account"
                  value={formData.toAccountId}
                  onChange={(e) => setFormData({ ...formData, toAccountId: e.target.value })}
                >
                  <MenuItem value="" disabled>
                    Select destination account
                  </MenuItem>
                  {accounts?.map((account) => (
                    <MenuItem key={account.id} value={account.id} disabled={account.id === formData.fromAccountId}>
                      <Box>
                        <Typography>{account.accountName}</Typography>
                        <Typography variant="caption" color="text.secondary">
                          Balance: {formatCurrency(account.balance)}
                        </Typography>
                      </Box>
                    </MenuItem>
                  ))}
                </TextField>
                {toAccount && (
                  <Paper variant="outlined" sx={{ p: 2, mt: 2 }}>
                    <Typography variant="body2" color="text.secondary">
                      Current Balance
                    </Typography>
                    <Typography variant="h5" fontWeight={700}>
                      {formatCurrency(toAccount.balance)}
                    </Typography>
                  </Paper>
                )}
              </Grid>
            </Grid>
          </Box>
        );

      case 1:
        return (
          <Box>
            <Typography variant="h6" fontWeight={600} gutterBottom>
              Enter Amount
            </Typography>
            <Typography color="text.secondary" sx={{ mb: 3 }}>
              Specify the amount to transfer and an optional description
            </Typography>
            <Grid container spacing={3}>
              <Grid item xs={12} md={6}>
                <TextField
                  fullWidth
                  label="Amount"
                  type="number"
                  value={formData.amount || ''}
                  onChange={(e) => setFormData({ ...formData, amount: parseFloat(e.target.value) || 0 })}
                  InputProps={{
                    startAdornment: <Typography sx={{ mr: 1 }}>$</Typography>,
                  }}
                  error={isTooMuch || exceedsLimit || hasExtraDecimals}
                  helperText={
                    isTooMuch
                      ? 'Amount exceeds available balance'
                      : exceedsLimit
                      ? 'Enter at most $1,000,000'
                      : hasExtraDecimals
                      ? 'Use at most two decimals'
                      : `Available: ${formatCurrency(available)}`
                  }
                />
              </Grid>
              <Grid item xs={12} md={6}>
                <TextField
                  fullWidth
                  label="Description (optional)"
                  value={formData.description}
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                  inputProps={{ maxLength: 500 }}
                  placeholder="e.g., Monthly savings transfer"
                />
              </Grid>
            </Grid>
          </Box>
        );

      case 2:
        return (
          <Box>
            <Typography variant="h6" fontWeight={600} gutterBottom>
              Confirm Transfer
            </Typography>
            <Typography color="text.secondary" sx={{ mb: 3 }}>
              Review the details below before confirming your transfer
            </Typography>
            <Paper variant="outlined" sx={{ p: 3 }}>
              <Grid container spacing={2}>
                <Grid item xs={12}>
                  <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 2 }}>
                    <Typography color="text.secondary">From</Typography>
                    <Typography fontWeight={600}>{fromAccount?.accountName}</Typography>
                  </Box>
                  <Divider />
                </Grid>
                <Grid item xs={12}>
                  <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 2 }}>
                    <Typography color="text.secondary">To</Typography>
                    <Typography fontWeight={600}>{toAccount?.accountName}</Typography>
                  </Box>
                  <Divider />
                </Grid>
                <Grid item xs={12}>
                  <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 2 }}>
                    <Typography color="text.secondary">Amount</Typography>
                    <Typography variant="h5" fontWeight={700} color="primary">
                      {formatCurrency(formData.amount)}
                    </Typography>
                  </Box>
                  <Divider />
                </Grid>
                {formData.description && (
                  <Grid item xs={12}>
                    <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                      <Typography color="text.secondary">Description</Typography>
                      <Typography>{formData.description}</Typography>
                    </Box>
                  </Grid>
                )}
              </Grid>
            </Paper>
            {isTooMuch && <Alert severity="warning" sx={{ mt: 3 }}>Amount exceeds available balance</Alert>}
          </Box>
        );

      default:
        return null;
    }
  };

  return (
    <Box>
      {/* Header */}
      <Box sx={{ mb: 4 }}>
        <Typography variant="h4" fontWeight={700} gutterBottom>
          Transfer Money
        </Typography>
        <Typography variant="body1" color="text.secondary">
          Move money between your accounts instantly
        </Typography>
      </Box>

      <Card>
        <CardContent sx={{ p: { xs: 2, sm: 4 } }}>
          {!transfer && (
            <Stepper activeStep={activeStep} alternativeLabel={isPhone} sx={{ mb: 4 }}>
              {steps.map((label) => (
                <Step key={label}>
                  <StepLabel>{label}</StepLabel>
                </Step>
              ))}
            </Stepper>
          )}

          {accountsError && <ErrorAlert message="Failed to load accounts" onRetry={() => refetch()} />}

          {renderStepContent()}

          {!transfer && (
            <Box sx={{ display: 'flex', justifyContent: 'space-between', mt: 4 }}>
              <Button
                disabled={activeStep === 0}
                onClick={() => setActiveStep(activeStep - 1)}
              >
                Back
              </Button>
              {activeStep === steps.length - 1 ? (
                <Button
                  variant="contained"
                  onClick={() => send({ action: 'transfer', data: formData })}
                  disabled={!isStep2Valid}
                >
                  Confirm Transfer
                </Button>
              ) : (
                <Button
                  variant="contained"
                  onClick={() => setActiveStep(activeStep + 1)}
                  disabled={activeStep === 0 ? !isStep1Valid : !isStep2Valid}
                >
                  Continue
                </Button>
              )}
            </Box>
          )}
        </CardContent>
      </Card>
    </Box>
  );
}
