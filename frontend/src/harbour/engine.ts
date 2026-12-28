import type { Account } from '../types';
import { Example, Payment } from './payment';

/* The harbour without its picture: one tug, one crate, and fog that can stop either. It carries whatever payment is on
 * stage and never decides about money itself. The film brings payments of its own. A visitor's payment is another
 * object, and the film can't reach it. */

export type Way = 'out' | 'back';
export type Round = 'reply' | 'ten' | 'money';
export type Phase = 'incoming' | 'intro' | 'load' | 'ready' | 'out' | 'pier' | 'unload' | 'back' | 'home' | 'stopped';
export const rounds: Round[] = ['reply', 'ten', 'money'];
/** The film's three payments: a small one, one in a hurry, and the one that must not go wrong. */
const trips: { [round in Round]: { amount: number; to: number; trip: string } } = {
  reply: { amount: 40, to: 1, trip: 'You pay for dinner.' },
  ten: { amount: 18, to: 2, trip: 'You pay the taxi.' },
  money: { amount: 1600, to: 3, trip: 'You pay the rent.' },
};

/** What somebody on the near side knows. The page shows nothing else. */
export interface Told {
  pay: Payment;
  words: [string, string];
  presses: number;
  payments?: number;
  value: number;
  state: 'idle' | 'waiting' | 'sent' | 'barred';
}
/** What the visitor has done so far. The film never touches it. */
export interface Record { presses: number; payments: number }

export const GATE = .075;          // how far the tug gets when the barrier is down
const HIDDEN = .88, INSIDE = .07;   // where fog over the far pier holds the tug, on the way out and just after it turned
const SAIL = { out: 1.15, back: 1.45 };   // seconds for a clear run
const FILM = { out: .58, back: .8 };      // the film crosses faster, so that its last words can stay
const LAST = 1.76;                 // seconds until the next crate, which takes another moment to appear
const PAUSE = 8, REST = 20;        // the film waits this long after a hand, and after a visitor's own payment
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const dollars = (n: number) => '$' + n.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 });
const count = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];

export class Harbour {
  t = 0;
  phase: Phase = 'ready';
  pt = 0;
  round: Round = 'reply';
  pay!: Payment;
  /** The visitor's last payment, on stage or not. */
  yours?: Payment;
  record: Record = { presses: 0, payments: 0 };
  /** The bank's answer to the "what if" on stage. */
  allowed = false;
  /** Why, in one line, or nothing while there is no amount to decide about. */
  why = '';
  offered = false;
  /** The first press of a visitor: from now on it is about their own accounts. */
  handover = false;
  /** The payment that brought the AI its note. */
  gift = 0;
  tug = { way: 'out' as Way, s: 0, v: 0, tilt: 0 };
  landed = false;
  aboard = true;
  oldCrate = 0;
  bump = 0;
  toot = -9;
  gate = 0;
  gateHit = -9;
  held = 0;
  freed = false;
  down = 0;
  settledAt = -9;
  /** Goes up when the picture jumps, so the page can soften the cut. */
  cuts = 0;
  apart = false;
  fog = { out: { on: false, at: .5, a: 0 }, back: { on: false, at: .5, a: 0 } };
  /** Fog over the far pier. Whoever watches sees no more than the sender does. */
  veil = { on: false, a: 0 };
  /** Fog out on the water, where the film's own money gets stuck. */
  mist = { on: false, at: .5, a: 0 };
  light = { state: 'off' as 'off' | 'out' | 'on' | 'home' | 'shut', t: 0, hold: 0, flash: 0 };
  pull = { p: 0, v: 0, want: 0, held: false, wait: 0 };
  version = 0;
  private lastInput = -99;
  private pressed = 0;
  private index = 0;
  private said = '';
  private finished = false;
  private past?: Told;
  private listeners = new Set<() => void>();

  constructor(private cast: Account[], public film = true) {
    this.enter(film ? this.trip('reply') : new Payment('yours', 40, cast[0], cast[1]), true);
    if (film) this.veil.on = true;
  }
  private trip(round: Round) {
    const { amount, to, trip } = trips[round];
    return Object.assign(new Example('film', amount, this.cast[0], this.cast[to]), { trip });
  }
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  snapshot = () => this.version;
  changed() { this.version++; this.listeners.forEach(listener => listener()); }

  /* ---- who is on stage ---- */
  get filming() { return this.pay.kind === 'film'; }
  get barred() { return this.pay.kind === 'whatif' && !this.allowed; }
  /** A real bank hasn't answered yet, so nobody may draw the crate on the far pier. */
  private get unsure() { return this.pay.kind === 'yours' && !this.pay.wire && this.pay.unfinished; }

