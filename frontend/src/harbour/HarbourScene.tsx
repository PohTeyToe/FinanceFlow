import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import { Icon } from '../components/BankArt';
import { money } from '../bank/format';
import { GATE, type Harbour, type Way } from './engine';
import { layout, View, type Layout } from './view';
import { loadArt } from './print';
import { useCalm } from './useCalm';
import { useHarbourRoot } from './useHarbourRoot';

// The real app has no film and no made-up trouble.
const demo = import.meta.env.MODE === 'demo';
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : one.endsWith('s') ? 'es' : 's'}`;
const Cloud = () => <svg aria-hidden="true" width="22" height="16" viewBox="0 0 22 16" fill="currentColor">
  <rect x="6" width="9" height="5.4" rx="2.7" /><rect x="1" y="5.3" width="16" height="5.4" rx="2.7" /><rect x="5" y="10.6" width="16" height="5.4" rx="2.7" /></svg>;

function Headline({ words, calm }: { words: [string, string]; calm: boolean }) {
  // The old line leaves upwards while the new one comes in: one swap at a time, never two on top of each other.
  const [shown, setShown] = useState({ now: words, was: undefined as [string, string] | undefined });
  if (shown.now.join() !== words.join()) setShown({ now: words, was: calm ? undefined : shown.now });
  return <p className="say" aria-hidden="true">{[0, 1].map(i => <span className="row" key={i}>
    {shown.was && shown.was[i] !== shown.now[i] && <span className="old" key={'old' + shown.was[i]}>{shown.was[i]}</span>}
    <span className={shown.was && shown.was[i] !== shown.now[i] ? 'new' : undefined} key={shown.now[i]}>{shown.now[i]}</span>
  </span>)}</p>;
}

interface Props {
  harbour: Harbour;
  running: boolean;
  names: [string, string];
  /** What the accounts really hold, and what they held before the payment on the water. */
  balances?: [number, number];
  before?: [number, number];
  sendAmount?: number;
  /** The payment on the water was sent from here, so the harbour itself says how it goes. */
  mine?: boolean;
  disabled?: boolean;
  /** A slip of paper is open in the sky. */
  slip?: boolean;
  onPress: () => void;
  onPier?: (side: 0 | 1) => void;
  onNote?: () => void;
  onOwn?: () => void;
  children?: ReactNode;
}

/** The picture and every hand on it. The buttons are real ones, laid over the drawing. */
export default function HarbourScene({ harbour, running, names, balances, before, sendAmount, mine, disabled, slip, onPress, onPier, onNote, onOwn, children }: Props) {
  useSyncExternalStore(harbour.subscribe, harbour.snapshot);
  const calm = useCalm();
  const root = useRef<HTMLElement>(null), still = useRef<HTMLCanvasElement>(null), live = useRef<HTMLCanvasElement>(null), sky = useRef<HTMLCanvasElement>(null);
  const [place, setPlace] = useState<Layout>();
  const [view, setView] = useState<View>();
  const [paused, setPaused] = useState(false);
  const moving = running && !paused && !calm;

  useEffect(() => {
    let gone = false;
    const scale = innerWidth < 760 ? 1 : 1.2 * Math.min(2, devicePixelRatio || 1);
    // Without a canvas the words, numbers and buttons still tell the story.
    if (live.current?.getContext?.('2d')) void Promise.all([loadArt(scale), document.fonts?.load('800 40px Archivo')])
      .then(([art]) => { if (!gone) setView(new View(still.current!, live.current!, sky.current!, art)); }, () => {});
    return () => { gone = true; };
  }, []);

  useLayoutEffect(() => {
    const element = root.current!;
    const measure = () => {
      const { clientWidth, clientHeight } = element;
      if (!clientWidth || !clientHeight) return;
      const next = layout(clientWidth, clientHeight);
      if (view) { view.calm = calm; view.resize(next, devicePixelRatio); view.draw(harbour); }
      setPlace(next);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [view, calm, harbour]);

  useEffect(() => {
    if (!moving || !view) return;
    let frame = 0, last = 0, waited = false, seen = harbour.version;
    const step = (now: number) => {
      frame = requestAnimationFrame(step);
      if (last) {
        harbour.update(Math.min(.05, (now - last) / 1000));
        // New words and a new picture in one frame is too much for a slow phone. The picture follows one frame later.
        const told = harbour.version !== seen;
        seen = harbour.version;
        if (!told || waited) view.draw(harbour);
        waited = told && !waited;
      }
      last = now;
    };
    const run = () => { cancelAnimationFrame(frame); last = 0; if (!document.hidden) frame = requestAnimationFrame(step); };
    run();
    document.addEventListener('visibilitychange', run);
    return () => { cancelAnimationFrame(frame); document.removeEventListener('visibilitychange', run); };
  }, [moving, view, harbour]);

  // Less motion: one finished picture after each thing somebody does, and none in between.
  const picture = (act: () => void) => {
    act();
    if (!moving) { harbour.settle(() => harbour.resting); view?.draw(harbour); }
  };
  useEffect(() => {
    if (!calm) return;
    if (harbour.t < 1 && !harbour.pay.own && !harbour.order) { harbour.show('answer'); harbour.press(false); }
    harbour.settle(() => harbour.resting);
    view?.draw(harbour);
  }, [calm, view, harbour]);
  useEffect(() => {
    if (moving || !view) return;
    if (calm) harbour.settle(() => harbour.resting);
    view.draw(harbour);
  });

  const { pay, words } = harbour;
  useHarbourRoot(!place || place.short ? 'short' : place.tall ? 'tall' : 'wide', pay.own ? mine ? 'mine' : 'elsewhere' : undefined);
  const from = useRef(0);
  const L = place;
  const box = (left: number, top: number, width: number, height: number): CSSProperties => ({ left, top, width, height });
  const way = (name: Way) => {
    if (!L) return undefined;
    const at = (name === 'out' ? L.out : L.back)(.5);
    return { left: at.x, top: at.y + (name === 'out' ? 16 : 11) * L.u } as CSSProperties;
  };
  const cut = (name: Way) => demo && <button className={'fog ' + name} style={way(name)} aria-pressed={harbour.fog[name].on}
    aria-label={name === 'out' ? 'Fog on the way out: stop the money' : 'Fog on the way back: stop the news'}
    onClick={() => picture(() => harbour.cut(name))}>
    {name === 'back' && <Icon name="previous" size={15} />}<Cloud />{name === 'out' ? 'Stop the money' : 'Stop the news'}{name === 'out' && <Icon name="next" size={15} />}
  </button>;
  const [near, far] = (before && !harbour.landed ? before : balances) ?? harbour.accounts.map(a => a.balance) as [number, number];
  const stranger = harbour.round === 'note' && !pay.own;
  const receiver = harbour.order?.to.accountName ?? 'A stranger';
  const purse = (side: 0 | 1, value: number) => {
    const name = side && stranger ? receiver : names[side];
    const inside = <><span>{name}</span>{!(side && stranger) && <b>{money(value)}</b>}</>;
    return <button className={'purse ' + (side ? 'far' : 'near')} disabled={!onPier} onClick={() => onPier?.(side)}
      aria-label={`Open ${names[side]}, ${money(value)}`}>
      {inside}
      {harbour.landed && !calm && <i key={pay.key} aria-hidden="true">{(side ? '+' : '−') + money(harbour.value).replace(/\.00$/, '')}</i>}
    </button>;
  };

  return <section ref={root} className={'harbour' + (L ? L.tall ? ' tall' : L.short ? ' short' : ' wide' : '') + (harbour.pull.want > .3 ? ' apart' : '') + (slip ? ' slipped' : '')} aria-label="The harbour"
    style={L && { '--u': L.u + 'px', '--quay': L.quay + 'px', '--pier': L.pier + 'px', '--deck': L.deck + 'px', '--floor': L.floor + 'px' } as CSSProperties}>
    <canvas ref={still} aria-hidden="true" /><canvas ref={live} aria-hidden="true" /><canvas ref={sky} aria-hidden="true" />
    <div className="words">
      <Headline words={words} calm={calm} />
      <p className="what">A small bank where money moves once.</p>
    </div>
    {demo && <>{cut('back')}{cut('out')}</>}
    {purse(0, near)}{purse(1, far)}
    {L && <button className="box" hidden={!harbour.sides} aria-label="Pull the crate apart: both sides of the payment"
      aria-expanded={harbour.pull.want > .5}
      style={box(L.berth - L.crate * .85, L.pierDeck - L.crate * 1.35, L.crate * 1.7, L.crate * 1.5)}
      onPointerDown={e => { if (e.button) return; e.currentTarget.setPointerCapture(e.pointerId); from.current = e.clientX; picture(() => harbour.hold(.14)); }}
      onPointerMove={e => { if (harbour.pull.held) picture(() => harbour.hold(.14 + Math.abs(e.clientX - from.current) / (L.tall ? 130 : 240))); }}
      onPointerUp={() => picture(() => harbour.release())} onPointerCancel={() => picture(() => harbour.release())}
      onKeyDown={e => {
        if (!['Enter', ' ', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
        e.preventDefault();
        const open = e.key === 'ArrowLeft' ? 1 : e.key === 'ArrowRight' ? 0 : harbour.pull.want > .5 ? 0 : 1;
        picture(() => { harbour.hold(open); harbour.release(4); });
      }} />}
    <div className="desk">
      <button disabled={disabled} aria-disabled={!!harbour.order && !harbour.order.allowed || undefined}
        className={'send' + (harbour.down ? ' down' : '') + (harbour.waiting ? ' waiting' : pay.answered >= 0 ? ' sent' : '')}
        onKeyDown={e => { if (e.repeat) e.preventDefault(); }}
        onPointerDown={e => { if (!e.button) picture(onPress); }}
        onClick={e => { if (!e.detail) picture(onPress); }}>
        <span className="face">Send {money(sendAmount ?? (stranger && !harbour.order ? harbour.amount : harbour.value)).replace(/\.00$/, '')}
          <svg className="mark" viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="11" /><path d="M7 17l6 6 12-14" /></svg></span>
        {harbour.down > 0 && !calm && <span className="ripple" key={pay.presses} />}
      </button>
      {(demo || pay.presses > 0) && <p className="count"><b key={'p' + pay.presses}>{plural(pay.presses, 'press')}</b> · <b key={'m' + harbour.moved} className={harbour.moved ? 'paid' : ''}>{plural(harbour.moved, 'payment')}</b></p>}
      {onOwn && <button className="own" onClick={onOwn}>Other amount</button>}
    </div>
    {onNote && L && stranger && !harbour.order && <button className="note" style={{ left: L.out(GATE).x + L.length * .74, top: L.near - L.length * .5 }} onClick={onNote}>Try to get it out</button>}
    {!calm && <button className="pause" aria-label={paused ? 'Play' : 'Pause'} aria-pressed={paused} onClick={() => setPaused(!paused)}>
      <Icon name={paused ? 'play' : 'pause'} size={18} /></button>}
    <p className="sr-only" role="status">{pay.touched || calm ? `${words.join(' ')} ${plural(pay.presses, 'press')}, ${plural(harbour.moved, 'payment')}.` : ''}</p>
    {children}
  </section>;
}
