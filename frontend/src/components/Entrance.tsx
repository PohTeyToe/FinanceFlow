import { useEffect, type ReactNode } from 'react';
import { useTheme } from '@mui/material';
import { Harbor, Shoreline } from './BankArt';
import DemoLabel from './DemoLabel';

export default function Entrance({ children, title }: { children: ReactNode; title: string }) {
  const mode = useTheme().palette.mode;
  useEffect(() => { document.title = title + ' · FinanceFlow'; }, [title]);
  return <div className={'bank scenic entrance ' + mode}>
    <header className="mast"><div className="wrap">
      <div className="brand"><img src={import.meta.env.BASE_URL + 'mark.svg'} alt="" width="40" />FinanceFlow</div>
      <DemoLabel />
    </div></header>
    <main>
      <Harbor /><Shoreline />
      <section className="entry-form">
        <h1>{title}</h1>
        {children}
      </section>
    </main>
  </div>;
}
