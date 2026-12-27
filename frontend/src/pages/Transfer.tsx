import { useEffect, useRef, useState } from 'react';
import { MenuItem, Select, TextField } from '@mui/material';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAccounts } from '../hooks/useAccounts';
import { usePayments } from '../hooks/useTransactions';
import { armLoss } from '../demo/loss';
import tug from '../art/tug.svg';
import { ErrorAlert } from '../components/common';
import { Harbor, Icon, Shoreline, Stamp } from '../components/BankArt';
import { useQuery } from '@tanstack/react-query';
import { completeLedger } from '../bank/snapshot';
import { matchTransfer } from '../bank/receipt';
import { money, signedAmount } from '../bank/format';
import type { Account, Transaction, TransferRequest } from '../types';
import './transfer.css';

const demo = import.meta.env.MODE === 'demo';
const steps = ['Accounts', 'Amount', 'Confirm'];
const emptyForm: TransferRequest = { fromAccountId: '', toAccountId: '', amount: 0, description: '' };

function AccountPicker({ label, account, accounts, exclude, pick }: {
  label: 'From' | 'To';
  account?: Account;
  accounts: Account[];
  exclude: string;
  pick: (id: string) => void;
}) {
  return <div className="picker">
    <span className="field-label">{label} account</span>
    <Select fullWidth displayEmpty value={account?.id || ''} onChange={e => pick(e.target.value)}
      inputProps={{ 'aria-label': label + ' Account' }}
      renderValue={() => account ? <span className="account-name">
        <Stamp account={account} />
        <span>{account.accountName}<small>{account.accountNumber}</small></span>
      </span> : <span className="account-name placeholder" />}
      MenuProps={{ PaperProps: { sx: { maxWidth: 'min(440px, 92vw)' } } }}>
      {accounts.map(item => <MenuItem key={item.id} value={item.id} disabled={item.id === exclude}
        sx={{ gap: 1.5, whiteSpace: 'normal', overflowWrap: 'anywhere', py: 1.5 }}>
        <Stamp account={item} />
        <div>{item.accountName}<small style={{ display: 'block' }}>{item.accountNumber} · {money(item.balance)}</small></div>
      </MenuItem>)}
    </Select>
    <div className="available">{label === 'From' ? 'Available balance' : 'Current balance'}
      <strong>{account ? money(account.balance) : '—'}</strong>
    </div>
  </div>;
}

function Passage({ from, to, phase }: {
  from?: Account; to?: Account; phase: 'ready' | 'sailing' | 'fog' | 'arrived';
}) {
  return <div className={'passage ' + phase}>
    <Harbor />
    <div className="docks">
      <div className="pier" /><div className="pier" />
      <img className="carrier" alt="" src={tug} />
      {phase === 'fog' && <div className="mist" />}
    </div>
    <div className="ports">
      {[from, to].map((account, i) => <div className="port" key={i}>
        <small>{i ? 'To' : 'From'}</small>
        <strong>{account?.accountName || '—'}</strong>
        <small>{account?.accountNumber}</small>
      </div>)}
    </div>
    <Shoreline />
  </div>;
}

function LedgerProof({ receipt, accounts }: { receipt: Transaction; accounts?: Account[] }) {
  const { data, isLoading, refetch } = useQuery({
    queryKey: ['transactions', 'receipt', receipt.id],
    queryFn: async () => {
      const date = new Date(receipt.createdAt).toISOString().slice(0, 10);
      return matchTransfer(receipt, await completeLedger({ startDate: date, endDate: date })) ?? null;
    },
  });
  if (isLoading) return <p className="checking-ledger">Checking both entries…</p>;
  if (!data) return <p className="checking-ledger">We can’t see both entries yet. <button onClick={() => refetch()}>Check entries</button></p>;
  return <div className="proof">
    <h2><Icon name="check" size={19}/>Moved once</h2>
    {data.map(({ row, before, after }, i) => <div className="proof-row" key={row.id}>
      <span>{accounts?.find(a => a.id === row.accountId)?.accountName || (i ? 'To' : 'From')}</span>
      <strong className={i ? 'positive' : ''}>{signedAmount(row)}</strong>
      <span className="running-balance">
        <span className="sr-only">Before </span>{money(before)}
        <Icon name="next" size={16} /><span className="sr-only">After </span>{money(after)}
      </span>
    </div>)}
  </div>;
}