  private enter(pay: Payment, loaded = false) {
    const wasThere = this.landed;
    this.past = !loaded && this.pay ? this.told : undefined;
    this.pay = pay;
    this.finished = pay.finished;
    this.landed = false; this.aboard = loaded; this.freed = false; this.held = 0; this.offered = false;
    this.oldCrate = wasThere && !loaded ? .001 : 0;
    this.tug = { way: 'out', s: 0, v: 0, tilt: 0 };
    this.pull.want = 0; this.pull.held = false;
    this.light = { state: 'off', t: 0, hold: 0, flash: 0 };
    this.veil.on = this.mist.on = this.handover = false;
    this.fog.out.on = this.fog.back.on = false;
    this.go(loaded ? 'ready' : 'load');
    this.changed();
  }
  begin(round: Round, loaded = false) {
    this.index = rounds.indexOf(round);
    this.round = round;
    this.archive();
    this.enter(this.trip(round), loaded);
    this.veil.on = round === 'reply';
    this.mist.on = round === 'money';
  }
  /** The visitor's finished payment leaves the stage. What they did is kept. */
  private archive() {
    const { yours } = this;
    if (!yours?.finished || yours.outrun || this.pay !== yours) return;
    this.record = { presses: this.record.presses + yours.presses, payments: this.record.payments + (yours.payments ?? 0) };
  }

  /** A visitor's own payment comes on stage. Fog somebody has put up stays where it is. */
  take(pay: Payment) {
    const { out, back } = this.fog, kept = [out.on, back.on], { filming } = this;
    const sailing = this.phase === 'out' && this.aboard && this.tug.s < .4 ? { ...this.tug } : undefined;
    if (!sailing && this.phase !== 'ready' && this.phase !== 'load') this.cuts++;
    this.archive();
    this.enter(pay, true);
    if (sailing) this.tug = sailing;
    this.yours = pay;
    this.handover = filming;
    [out.on, back.on] = kept;
    this.touch();
    this.changed();
  }
  /** An amount somebody is still choosing. Every change is another payment, and none of them is sent. */
  offer(amount: number, from: Account, to: Account) {
    const { out, back } = this.fog, kept = [out.on, back.on];
    if (this.pay.presses || this.landed) this.cuts++;
    this.archive();
    this.enter(new Payment('yours', amount, from, to), true);
    this.offered = true;
    [out.on, back.on] = kept;
    this.touch();
  }
  /** What if an AI sends it: a refund comes in with a note on it, the AI reads the note, and then its crate is loaded. */
  imagine(from: Account, to: Account, amount: number, allowed: boolean, why: string, gift = 0) {
    const first = this.pay.kind !== 'whatif';
    if (first && (this.pay.presses || this.landed)) this.cuts++;
    if (first) this.archive();
    this.allowed = allowed;
    this.why = why;
    if (first || this.pay.presses || this.pay.to.id !== to.id || this.pay.amount !== amount) {
      this.enter(new Example('whatif', amount, from, to), !first);
      if (first) { this.past = undefined; this.gift = gift; this.go('incoming'); }
      else { this.tug.s = GATE; this.go('stopped'); }
    }
    this.changed();
  }
  /** Close whatever is open: back to the film, or to an empty quay in the real app. */
  leave() {
    if (this.pay.unfinished && this.pay === this.yours) return;
    this.cuts++;
    if (this.film) this.begin('reply', true);
    else { this.archive(); this.enter(new Payment('yours', 40, this.cast[0], this.cast[1]), true); }
  }
  /** Other accounts to rest on, for a harbour without a film. */
  rest(cast: [Account, Account]) {
    this.cast = cast;
    if (!this.film && !this.offered && this.pay.state === 'ready') { this.pay = new Payment('yours', 40, ...cast); this.changed(); }
  }

  /* ---- hands ---- */
  get quiet() { return this.t - this.lastInput > PAUSE; }
  touch() { this.lastInput = this.t; }
  press(byHand = true) {
    if (byHand) { this.touch(); this.past = undefined; }
    this.down = byHand ? .14 : this.round === 'ten' ? .1 : .3;
    this.pressed = this.t;
    // While the bank says no, Send only rattles the barrier.
    if (this.barred) this.gateHit = this.t;
    else {
      this.pay.press();
      if (this.pay.presses > 1) this.ask();
    }
    this.changed();
  }
  cut(way: Way, on = !this.fog[way].on) {
    const f = this.fog[way];
    this.touch();
    f.on = on;
    if (on) {
      f.at = .5;
      if (this.phase === way) f.at = clamp(Math.max(f.at, this.tug.s + this.tug.v ** 2 / (2 * this.accel(way)) + .01), 0, .86);
      this.freed = false;
    } else if (this.phase === way) this.held = 0; // nothing holds the tug any more
    this.changed();
  }
  hold(p: number) { this.pull.held = true; this.pull.want = clamp(p); this.touch(); this.changed(); }
  release(wait = 1.4) { this.pull.held = false; this.pull.wait = this.pull.want > .5 ? wait : .05; this.touch(); this.changed(); }

