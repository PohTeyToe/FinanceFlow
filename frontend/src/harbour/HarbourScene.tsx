import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type AnimationEvent, type CSSProperties, type ReactNode } from 'react';
import { Icon } from '../components/BankArt';
import { money } from '../bank/format';
import { rounds, type Harbour, type Way } from './engine';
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
  // Once both lines have moved, the old one goes for good.
  const moved = (e: AnimationEvent<HTMLParagraphElement>) => {
    if (e.currentTarget.getAnimations?.({ subtree: true }).every(a => a.playState === 'finished')) setShown(({ now }) => ({ now, was: undefined }));
  };
  return <p className="say" aria-hidden="true" onAnimationEnd={moved}>{[0, 1].map(i => <span className="row" key={i}>
    {shown.was && shown.was[i] !== shown.now[i] && <span className="old" key={'old' + shown.was[i]}>{shown.was[i]}</span>}
    <span className={shown.was && shown.was[i] !== shown.now[i] ? 'new' : undefined} key={shown.now[i]}>{shown.now[i]}</span>
  </span>)}</p>;
}

/** What stands on a pier: a name, and either a real balance or only what this payment does there. */
export interface Pier { name: string; balance?: number; open?: () => void }
interface Props {
  harbour: Harbour;
  piers: [Pier, Pier];
  /** The payment on stage was sent from here, so the harbour itself says how it goes. */
  mine?: boolean;
  disabled?: boolean;
  /** A slip of paper is open in the sky. */
  slip?: boolean;
  /** Everything the visitor holds, from the same accounts as every other page. */
  total: number;
  sendLabel?: string;
  onPress: () => void;
  onAccounts: () => void;
  onAsk?: () => void;
  own?: { label: string; open: () => void };
  children?: ReactNode;
}

const Robot = () => <svg className="robot" viewBox="0 0 64 78" aria-hidden="true">
  <path d="M32 13V5" stroke="#0a2333" strokeWidth="4" /><circle cx="32" cy="5" r="4.5" fill="#f0b04a" stroke="#0a2333" strokeWidth="2.5" />
  <rect x="8" y="13" width="48" height="33" rx="9" fill="#f6efdb" stroke="#0a2333" strokeWidth="4" /><rect x="15" y="21" width="34" height="16" rx="7" fill="#0d2c40" />
  <circle cx="25" cy="29" r="3.6" fill="#ffdc63" /><circle cx="39" cy="29" r="3.6" fill="#ffdc63" /><rect x="15" y="48" width="34" height="22" rx="6" fill="#2fa197" stroke="#0a2333" strokeWidth="4" />
  <path d="M15 56L5 62M49 56l9-8" stroke="#0a2333" strokeWidth="5" strokeLinecap="round" /><path d="M22 71v6M42 71v6" stroke="#0a2333" strokeWidth="6" /></svg>;
const House = () => <svg aria-hidden="true" width="24" height="22" viewBox="0 0 24 22"><path d="M12 0 24 10H0z" fill="#e08a5b" /><path d="M3 10h18v12H3z" fill="#f6efdb" /><path d="M6 13h4v4H6zm8 0h4v4h-4z" fill="#f0b04a" /><path d="M10 18h4v4h-4z" fill="#0d2c40" /></svg>;
const sums = (n: number) => money(n).replace(/\.00$/, '');

