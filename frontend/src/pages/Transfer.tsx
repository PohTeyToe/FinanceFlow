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
  Snackbar,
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
import { useTransfer, useUnansweredTransfers } from '../hooks/useTransactions';
import { describeError } from '../services/api';
import { isSameTransfer, NoAnswerError } from '../services/unansweredTransfers';
import { ErrorAlert } from '../components/common';
import type { TransferRequest } from '../types';

const steps = ['Select Accounts', 'Enter Amount', 'Confirm'];

const emptyForm: TransferRequest = { fromAccountId: '', toAccountId: '', amount: 0, description: '' };

// The warning at the top of the page can push the message by the button off a phone's screen
const bringIntoView = (element: HTMLElement | null) => element?.scrollIntoView({ block: 'center' });

export default function Transfer() {
  const [activeStep, setActiveStep] = useState(0);
  const [formData, setFormData] = useState<TransferRequest>(emptyForm);
  const [error, setError] = useState('');
  const [snackbar, setSnackbar] = useState({ open: false, message: '' });
  const [transferComplete, setTransferComplete] = useState(false);

  const { data: accounts, error: accountsError, refetch } = useAccounts();
  const transfer = useTransfer();
  // Set when this form was sent before and may have gone through. Confirming it again finishes that transfer.
  const unanswered = useUnansweredTransfers().find((sent) => !sent.pending && isSameTransfer(formData, sent));
  const isPhone = useMediaQuery(useTheme().breakpoints.down('sm'));

  const fromAccount = accounts?.find((a) => a.id === formData.fromAccountId);
  const toAccount = accounts?.find((a) => a.id === formData.toAccountId);

  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
    }).format(amount);
  };

  const handleNext = () => {
    setActiveStep((prev) => prev + 1);
  };

  const handleBack = () => {
    setError('');
    setActiveStep((prev) => prev - 1);
  };

  const handleSubmit = async () => {
    setError('');
    try {
      await transfer.mutateAsync({ data: formData, promised: unanswered });
      setTransferComplete(true);
      setSnackbar({ open: true, message: 'Transfer completed successfully' });
    } catch (err) {
      const reason = describeError(err, 'The bank refused it.');
      if (err instanceof NoAnswerError) {
        // Shown only once the record of it is gone. Until then the message by the button says it's safe.
        setError('This transfer may already have gone through. Check your transactions first: confirming it now makes a new one.');
      } else if (reason.startsWith('Insufficient funds')) {
        setError("The transfer wasn't made: there isn't enough money in that account.");
      } else {
        setError(`The transfer wasn't made. ${reason}`);
      }
    }
  };

  const handleReset = () => {
    setActiveStep(0);
    setFormData(emptyForm);
    setTransferComplete(false);
  };

  const isStep1Valid = formData.fromAccountId && formData.toAccountId && formData.fromAccountId !== formData.toAccountId;
  const available = fromAccount?.balance || 0;
  const hasExtraDecimals = Number(formData.amount.toFixed(2)) !== formData.amount;
  // The balance may already be without an unanswered transfer, so it can't rule out sending that one again
  const isTooMuch = !unanswered && formData.amount > available;
  const isStep2Valid = formData.amount > 0 && !isTooMuch && !hasExtraDecimals;

  const renderStepContent = () => {
    if (transferComplete) {
      return (
        <Box sx={{ textAlign: 'center', py: 4 }}>
          <SuccessIcon sx={{ fontSize: 80, color: 'success.main', mb: 2 }} />
          <Typography variant="h5" fontWeight={600} gutterBottom>
            Transfer Successful!
          </Typography>
          <Typography color="text.secondary" sx={{ mb: 3 }}>
            {formatCurrency(formData.amount)} has been transferred from {fromAccount?.accountName} to {toAccount?.accountName}
          </Typography>
          <Button variant="contained" onClick={handleReset}>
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
                  error={isTooMuch || hasExtraDecimals}
                  helperText={
                    isTooMuch
                      ? 'Amount exceeds available balance'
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
            {!unanswered && !isTooMuch && (
              <Alert severity="info" sx={{ mt: 3 }}>
                After this transfer, your balances will be:
                <Box sx={{ mt: 1 }}>
                  <Typography variant="body2">
                    {fromAccount?.accountName}: {formatCurrency((fromAccount?.balance || 0) - formData.amount)}
                  </Typography>
                  <Typography variant="body2">
                    {toAccount?.accountName}: {formatCurrency((toAccount?.balance || 0) + formData.amount)}
                  </Typography>
                </Box>
              </Alert>
            )}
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
          {!transferComplete && (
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

          {unanswered && activeStep === steps.length - 1 && !transferComplete && (
            <Alert ref={bringIntoView} severity="warning" sx={{ mt: 3 }}>
              The bank didn't answer, so this transfer may already have gone through. You can safely press Confirm
              Transfer again: it won't be made twice.
            </Alert>
          )}

          {error && !unanswered && !transferComplete && (
            <Alert severity="error" sx={{ mt: 3 }}>
              {error}
            </Alert>
          )}

          {!transferComplete && (
            <Box sx={{ display: 'flex', justifyContent: 'space-between', mt: 4 }}>
              <Button
                disabled={activeStep === 0}
                onClick={handleBack}
              >
                Back
              </Button>
              {activeStep === steps.length - 1 ? (
                <Button
                  variant="contained"
                  onClick={handleSubmit}
                  disabled={transfer.isPending}
                >
                  {transfer.isPending ? 'Processing...' : 'Confirm Transfer'}
                </Button>
              ) : (
                <Button
                  variant="contained"
                  onClick={handleNext}
                  disabled={activeStep === 0 ? !isStep1Valid : !isStep2Valid}
                >
                  Continue
                </Button>
              )}
            </Box>
          )}
        </CardContent>
      </Card>

      {/* Snackbar */}
      <Snackbar
        open={snackbar.open}
        autoHideDuration={4000}
        onClose={() => setSnackbar({ ...snackbar, open: false })}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        <Alert
          onClose={() => setSnackbar({ ...snackbar, open: false })}
          severity="success"
          sx={{ width: '100%' }}
        >
          {snackbar.message}
        </Alert>
      </Snackbar>
    </Box>
  );
}