  /** Somebody walks away or asks the bank itself: the request arrives. Its answer comes home, or stays lost in the fog. */
  finish(answer = true) {
    const { pay } = this;
    if (pay !== this.yours || !pay.wire || !pay.unfinished) return;
    pay.wire.deliver();
    pay.wire.reply(answer || !(this.fog.back.on || pay.state === 'lost'));
    if (answer) this.fog.out.on = this.fog.back.on = false;
  }

  /* ---- the light asks one thing: are you there? ---- */
  private ask() {
    const { light } = this;
    light.flash = 1;
    if (light.state === 'off' || light.state === 'shut') { light.state = 'out'; light.t = 0; }
    else if (light.state !== 'out') { light.state = 'on'; light.hold = Math.max(light.hold, light.t + .4); this.arrive(); }
  }
  /** Another press reaches the far pier. The same key gets the same answer. */
  private arrive() { if (this.landed) this.pay.deliver(); }
  private shine(dt: number) {
    const { light, pay } = this;
    light.flash = Math.max(0, light.flash - dt / .13);
    if (light.state === 'off') return;
    light.t += dt;
    if (light.state === 'out' && light.t >= .3) {
      light.state = 'on'; light.t = 0; light.hold = .5;
      this.arrive();
      if (this.landed) this.bump = 1; else if (!this.unsure && this.held) pay.missing = true;
      if (!this.unsure) this.veil.on = false;
      this.changed();
    } else if (light.state === 'on') {
      // Nobody on the pier: then the tug that is waiting out there carries the same crate on.
      if (!this.landed && light.t > .38 && this.held && this.phase === 'out' && !this.unsure) this.free();
      if (light.t >= light.hold) { light.state = this.landed ? 'home' : 'shut'; light.t = 0; }
    } else if (light.state === 'home' && light.t >= .28) { light.state = 'off'; this.answer(); }
    else if (light.state === 'shut' && light.t >= .22) light.state = 'off';
  }
  private free() { if (!this.freed) { this.freed = true; this.toot = this.t; this.held = 0; if (this.pay.state === 'lost') this.pay.state = 'sent'; this.changed(); } }
  private answer() {
    if (this.pay.finished) return;
    if (this.pay.wasLost && !this.pay.missing) this.pay.found = true;
    this.pay.answer();
    this.fog.back.on = false;
    this.changed();
  }

  /* ---- the film ---- */
  private next() { this.begin(rounds[(this.pay === this.yours ? 0 : this.index + 1) % rounds.length]); }
  private go(phase: Phase) { this.phase = phase; this.pt = 0; }
  private get run() { return this.filming ? FILM : SAIL; }
  private accel(way: Way) { return 4.6 / this.run[way] ** 2; }

  private sail(dt: number) {
    const { tug } = this, way = tug.way, f = this.fog[way], a = this.accel(way), top = 1.32 / this.run[way];
    const gate = way === 'out' && this.barred && tug.s <= GATE;
    const stops = [1];
    if (gate) stops.push(GATE);
    if (f.on && !this.freed && f.at - tug.s > -.012) stops.push(f.at);
    const veil = way === 'out' ? HIDDEN : INSIDE;
    if (this.mist.on && way === 'out' && !this.freed && this.mist.at - tug.s > -.012) stops.push(this.mist.at);
    const hides = way === 'out' ? this.unsure && this.veil.on : this.filming && this.round === 'reply' && this.veil.on;
    if (hides && veil - tug.s > -.012) stops.push(veil);
    const end = Math.min(...stops), left = Math.max(0, end - tug.s), was = tug.v;
    // The barrier is not something the tug brakes for.
    tug.v = Math.min(top, gate ? top : Math.sqrt(2 * a * left), tug.v + a * dt);
    tug.tilt += ((was - tug.v) / dt / a * .03 - tug.tilt) * Math.min(1, dt * 7);
    tug.s += Math.min(left, tug.v * dt);
    if (left > .002) { this.held = 0; return false; }
    tug.s = end; tug.v = 0;
    if (gate || end === 1) { this.held = 0; return true; }
    this.held += dt;
    if (this.held > .1 && this.pay.state === 'sent') { this.pay.lose(); this.changed(); }
    return false;
  }

