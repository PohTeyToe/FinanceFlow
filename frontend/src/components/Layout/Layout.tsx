import { useEffect, useState } from 'react';
import { Outlet, useNavigate, useLocation } from 'react-router-dom';
import { Menu, MenuItem, Divider } from '@mui/material';
import { useAuth } from '../../hooks/useAuth';
import { useTheme } from '../../context/ThemeContext';
import DemoLabel from '../DemoLabel';
import { Icon } from '../BankArt';
import PaymentsProvider from './UnansweredTransactions';

const pages = ['Dashboard', 'Accounts', 'Transactions', 'Analytics', 'Transfer'];

export default function Layout() {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [mobile, setMobile] = useState(false);
  const { user, logout } = useAuth();
  const { mode, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const page = pathname.slice(1);
  const scenic = page === 'dashboard' || page === 'transfer';
  const close = () => setAnchor(null);
  const visit = (name: string) => {
    close();
    navigate('/' + name.toLowerCase());
  };
  useEffect(() => { window.scrollTo(0, 0); document.title = page[0].toUpperCase() + page.slice(1) + ' · FinanceFlow'; }, [page]);

  const signOut = async () => {
    close();
    await logout();
    navigate('/login');
  };

  return <div className={'bank ' + mode + (scenic ? ' scenic' : '')}>
    <DemoLabel />
    <header className="mast">
      <div className="wrap">
        <button className="brand" onClick={() => visit('Dashboard')}>
          <img src={import.meta.env.BASE_URL + 'mark.svg'} alt="" width="40" />FinanceFlow
        </button>
        <nav aria-label="Main">
          {pages.map(name => <button key={name} onClick={() => visit(name)}
            aria-current={name.toLowerCase() === page ? 'page' : undefined}>{name}</button>)}
        </nav>
        <div className="tools">
          <button className="avatar" aria-label="Profile and settings" title="Profile and settings" aria-haspopup="menu"
            onClick={e => { setMobile(false); setAnchor(e.currentTarget); }}>
            {user?.firstName?.charAt(0) || '?'}
          </button>
          <button className="mobile-menu" aria-label="Menu" aria-haspopup="menu"
            onClick={e => { setMobile(true); setAnchor(e.currentTarget); }}><Icon name="menu" size={24} /></button>
        </div>
      </div>
      <Menu open={!!anchor} anchorEl={anchor} onClose={close}
        slotProps={{ paper: { sx: { mt: 1, minWidth: 224, '& li': { gap: 1.3, minHeight: 44 } } } }}
        anchorOrigin={{ horizontal: 'right', vertical: 'bottom' }} transformOrigin={{ horizontal: 'right', vertical: 'top' }}>
        <div className="profile">{user?.firstName} {user?.lastName}<small>{user?.email}</small></div>
        <Divider />
        {mobile && pages.map(name => <MenuItem key={name} selected={name.toLowerCase() === page}
          onClick={() => visit(name)}>{name}</MenuItem>)}
        {mobile && <Divider />}
        <MenuItem onClick={() => { toggleTheme(); close(); }}><Icon name={mode === 'dark' ? 'sun' : 'moon'} />
          {mode === 'dark' ? 'Light Mode' : 'Dark Mode'}</MenuItem>
        <MenuItem onClick={signOut}><Icon name="logout" />Logout</MenuItem>
      </Menu>
    </header>
    <main>
      <PaymentsProvider key={user?.id}>
        <div className={scenic ? page : 'wrap ordinary'}><Outlet /></div>
      </PaymentsProvider>
    </main>
  </div>;
}