export default function Transfer() {
  const { revision, pending } = usePayments();
  if (!pending) return <TransferForm key={revision} />;
  return <PendingTransfer />;
}

function PendingTransfer() {
  const { pending, pendingNotice, waitingToSend } = usePayments();
  const { data: accounts } = useAccounts(false);
  const heading = useRef<HTMLHeadingElement>(null);
  // Confirm Transfer has just left the page, and the focus went with it
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, []);
  if (!pending) return null;

  const action = { transfer: 'Transfer', deposit: 'Deposit', withdraw: 'Withdrawal' }[pending.action];
  return <section className="crossing outcome">
    <Harbor /><Shoreline />
    <div className="ticket">
      <div className="ticket-body complete">
        <h1 ref={heading} tabIndex={-1}>{action} of {money(pending.amount)}</h1>
        <p>You can start a new transfer once the bank confirms what happened.</p>
        {pendingNotice}
      </div>
      {pending.action === 'transfer' && <Passage phase={waitingToSend ? 'ready' : pending.unreachable ? 'fog' : 'sailing'}
        from={accounts?.find(a => a.id === pending.accountId)} to={accounts?.find(a => a.id === pending.toAccountId)} />}
    </div>
  </section>;
}

function TransferForm() {
  const { receipt, send, dismiss, draft } = usePayments();
  const { data: accounts, error, refetch } = useAccounts(draft?.action === 'transfer' ? 'missing' : true);
  const restored = draft?.action === 'transfer' ? draft.data : undefined;
  const transfer = receipt?.transactionType === 'TRANSFER_OUT' ? receipt : undefined;
  const location = useLocation();
  const navigate = useNavigate();
  const [activeStep, setActiveStep] = useState(restored ? 2 : 0);
  const [formData, setFormData] = useState<TransferRequest>(restored ?? emptyForm);
  const [loseReply, setLoseReply] = useState(false);
  const stepHeading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (!accounts || restored || !location.state) return;
    const selected = accounts.find(account => account.id === location.state.from);
    if (demo && location.state.lose) {
      const from = selected && selected.balance >= 40 ? selected : accounts.find(a => a.balance >= 40);
      const to = accounts.find(a => a.id !== from?.id);
      if (from && to) {
        setFormData({ fromAccountId: from.id, toAccountId: to.id, amount: 40, description: '' });
        setLoseReply(true);
      }
    } else if (selected) {
      setFormData({ ...emptyForm, fromAccountId: selected.id });
    }
    navigate('/transfer', { replace: true, state: null });
  }, [accounts, location, navigate, restored]);

  useEffect(() => {
    stepHeading.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [activeStep, transfer]);

  const from = accounts?.find(a => a.id === (transfer?.accountId ?? formData.fromAccountId));
  const to = accounts?.find(a => a.id === (transfer?.recipientAccountId ?? formData.toAccountId));
  const amount = formData.amount;
  const available = from?.balance || 0;
  const hasExtraDecimals = Number(amount.toFixed(2)) !== amount;
  const isTooMuch = amount > available;
  const exceedsLimit = amount > 1_000_000;
  const validPair = from && to && from !== to;
  const isStep2Valid = amount > 0 && !isTooMuch && !exceedsLimit && !hasExtraDecimals;
  const confirm = () => {
    if (demo) armLoss(loseReply);
    send({ action: 'transfer', data: formData });
  };

  return <section className={'crossing' + (transfer ? ' outcome' : '')}>
    <Harbor /><Shoreline />
    {!transfer && <h1>Transfer money</h1>}
    <div className="ticket">
      {!transfer && <ol className="steps" aria-label="Transfer steps">
        {steps.map((label, i) => <li key={label} aria-current={activeStep === i ? 'step' : undefined}
          className={activeStep >= i ? 'reached' : ''}>
          <span>{activeStep > i ? <Icon name="check" size={18} /> : i + 1}</span>{label}
        </li>)}
      </ol>}
      <div className="ticket-body">
        {error && <ErrorAlert message="Failed to load accounts" onRetry={() => refetch()} />}
        {transfer ? <div className="complete" role="status">
          <span className="seal"><Icon name="check" size={32} /></span>
          <h1 ref={stepHeading} tabIndex={-1}>Transfer Successful!</h1>
          <p>{money(transfer.amount)} has been transferred{from && to ? ` from ${from.accountName} to ${to.accountName}` : ''}.</p>
          <LedgerProof receipt={transfer} accounts={accounts} />
        </div> : <>
          <h2 ref={stepHeading} tabIndex={-1}>
            {['Choose your accounts', 'How much?', 'Review your transfer'][activeStep]}
          </h2>
          {activeStep === 0 && <>
            {accounts && accounts.length < 2 && <p>You need two accounts to make a transfer. <Link to="/accounts">Open an account</Link></p>}
            <div className="picks">
              <AccountPicker label="From" account={from} accounts={accounts || []} exclude={formData.toAccountId}
                pick={fromAccountId => setFormData({ ...formData, fromAccountId })} />
              <button className="swap" disabled={!validPair} aria-label="Swap accounts" title="Swap accounts"
                onClick={() => setFormData({ ...formData, fromAccountId: to!.id, toAccountId: from!.id })}>
                <Icon name="transfer" size={24} />
              </button>
              <AccountPicker label="To" account={to} accounts={accounts || []} exclude={formData.fromAccountId}
                pick={toAccountId => setFormData({ ...formData, toAccountId })} />
            </div>
          </>}
          {activeStep === 1 && <>
            <div className="details">
              <TextField fullWidth label="Amount" type="number" value={amount || ''}
                onChange={e => setFormData({ ...formData, amount: parseFloat(e.target.value) || 0 })}
                inputProps={{ inputMode: 'decimal', step: '0.01', min: '0.01' }}
                InputProps={{ startAdornment: <span className="currency">$</span> }}
                error={isTooMuch || exceedsLimit || hasExtraDecimals || amount < 0}
                helperText={isTooMuch ? 'Amount exceeds available balance' : exceedsLimit ? 'Enter at most $1,000,000' : hasExtraDecimals
                  ? 'Use at most two decimals' : amount < 0 ? 'Enter a positive amount' : 'Available: ' + money(available)} />
              <TextField fullWidth label="Description (optional)" value={formData.description}
                onChange={e => setFormData({ ...formData, description: e.target.value })}
                inputProps={{ maxLength: 500 }} placeholder="Monthly savings transfer" />
            </div>
          </>}
          {activeStep === 2 && <>
            <div className="transfer-amount">{money(amount)}</div>
            {formData.description && <p className="note">{formData.description}</p>}
            {isTooMuch && <p role="alert">Amount exceeds available balance</p>}
          </>}
          {demo && <label className="simulate">
            <input type="checkbox" checked={loseReply} onChange={e => setLoseReply(e.target.checked)} />
            Pretend the bank’s answer gets lost
          </label>}
        </>}
      </div>
      <Passage from={from} to={to} phase={transfer ? 'arrived' : 'ready'} />
      <div className="ticket-foot">
        {transfer ? <>
          <Link to="/transactions">View transactions</Link>
          <button className="solid" onClick={dismiss}>Make Another Transfer</button>
        </> : <>
          {activeStep === 0 ? <Link to="/dashboard"><Icon name="previous" size={17} /> Dashboard</Link> :
            <button onClick={() => setActiveStep(activeStep - 1)}><Icon name="previous" size={17} /> Back</button>}
          {activeStep === 2 ?
            <button className="solid" disabled={!validPair || !isStep2Valid} onClick={confirm}>
              Confirm Transfer<Icon name="check" size={18} />
            </button> :
            <button className="solid" disabled={!validPair || (activeStep === 1 && !isStep2Valid)}
              onClick={() => setActiveStep(activeStep + 1)}>Continue <Icon name="next" size={18} /></button>}
        </>}
      </div>
    </div>
  </section>;
}