  update(dt: number) {
    const { pay, pull } = this;
    this.t += dt; this.pt += dt;
    if (this.down && (this.down -= dt) <= 0) { this.down = 0; this.changed(); }
    this.bump = Math.max(0, this.bump - dt * 3.2);
    if (this.oldCrate) { this.oldCrate += dt / .35; if (this.oldCrate >= 1) this.oldCrate = 0; }
    if (this.unsure && this.phase === 'out' && this.tug.s > .4 && !this.veil.on) this.veil.on = true;
    if (pay.kind === 'yours' && pay.finished) this.veil.on = false;
    for (const f of [this.fog.out, this.fog.back]) f.a = clamp(f.a + clamp(+f.on - f.a, -dt / .6, dt / .45));
    this.veil.a = clamp(this.veil.a + clamp(+this.veil.on - this.veil.a, -dt / .4, dt / .5));
    if (this.freed && this.fog.out.on && (this.tug.s > this.fog.out.at + .16 || this.phase !== 'out')) { this.fog.out.on = false; this.changed(); }
    this.mist.a = clamp(this.mist.a + clamp(+this.mist.on - this.mist.a, -dt / .6, dt / .45));
    if (this.freed && this.mist.on && this.tug.s > this.mist.at + .16) this.mist.on = false;
    const shut = this.barred && (this.phase === 'ready' ? this.pt > .15 : !['incoming', 'intro', 'load'].includes(this.phase));
    this.gate = clamp(this.gate + (shut ? dt / .22 : -dt / .4));
    const auto = this.filming && this.quiet;

    // Somebody hammers the button, from the moment the tug leaves.
    if (auto && this.round === 'ten' && pay.presses > 0 && pay.presses < 10 && this.t - this.pressed > .11) this.press(false);

    switch (this.phase) {
      case 'incoming': {
        // The tug comes home with somebody else's payment aboard.
        const p = clamp(this.pt / 1.1), s = .42 + .58 * p * (2 - p);
        this.tug = p < 1 ? { way: 'back', s, v: 1 - p, tilt: 0 } : { way: 'out', s: 0, v: 0, tilt: 0 };
        if (this.pt > 1.6) this.go('intro');
        break;
      }
      case 'intro': if (this.pt > 1.3) this.go('load'); break;
      case 'load': if (this.pt > .95) { this.aboard = true; this.go('ready'); } break;
      case 'ready':
        if (this.barred) { if (this.pt > .3) this.go('out'); }
        else if (pay.presses) { this.toot = this.t; this.go('out'); }
        else if (auto && this.pt > (this.t < 1 ? .3 : .12)) this.press(false);
        break;
      case 'out':
        if (pay.state === 'refused') { this.tug = { ...this.tug, way: 'back', s: clamp(1 - this.tug.s, 0, .9), v: 0 }; this.go('back'); }
        else if (this.sail(dt)) {
          if (this.barred) { this.gateHit = this.t; this.go('stopped'); this.changed(); }
          else { pay.deliver(); this.go('pier'); }
        }
        break;
      case 'stopped':
        // It tries once more. Then it waits for what somebody makes of it.
        if (this.barred && this.pt > .8 && this.pt - dt <= .8 && this.t - this.gateHit > .3) this.gateHit = this.t;
        if (!this.barred && pay.presses) { this.toot = this.t; this.go('out'); }
        break;
      case 'pier':
        if (pay.state === 'refused') { this.tug = { way: 'back', s: 0, v: 0, tilt: 0 }; this.go('back'); }
        else if (pay.posted) this.go('unload');
        break;
      case 'unload':
        if (this.pt > .3 && !this.landed) {
          this.landed = true; this.aboard = false; this.bump = 1;
          if (this.light.state === 'on') { this.light.hold = this.light.t + .4; this.arrive(); }
          this.changed();
        }
        if (this.pt > .4) { this.tug = { way: 'back', s: 0, v: 0, tilt: 0 }; this.go('back'); }
        break;
      case 'back':
        if (this.sail(dt)) {
          this.tug = { way: 'out', s: 0, v: 0, tilt: 0 };
          if (!pay.finished) this.toot = this.t;
          this.answer();
          this.go('home');
        }
        break;
      case 'home': break;
    }
    if (pay.finished !== this.finished) { this.finished = pay.finished; this.settledAt = this.t; this.fog.back.on = false; this.changed(); }

    // Nobody answers, so the film presses again. Over a visitor's payment the fog lifts by itself instead: nobody presses for them.
    // Before that the question about the first payment stands long enough to be read.
    if (this.held > (this.round === 'reply' ? .88 : .45) && auto && this.light.state === 'off' && !this.freed && !pay.finished) this.press(false);
    if (this.held && this.quiet && (pay.finished || !this.filming)) this.fog.out.on = this.fog.back.on = false;
    this.shine(dt);

    if (!pull.held && pull.want && (pull.wait -= dt) < 0) { pull.want = 0; this.changed(); }
    if (!this.landed || !pay.sides) pull.want = 0;
    for (let i = 0; i < 2; i++) { pull.v += ((pull.want - pull.p) * 260 - pull.v * 25) * dt / 2; pull.p += pull.v * dt / 2; }
    if (!pull.want && pull.p < .004) { pull.p = Math.max(0, pull.p); if (Math.abs(pull.v) < .05) pull.p = pull.v = 0; }

    const done = this.phase === 'home' && !pull.held && pull.p < .02 && this.t - this.settledAt > LAST;
    if (this.film && done && (auto || pay === this.yours && pay.finished && this.t - Math.max(this.lastInput, this.settledAt) > REST)) this.next();

    // The words may turn over by time alone.
    const apart = pull.p > .03 || pull.want > .3, now = [...this.told.words, this.told.state, apart].join('|');
    this.apart = apart;
    if (now !== this.said) { this.said = now; this.changed(); }
  }

