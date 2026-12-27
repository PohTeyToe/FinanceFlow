import { Link } from 'react-router-dom';
import type { Account } from '../../types';
import { money } from '../../bank/format';
import { Icon, Stamp } from '../BankArt';

interface AccountCardProps {
  account: Account;
  onEdit: () => void;
  onDelete: () => void;
}

export default function AccountCard({ account, onEdit, onDelete }: AccountCardProps) {
  return <article className="account-entry">
    <Stamp account={account} />
    <div><h2>{account.accountName}</h2>
      <p>{account.accountType.toLowerCase()} · {account.accountNumber}</p></div>
    <strong>{money(account.balance)}</strong>
    <div className="manage">
      <Link to={'/transactions?account=' + encodeURIComponent(account.id)}>Activity <Icon name="next" size={16}/></Link>
      <button onClick={onEdit}>Edit</button><button onClick={onDelete}>Deactivate</button>
    </div>
  </article>;
}
