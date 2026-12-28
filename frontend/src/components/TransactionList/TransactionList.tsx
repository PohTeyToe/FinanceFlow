import type { Account, Transaction } from '../../types';
import { description, format, isIncoming, signedAmount } from '../../bank/format';
import { CategoryIcon } from '../BankArt';

interface TransactionListProps {
  transactions: Transaction[];
  accounts?: Account[];
  showDate?: boolean;
}

export default function TransactionList({ transactions, accounts, showDate = true }: TransactionListProps) {
  if (!transactions.length) return <p className="quiet" role="status">No transactions found</p>;
  return <ul className="entries">
    {transactions.map(transaction => {
      const type = transaction.transactionType;
      const incoming = isIncoming(transaction);
      const account = accounts?.find(a => a.id === transaction.accountId);
      return <li key={transaction.id}>
        <span className={'entry-icon ' + type}>
          <CategoryIcon category={transaction.category} />
        </span>
        <div><strong>{description(transaction)}</strong>
          <small>{showDate ? format(new Date(transaction.createdAt), 'MMM dd, yyyy • h:mm a') : transaction.referenceNumber}</small></div>
        <div className="entry-account">{account?.accountName}
          <small>{transaction.category || type.toLowerCase().replace('_', ' ')}</small>
        </div>
        <div className="entry-value">
          <strong className={incoming ? 'positive' : ''}>{signedAmount(transaction)}</strong>
          <small className={import.meta.env.MODE === 'demo' && transaction.status === 'COMPLETED' ? 'sr-only' : ''}>{transaction.status.toLowerCase()}</small>
        </div>
      </li>;
    })}
  </ul>;
}
