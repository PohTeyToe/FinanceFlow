import { useRef, type PointerEvent, type CSSProperties } from 'react';
import { dayLabel, position, scale, days, type Tide } from '../bank/tides';
import type useTidePlayback from '../hooks/useTidePlayback';
import { money } from '../bank/format';
import { Icon, Shoreline } from './BankArt';
import tug from '../art/tug.svg';
import './tide.css';

const last = days - 1;
export default function BalanceTide({ tide, playback }: {
  tide: Tide; playback: ReturnType<typeof useTidePlayback>;
}) {
  const { index, select, playing, reduced, toggle, paused } = playback;
  const ruler = useRef<HTMLDivElement>(null);
  const offset = useRef(0);
  const touch = useRef<{ x: number; y: number; day: number; swipe?: 'across' | 'scroll' }>();
  const { height, high, low } = scale(tide);
  const { date, balance } = tide[index];
  const debt = balance < 0;
  const y = (value: number) => 100 - height(value);
  const trace = tide.map((d, i) => position(i) + ',' + y(d.balance)).join(' ');
  const move = (i: number) => select(Math.max(0, Math.min(last, i)));
  function point(e: PointerEvent<HTMLDivElement>) {
    const { left, width } = ruler.current!.getBoundingClientRect();
    move(Math.round((e.clientX - left - offset.current) / width * last));
  }
  const stops = [['Lowest', low], ['Highest', high], ['Today', last]] as const;
  const keys: Record<string, number> = {
    ArrowLeft: index - 1, ArrowRight: index + 1, ArrowDown: index - 1, ArrowUp: index + 1,
    PageDown: index - 7, PageUp: index + 7, Home: 0, End: last,
  };
  return <div className={'tide' + (playing ? ' playing' : '') + (debt ? ' debt' : '')} style={{
    '--x': position(index) + '%', '--level': height(balance) + '%', '--dot': y(balance) + '%',
  } as CSSProperties}>
    <div className="basin" aria-hidden="true">
      <div className="sand" /><div className="finds" /><div className="water" />
    </div>
    <div className="tide-track" role="slider" tabIndex={0}
      aria-label="Daily balance · 90 days" aria-valuemin={0} aria-valuemax={last} aria-valuenow={index}
      aria-valuetext={dayLabel(date) + ', ' + money(balance)}
      onKeyDown={event => {
        if (Object.prototype.hasOwnProperty.call(keys, event.key)) { event.preventDefault(); move(keys[event.key]); }
      }}
      onPointerDown={e => {
        if (!e.isPrimary || e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        const boat = e.target instanceof HTMLImageElement;
        const { left, width } = ruler.current!.getBoundingClientRect();
        offset.current = boat ? e.clientX - left - width * index / last : 0;
        if (e.pointerType === 'touch') {
          // Grabbing the boat stops it immediately. A touch on the water
          // could still be a scroll, so wait for a tap or horizontal drag.
          touch.current = { x: e.clientX, y: e.clientY, day: index };
          if (boat) select(index);
        } else {
          e.preventDefault();
          point(e);
        }
      }}
      onPointerMove={e => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
        const start = touch.current;
        if (start && !start.swipe) {
          const dx = Math.abs(e.clientX - start.x), dy = Math.abs(e.clientY - start.y);
          if (Math.max(dx, dy) < 7) return;
          start.swipe = dx > dy ? 'across' : 'scroll';
        }
        if (!start || start.swipe === 'across') {
          playback.drag();
          point(e);
        }
      }}
      onPointerUp={e => {
        if (!e.isPrimary || !touch.current) return;
        const { x, y, swipe } = touch.current;
        if (swipe === 'across' || (!swipe && Math.abs(e.clientY - y) <= Math.max(7, Math.abs(e.clientX - x)))) point(e);
        touch.current = undefined;
      }}
      onPointerCancel={e => {
        if (!e.isPrimary || !touch.current) return;
        if (touch.current.swipe === 'across') move(touch.current.day);
        touch.current = undefined;
      }}>
      <div className="rail" ref={ruler}>
        <div className="guide" aria-hidden="true" />
        <div className="float"><img alt="" draggable="false" src={tug} /></div>
        {(playback.event || playback.hint) && <span aria-hidden="true"
          className={'tide-caption' + (height(balance) < 44 ? ' above' : '')}>
          {playback.event || '↔ Drag the boat'}
        </span>}
        <div className="trace" aria-hidden="true">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none">
            <polygon points={'0,100 ' + trace + ' 100,100'} fill="#a4efce" opacity=".18" />
            <polyline points={trace} vectorEffect="non-scaling-stroke" fill="none" stroke="#fff7ce" strokeWidth="2.5" strokeLinejoin="round" />
          </svg>
          <i />
          {[0, 22, 44, 67, last].map(i => <span key={i} style={{ left: position(i) + '%' }}>
            {i === last ? 'Today' : dayLabel(tide[i].date)}</span>)}
        </div>
      </div>
    </div>
    <div className="tide-controls">
      {!reduced && <button className="playback" onClick={toggle}
        onKeyDown={e => { if (e.key === ' ' || e.key === 'Enter') e.stopPropagation(); }}>
        <Icon name={playing ? 'pause' : paused ? 'play' : 'reset'} size={16} />{playing ? 'Pause' : paused ? 'Resume' : 'Play again'}
      </button>}
      {stops.map(([title, i]) => <button key={title} aria-pressed={playback.active === title}
        onClick={() => select(i, title)}>{title}</button>)}
    </div>
    <Shoreline />
  </div>;
}