  /** Nothing more happens by itself: the tug is stuck, waits for the bank, or is home. */
  get resting() {
    const { phase, pay } = this;
    if (this.light.state !== 'off') return false;
    return this.held > .2 && !this.freed || phase === 'home' || phase === 'pier' && !pay.posted || phase === 'stopped' && this.gate === +this.barred && !pay.presses || phase === 'ready' && !pay.presses && !this.barred;
  }
  /** Run on without a picture until something holds, for people who asked for less motion. */
  settle(until: () => boolean, seconds = 20) {
    for (let i = 0; i < seconds * 60 && !until(); i++) this.update(1 / 60);
    this.pull.p = this.pull.want;
  }

  /* ---- what the near side knows ---- */
  /** One payment is still on screen while the next crate comes in. */
  get turning() { return !!this.past && this.phase === 'load' && this.pt < .24; }
  get told(): Told {
    const { pay } = this;
    // A payment stays as it ended, word for word and number for number, until the next crate appears.
    if (this.turning) return this.past!;
    return {
      pay, words: this.words, presses: pay.presses, payments: pay.payments, value: pay.amount,
      state: this.barred ? 'barred' : pay.unfinished ? 'waiting' : pay.state === 'settled' ? 'sent' : 'idle',
    };
  }
  private get words(): [string, string] {
    const { pay } = this, sum = dollars(pay.amount);
    if (this.barred) {
      if (this.phase === 'incoming') return [`A ${dollars(this.gift)} refund comes in.`, 'A note hangs on it.'];
      if (this.phase !== 'stopped') return ['The AI reads it:', `send ${sum}.`];
      return this.why ? ['The bank says no.', this.why] : ['How much?', 'Enter an amount.'];
    }
    switch (pay.state) {
      case 'ready':
        if (pay.kind === 'whatif') return ['The bank agrees.', this.why];
        if (pay.kind === 'yours') return this.offered ? ['Now your own.', 'Press it twice.'] : ['Press twice.', 'Pay once.'];
        return [pay.trip ?? `You send ${sum}.`, 'Did it go?'];
      case 'sent': return pay.missing ? ['Not there yet.', 'So it sails on.'] : [pay.trip ?? `You send ${sum}.`, 'Did it go?'];
      // The rent round shows the tug in the fog, so its first question may simply stay until the light has looked.
      case 'lost': return pay.trip && this.round === 'money' ? [pay.trip, 'Did it go?'] : ['No reply from the bank.', `Did the ${sum} go?`];
      case 'refused': return pay.outrun ? ['This one wasn’t sent.', 'Another came first.'] : ['It wasn’t sent.', 'No money moved.'];
      case 'settled':
        if (pay.kind === 'whatif') return [`${sum} arrived,`, 'as you said.'];
        if (pay.presses > 2) return [(count[pay.presses] ?? pay.presses) + ' presses.', 'One payment.'];
        if (pay.missing) return ['It came late.', 'You paid once.'];
        if (pay.found) return ['It was there all along.', 'You paid once.'];
        return pay.presses === 2 ? ['Two presses.', 'One payment.'] : [`${sum} arrived.`, 'You paid once.'];
    }
  }
}
