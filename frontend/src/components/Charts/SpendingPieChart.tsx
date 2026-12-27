import type { SpendingByCategory } from '../../types';
import { money } from '../../bank/format';

const colors = ['#137c70', '#de603a', '#efb857', '#348899', '#7d5e79', '#83bdb1', '#cd8b65', '#406077'];
export default function SpendingPieChart({ data }: { data: SpendingByCategory[] }) {
  const total = data.reduce((sum, row) => sum + row.amount, 0);
  if (!total) return <p className="quiet">No spending data available</p>;
  let angle = 0;
  const stops = data.map((row, i) => {
    const start = angle;
    angle += 360 * row.amount / total;
    return colors[i % colors.length] + ' ' + start + 'deg ' + angle + 'deg';
  });
  return <div className="spending">
    <div className="ring" style={{ background: 'conic-gradient(' + stops.join(',') + ')' }}>
      <span>{money(total)}</span>
    </div>
    <ul>{data.map((row, i) => <li key={row.category}>
      <i aria-hidden="true" style={{ backgroundColor: colors[i % colors.length] }} />
      <span>{row.category} <small>{row.percentage.toFixed(1)}%</small></span>
      <b>{money(row.amount)}</b>
    </li>)}</ul>
  </div>;
}
