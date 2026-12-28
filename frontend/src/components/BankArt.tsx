import type { Account } from '../types';
import checking from '../art/checking.svg';
import savings from '../art/savings.svg';
import credit from '../art/credit.svg';

const icons = {
  transfer: 'M3 7h17l-4-4M21 17H4l4 4',
  deposit: 'M19 5 5 19m0-11v11h11',
  withdraw: 'M5 19 19 5M8 5h11v11',
  next: 'M4 12h16m-7-7 7 7-7 7',
  previous: 'M20 12H4m7-7-7 7 7 7',
  down: 'm6 9 6 6 6-6',
  right: 'm9 5 7 7-7 7',
  left: 'm15 5-7 7 7 7',
  menu: 'M3 5h18M3 12h18M3 19h18',
  reset: 'M3 4v6h6M3.5 10a9 9 0 1 1 1 7',
  food: 'M4 3v5q0 3 4 3t4-3V3M8 3v18M20 21V3q-5 2-4 11h4',
  shopping: 'M4 7h16l1 14H3L4 7ZM8 10V6a4 4 0 0 1 8 0v4',
  power: 'm14 2-11 12h8l-1 8 11-13h-8z',
  film: 'M3 5h18v14H3zM10 9l5 3-5 3z',
  pause: 'M8 5v14M16 5v14',
  play: 'M6 4v16l13-8z',
  check: 'm4 12 5 5L20 6',
  cross: 'M5 5l14 14M19 5 5 19',
  alert: 'M12 3 1.5 21h21L12 3Zm0 6v5m0 3v.3',
  moon: 'M21 14a9 9 0 0 1-11-11 9 9 0 1 0 11 11z',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0ZM2 12h2m16 0h2M12 2v2m0 16v2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1',
  logout: 'M10 4H4v16h6m-1-8h12m-5-5 5 5-5 5',
  receipt: 'M5 21V3l3 2 4-2 4 2 3-2v18l-3-2-4 2-4-2-3 2ZM9 10h6m-6 4h4',
  bank: 'M2 9h20L12 3 2 9ZM5 9v9m14-9v9M3 21h18m-11-3V9m4 9V9',
};

const categories: Record<string, keyof typeof icons> = {
  'Food & Dining': 'food', Shopping: 'shopping', 'Bills & Utilities': 'power',
  Entertainment: 'film', Transfer: 'transfer', Income: 'deposit',
};
export function CategoryIcon({ category }: { category?: string }) {
  return <Icon name={categories[category || ''] || 'receipt'} size={22} />;
}

export function Icon({ name, size = 20 }: { name: keyof typeof icons; size?: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="1.95" strokeLinecap="round" strokeLinejoin="round">
    <path d={icons[name]} />
  </svg>;
}

const pictures = { CHECKING: checking, SAVINGS: savings, CREDIT: credit };
export function Stamp({ account }: { account: Account }) {
  return <img alt="" className="stamp" draggable="false" src={pictures[account.accountType] || checking} />;
}

export function Harbor() {
  return <div aria-hidden="true" className="harbor">
    <div className="west" /><div className="east" />
  </div>;
}

export function Shoreline() {
  return <svg className="shoreline" viewBox="0 0 1440 33" preserveAspectRatio="none" aria-hidden="true">
    <path d="M0 16Q186 -3 421 14T934 18Q1220 -4 1440 17V34H0Z" fill="var(--paper)" />
  </svg>;
}