/** The picture and every hand on it. The buttons are real ones, laid over the drawing. */
export default function HarbourScene({ harbour, piers, mine, disabled, slip, total, sendLabel, onPress, onAccounts, onAsk, own, children }: Props) {
  useSyncExternalStore(harbour.subscribe, harbour.snapshot);
  const calm = useCalm();
  const root = useRef<HTMLElement>(null), airs = useRef<HTMLDivElement>(null), still = useRef<HTMLCanvasElement>(null), live = useRef<HTMLCanvasElement>(null), cheer = useRef<HTMLCanvasElement>(null), sky = useRef<HTMLCanvasElement>(null);
  const [place, setPlace] = useState<Layout>();
  const [view, setView] = useState<View>();
  const [paused, setPaused] = useState(false);
  const moving = !paused && !calm;

  useEffect(() => {
    let gone = false;
    const scale = innerWidth < 760 ? 1 : 1.2 * Math.min(2, devicePixelRatio || 1);
    // Without a canvas the words, numbers and buttons still tell the story.
    if (live.current?.getContext?.('2d')) void Promise.all([loadArt(scale), document.fonts?.load('800 40px Archivo')])
      .then(([art]) => { if (!gone) setView(new View([...airs.current!.querySelectorAll('canvas')], still.current!, live.current!, sky.current!, cheer.current!, art)); }, () => {});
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

  // Without motion there is one finished picture after each thing somebody does, and none in between. A paused film
  // stays where it is, but a payment somebody sends still gets where it is going.
  const picture = (act: () => void) => { act(); if (!moving) stand(); };
  const stand = () => {
    // Never stop between two payments, with one still written on the quay and the other already coming in.
    if (harbour.turning) harbour.settle(() => !harbour.turning, 1);
    if (calm || !harbour.filming) harbour.settle(() => harbour.resting);
    view?.draw(harbour);
  };
  useEffect(() => {
    if (moving) return;
    // Only the sample shows a payment nobody has made, and it is the film's.
    if (calm && harbour.filming && !harbour.pay.presses) harbour.press(false);
    stand();
  });

  const { told, record } = harbour, { pay, words, presses, payments, state } = told;
  const known = payments !== undefined, film = harbour.filming;
  useHarbourRoot(!place || place.short ? 'short' : place.tall ? 'tall' : 'wide', pay.kind !== 'yours' ? undefined : mine ? 'mine' : 'elsewhere');
  const from = useRef(0), pulled = useRef(false);
  const L = place;
  const box = (left: number, top: number, width: number, height: number): CSSProperties => ({ left, top, width, height });
  const way = (name: Way) => {
    if (!L) return undefined;
    const at = (name === 'out' ? L.out : L.back)(.5);
    return { left: at.x, top: at.y + (name === 'out' ? 16 : 11) * L.u } as CSSProperties;
  };
  const cut = (name: Way) => demo && <button className={'fog ' + name} style={way(name)} data-on={harbour.fog[name].on || undefined}
    onClick={() => picture(() => harbour.cut(name))}>
    {name === 'back' && <Icon name="previous" size={15} />}<Cloud />{harbour.fog[name].on ? 'Let' : name === 'out' ? 'Delay' : 'Lose'} the {name === 'out' ? 'money' : 'reply'}{harbour.fog[name].on && ' through'}{name === 'out' && <Icon name="next" size={15} />}
  </button>;
  const sum = sums(told.value);
  // Until the answer is home, the near side has a question mark. An example has no account behind it, so it shows only what it moves.
  const purse = (side: 0 | 1) => {
    const { name, balance, open } = piers[side], delta = (side ? '+' : '−') + sum;
    const real = balance !== undefined;
    const inside = <><span>{name}{open && <small> <em>90 days</em> ›</small>}</span>
      {real ? <b>{money(balance)}{!known && <u>?</u>}</b> : presses > 0 && state !== 'barred' && pay.state !== 'refused' && <b className={known ? 'moved' : ''}>{delta}{!known && <u>?</u>}</b>}
      {real && !calm && !!payments && <i key={pay.key} aria-hidden="true">{delta}</i>}
      {real && !side && harbour.handover && !payments && <i className="hand" key={'hand' + pay.key}>Now your own accounts</i>}</>;
    const props = { className: 'purse ' + (side ? 'far' : 'near') + (known ? '' : ' open') };
    return open ? <button {...props} onClick={open} aria-label={`${name}, ${money(balance ?? 0)}${known ? '' : ', not known yet'}. Open 90 days`}>{inside}</button> : <div {...props}>{inside}</div>;
  };
  // Zero payments would be wrong if another one came first.
  const made = pay.outrun ? 'not sent' : known ? plural(payments, 'payment') : undefined;
  const tally = `${plural(presses, 'press')}, ${made ?? 'payment not known yet'}.`;

  return <section ref={root} className={'harbour' + (L ? L.tall ? ' tall' : L.short ? ' short' : ' wide' : '') + (harbour.apart ? ' apart' : '') + (slip ? ' slipped' : '') + (pay.kind === 'whatif' ? ' whatif' : '')} aria-label="The harbour"
    style={L && { '--u': L.u + 'px', '--quay': L.quay + 'px', '--pier': L.pier + 'px', '--deck': L.deck + 'px', '--floor': L.floor + 'px' } as CSSProperties}>
    <div className="airs" ref={airs} aria-hidden="true">{rounds.map((round, i) => <canvas key={round} className={i <= rounds.indexOf(harbour.round) ? 'now' : undefined} />)}</div>
    <canvas ref={still} aria-hidden="true" /><canvas ref={cheer} className={'cheer' + (state === 'sent' ? ' lit' : '')} aria-hidden="true" />
    <canvas ref={live} aria-hidden="true" key="live" /><canvas ref={sky} aria-hidden="true" />{harbour.cuts > 0 && <i className="dip" key={harbour.cuts} aria-hidden="true" />}
    <div className="words">
      <Headline words={words} calm={calm} />
      <p className="what">{film && record.presses > 0 ? `You: ${plural(record.presses, 'press')}, ${plural(record.payments, 'payment')}. This is the example again.`
        : pay.kind === 'whatif' ? 'Only an example. Nothing of yours moves.' : 'A small bank where money moves once.'}</p>
    </div>
    {pay.kind === 'whatif' && harbour.phase !== 'incoming' && L && <div className="ai" style={L.tall ? { right: 18 * L.u, top: 60 * L.u, height: 46 * L.u } : { left: L.shed - (L.short ? 100 : 142) * L.u, bottom: L.H - L.deck, height: (L.short ? 56 : 92) * L.u }}><Robot /></div>}
    {pay.kind !== 'whatif' && <>{cut('back')}{cut('out')}</>}
    {purse(0)}{purse(1)}
    {L && <button className="box" hidden={!known || !harbour.landed || !pay.sides} aria-label="Pull the crate apart: both sides of the payment"
      aria-expanded={harbour.pull.want > .5}
      style={box(L.berth - L.crate * .85, L.pierDeck - L.crate * 1.35, L.crate * 1.7, L.crate * 1.5)}
      onPointerDown={e => { if (e.button) return; e.currentTarget.setPointerCapture(e.pointerId); from.current = e.clientX; pulled.current = harbour.pull.want > .5; picture(() => harbour.hold(.3)); }}
      onPointerMove={e => { if (harbour.pull.held) { const far = Math.abs(e.clientX - from.current); if (far > 6) picture(() => harbour.hold(.3 + far / (L.tall ? 130 : 240))); } }}
      onPointerUp={e => {
        // A tap opens it for a while, a second tap closes it, and a pull lets go like a spring.
        const tap = Math.abs(e.clientX - from.current) <= 6;
        picture(() => { if (tap) harbour.hold(pulled.current ? 0 : 1); harbour.release(tap ? 4 : 1.4); });
      }} onPointerCancel={() => picture(() => harbour.release())}
      onKeyDown={e => {
        if (!['Enter', ' ', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
        e.preventDefault();
        const open = e.key === 'ArrowLeft' ? 1 : e.key === 'ArrowRight' ? 0 : harbour.pull.want > .5 ? 0 : 1;
        picture(() => { harbour.hold(open); harbour.release(4); });
      }}><span aria-hidden="true">‹</span><span aria-hidden="true">›</span></button>}
    <div className="desk">
      <button disabled={disabled} aria-disabled={state === 'barred' || undefined} className={'send ' + state + (harbour.down ? ' down' : '') + (sendLabel ? sendLabel.length > 17 ? ' long longer' : ' long' : '')}
        onKeyDown={e => { if (e.repeat) e.preventDefault(); }} onClick={() => picture(onPress)}>
        <span className="face">{sendLabel ?? 'Send ' + sum}
          <svg className="mark" viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="11" /><path d="M7 17l6 6 12-14" /></svg></span>
        {harbour.down > 0 && !calm && <span className="ripple" key={presses + ' ' + harbour.gateHit} />}
      </button>
      {(demo || presses > 0) && <p className="count"><b key={'p' + presses}>{plural(presses, 'press')}</b> · <b key={'m' + payments} className={payments ? 'paid' : ''}>
        {made ?? '? payments'}</b></p>}
      {own && <button className="own" onClick={own.open}>{own.label}</button>}
    </div>
    <button className="office" onClick={onAccounts}><House /><span>All accounts <b>{money(total)}</b></span></button>
    {demo && onAsk && <button className="ask" onClick={onAsk}>What if an AI sends it?</button>}
    {!calm && <button className="pause" aria-label={paused ? 'Play' : 'Pause'} aria-pressed={paused} onClick={() => setPaused(!paused)}>
      <Icon name={paused ? 'play' : 'pause'} size={18} /></button>}
    <p className="sr-only" role="status">{!film || calm || !harbour.quiet ? `${words.join(' ')} ${tally}` : ''}</p>
    {children}
  </section>;
}
