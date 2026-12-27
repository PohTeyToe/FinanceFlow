import { useRef, type PointerEvent, type CSSProperties } from 'react';
import { position, scale, days, type Tide } from '../bank/tides';
import { money } from '../bank/format';
import { Icon, Shoreline } from './BankArt';
import tug from '../art/tug.svg';
import './tide.css';

const last = days - 1;
const label = (date: string) => new Date(date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const mark = (n: number) => n % 1000000 === 0 && n ? '$' + n / 1000000 + 'm' :
  n % 1000 === 0 && n ? '$' + n / 1000 + 'k' : '$' + Number(n.toFixed(2)).toLocaleString('en-US');

export default function BalanceTide({ tide, index, onChange }: {
  tide: Tide; index: number; onChange: (day: number) => void;
}) {
  const ruler = useRef<HTMLDivElement>(null);
  const offset = useRef(0);
  const slider = useRef<HTMLDivElement>(null);
  const { ticks, height, high, low } = scale(tide);
  const { date, balance } = tide[index];
  const debt = balance < 0;
  const floor = Math.min(0, tide[low].balance);
  const ceiling = Math.max(0, tide[high].balance);
  const y = (value: number) => 100 - 100 * (value - floor) / (ceiling - floor || 1);
  const trace = tide.map((d, i) => position(i) + ',' + y(d.balance)).join(' ');
  const move = (i: number) => onChange(Math.max(0, Math.min(last, i)));
  function point(e: PointerEvent<HTMLDivElement>) {
    const { left, width } = ruler.current!.getBoundingClientRect();
    move(Math.round((e.clientX - left - offset.current) / width * last));
  }
  const stops = [['Low tide', low], ['High tide', high], ['Today', last]] as const;
  const keys: Record<string, number> = {
    ArrowLeft: index - 1, ArrowRight: index + 1, ArrowDown: index - 1, ArrowUp: index + 1,
    PageDown: index - 7, PageUp: index + 7, Home: 0, End: last,
  };
  return <div className={'tide' + (debt ? ' debt' : '')} style={{
    '--x': position(index) + '%', '--level': height(balance) + '%', '--dot': y(balance) + '%',
  } as CSSProperties}>
    <div className="basin" aria-hidden="true">
      <div className="sand" /><div className="finds" /><div className="water" />
      <div className="gauge">{ticks.map(n => <span key={n} style={{ bottom: height(n) + '%' }}>
        {debt && n ? '−' : ''}{mark(n)}</span>)}</div>
    </div>
    <div className="tide-track" role="slider" tabIndex={0} ref={slider}
      aria-label="Daily balance · 90 days" aria-valuemin={0} aria-valuemax={last} aria-valuenow={index}
      aria-valuetext={label(date) + ' UTC, ' + money(balance)}
      onKeyDown={event => {
        if (Object.prototype.hasOwnProperty.call(keys, event.key)) { event.preventDefault(); move(keys[event.key]); }
      }}
      onPointerDown={e => {
        if (!e.isPrimary || e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        e.currentTarget.focus({ preventScroll: true });
        const { left, width } = ruler.current!.getBoundingClientRect();
        offset.current = e.target instanceof HTMLImageElement ? e.clientX - left - width * index / last : 0;
        point(e);
      }}
      onPointerMove={e => { if (e.currentTarget.hasPointerCapture(e.pointerId)) point(e); }}>
      <div className="rail" ref={ruler}>
        <div className="guide" aria-hidden="true" />
        <div className="float"><img alt="" draggable="false" src={tug} /></div>
        <div className="trace" aria-hidden="true">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none">
            <polygon points={'0,100 ' + trace + ' 100,100'} fill="#a4efce" opacity=".18" />
            <polyline points={trace} vectorEffect="non-scaling-stroke" fill="none" stroke="#fff7ce" strokeWidth="2.5" strokeLinejoin="round" />
          </svg>
          <i />
          {[0, 22, 44, 67, last].map(i => <span key={i} style={{ left: position(i) + '%' }}>
            {i === last ? 'Today' : label(tide[i].date)}</span>)}
        </div>
      </div>
    </div>
    <div className="tide-controls">
      <button className="drag-hint" onClick={() => { move(index ? index - 7 : last); slider.current?.focus({ preventScroll: true }); }}>
        <Icon name="drag" size={19} />Drag the boat<span> · 90 days</span>
      </button>
      {stops.map(([title, i]) => <button key={title} aria-pressed={index === i}
        onClick={() => move(i)}>{title}</button>)}
    </div>
    <Shoreline />
  </div>;
}
