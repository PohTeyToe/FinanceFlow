import { format } from 'date-fns';
import type { Account, Transaction } from '../../types';
import { description, isIncoming } from '../../bank/format';
import { Icon } from '../BankArt';

interface TransactionListProps {
  transactions: Transaction[];
  accounts?: Account[];
  showDate?: boolean;
}

export default function TransactionList({ transactions, accounts, showDate = true }: TransactionListProps) {
  if (!transactions.length) return <p className="quiet" role="status">No transactions found</p>;
  return <ul className="entries">
    {transactions.map(row => {
      const type = row.transactionType;
      const incoming = isIncoming(row);
      const account = accounts?.find(a => a.id === row.accountId);
      const amount = new Intl.NumberFormat('en-US', { style: 'currency', currency: row.currency || 'USD' });
      return <li key={row.id}>
        <span className={'entry-icon ' + type}>
          <Icon name={type === 'DEPOSIT' ? 'deposit' : type === 'WITHDRAWAL' ? 'withdraw' : 'transfer'} />
        </span>
        <div><strong>{description(row)}</strong>
          <small>{showDate ? format(new Date(row.createdAt), 'MMM d, yyyy · h:mm a') : row.referenceNumber}</small></div>
        <div className="entry-account">{account?.accountName}
          <small>{row.category || type.toLowerCase().replace('_', ' ')}</small>
        </div>
        <div className="entry-value">
          <strong className={incoming ? 'positive' : ''}>{incoming ? '+' : '-'}{amount.format(Math.abs(row.amount))}</strong>
          <small>{row.status.toLowerCase()}</small>
        </div>
      </li>;
    })}
  </ul>;
}
