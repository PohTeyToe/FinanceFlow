import { useState, type CSSProperties } from 'react';
import type { MonthlyTrend } from '../types';
import { money, monthLabel } from '../bank/format';
import { Harbor, Shoreline } from './BankArt';
import tug from '../art/tug.svg';
import './savings.css';

export default function SavingsHarbour({ rows, months }: { rows: MonthlyTrend[]; months: number }) {
  const [month, setMonth] = useState('');
  const selected = rows.find(row => row.month === month);
  const period = selected ? [selected] : rows;
  const income = period.reduce((sum, row) => sum + Math.round(row.income * 100), 0);
  const expenses = period.reduce((sum, row) => sum + Math.round(row.expenses * 100), 0);
  const saved = income - expenses;
  const percent = income ? Math.max(0, 100 * saved / income) : 0;
  const caption = saved < 0 ? 'Expenses exceeded income by ' + money(-saved / 100)
    : !income ? 'No income or expenses in this period' : 'You kept ' + Number(percent.toFixed(1)) + '% of your income';
  const index = selected ? rows.indexOf(selected) : -1;
  const travel = index < 0 || rows.length < 2 ? 50 : 20 + index * 60 / (rows.length - 1);

  return <section className="savings-harbour" aria-label="Net savings by period">
    <div className="savings-scene" style={{ '--level': percent + '%', '--x': travel + '%' } as CSSProperties}>
      <Harbor />
      <div className="savings-caption" aria-live="polite" aria-atomic="true">
        <h2>Net savings · {selected ? monthLabel(selected.month, true) : 'Last ' + months + ' months'}</h2>
        <b>{money(saved / 100)}</b>
        <p>{caption}</p>
      </div>
      <div className="savings-basin" aria-hidden="true">
        <div className="sand" /><div className="water" />
        <img src={tug} alt="" />
        <span>100%</span><span>0%</span>
      </div>
    </div>
    <div className="periods" role="group" aria-label="Show savings for">
      <button aria-pressed={!selected} onClick={() => setMonth('')}>All</button>
      {rows.map(row => <button key={row.month} aria-pressed={row === selected} aria-label={monthLabel(row.month, true)}
        onClick={() => setMonth(row.month)}>{monthLabel(row.month)}</button>)}
      <Shoreline />
    </div>
  </section>;
}
