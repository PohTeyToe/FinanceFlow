import type { Account, Transaction } from '../types';
import { TransactionType } from '../types';
import { move, type Books } from '../demo/ledger';
import { matchTransfer } from '../bank/receipt';

/* The harbour without its picture: one tug, one crate, two ways it can go wrong.
 * It plays on a copy of two accounts. Every press that gets through calls the bank's own `move` with the
 * payment's one key, so what the picture counts is what that ledger holds, never a script. */

export type Way = 'out' | 'back';
export type Round = 'answer' | 'money' | 'note' | 'easy' | 'ten';
export type Phase = 'load' | 'ready' | 'out' | 'unload' | 'back' | 'home' | 'stopped';
export const rounds: Round[] = ['answer', 'money', 'note', 'easy', 'ten'];

/** A real payment, whose outcome the app reports from outside. */
export interface Own { amount: number; receipt?: Transaction; proof?: ReturnType<typeof matchTransfer>; refused?: boolean; lost?: boolean }
/** The payment a note asked for, as somebody has it in hand, and what the bank's rule says to it. */
export interface Order { amount: number; to: Account; allowed: boolean }
interface Payment {
  key: string; presses: number; waiting: number; before: number;
  receipt?: Transaction; answered: number; touched: boolean; own?: Own;
}
interface Fog { on: boolean; at: number; a: number; hand: boolean }
interface Light { state: 'off' | 'out' | 'on' | 'home' | 'shut'; t: number; hold: number; flash: number }

export const GATE = .075;          // how far the tug gets when the barrier is down
const SAIL = { out: 1.5, back: 1.75 };   // seconds for a clear run
const PAUSE = 3.2;                  // after a hand lets go, the film waits this long
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const dollars = (n: number) => '$' + n.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 });
const count = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];

export class Harbour {
  t = 0;
  phase: Phase = 'ready';
  pt = 0;
  round: Round = 'answer';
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
  opened = false;
  fog: Record<Way, Fog> = {
    out: { on: false, at: .5, a: 0, hand: false }, back: { on: false, at: .5, a: 0, hand: false },
  };
  light: Light = { state: 'off', t: 0, hold: 0, flash: 0 };
  pull = { p: 0, v: 0, want: 0, held: false, wait: 0 };
  pay!: Payment;
  order?: Order;
  /** What the bank's rule said to the note's payment. Until it has spoken, the film leaves that round out. */
  note?: { amount: number; allowed: boolean };
  version = 0;
  /** The live app has no film: the harbour rests until the person sends something. */
  film: boolean;
  private books!: Books;
  private source!: [Account, Account];
  private lastInput = -99;
  private pressed = 0;
  private index = 0;
  private listeners = new Set<() => void>();

  constructor(from: Account, to: Account, public amount = 40, film = true) {
    this.film = film;
    this.copy(from, to);
    this.pay = this.payment();
  }

  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  snapshot = () => this.version;
  private changed() { this.version++; this.listeners.forEach(listener => listener()); }

  /* ---- the bank ---- */
  private copy(from: Account, to: Account) {
    this.source = [from, to];
    this.books = { accounts: structuredClone([from, to]), transactions: [], decisions: {}, closed: [] };
  }
  /** Play on from other accounts, or from what they hold after a real payment. */
  use(from: Account, to: Account, amount = this.amount) {
    if (this.amount === amount && [from, to].every((a, i) => a.id === this.source[i].id && a.balance === this.source[i].balance)) return;
    this.copy(from, to);
    this.amount = amount;
    const own = this.pay.own;
    if (!own) { this.pay = this.payment(); this.begin(this.round, true); }
    this.changed();
  }
  private payment(): Payment {
    if (this.books.accounts[0].balance < this.amount) this.copy(...this.source);
    return { key: crypto.randomUUID(), presses: 0, waiting: 0, before: this.entries(), answered: -1, touched: false };
  }
  private entries = () => this.books.transactions.filter(t => t.transactionType === TransactionType.TRANSFER_OUT).length;
  /** How often this payment moved money, counted in the ledger. */
  get moved() { return this.pay.own ? +!!this.pay.own.receipt : this.entries() - this.pay.before; }
  get accounts() { return this.books.accounts; }
  /** What the note's payment could take at most. */
  get available() { return this.source[0].balance; }
  get value() { return this.pay.own?.amount ?? this.order?.amount ?? (this.round === 'note' ? this.note?.amount ?? 0 : this.amount); }
  /** Both sides of the payment, or nothing unless both are there. */
  get sides() { return this.pay.own ? this.pay.own.proof : this.pay.receipt && matchTransfer(this.pay.receipt, this.books.transactions); }
  private reach() {
    if (this.pay.own) return;
    const [from, to] = this.books.accounts;
    const receipt = move(this.books, 'transfer', { fromAccountId: from.id, toAccountId: to.id, amount: this.value }, this.pay.key);
    if (this.pay.receipt && this.pay.receipt !== receipt) throw new Error('One payment, two receipts');
    this.pay.receipt = receipt;
  }

  /* ---- hands ---- */
  private get barred() { return this.round === 'note' && !this.pay.own && !(this.order ?? this.note)?.allowed; }
  get quiet() { return this.t - this.lastInput > PAUSE; }
  get waiting() { return this.pay.presses > 0 && this.pay.answered < 0; }
  private hand() { this.lastInput = this.t; this.pay.touched = true; }

  press(byHand = true) {
    // Send is always your own payment. It never pushes the note's crate through.
    if (this.order) { if (!this.order.allowed) { this.gateHit = this.t; this.down = .14; this.changed(); return; } }
    else if (byHand && this.round === 'note' && !this.pay.own) this.begin('easy');
    if (byHand) this.hand();
    this.down = byHand ? .14 : this.round === 'ten' ? .1 : .3;
    this.pressed = this.t;
    this.pay.presses++;
    if (this.pay.presses === 1) this.pay.waiting = 1;
    else this.ask();
    this.changed();
  }

  /** Fog on one of the two ways, or off again. It settles where the tug can still stop. */
  cut(way: Way, on = !this.fog[way].on, byHand = true) {
    const f = this.fog[way];
    if (byHand) this.hand();
    f.on = on;
    f.hand = on && byHand;
    if (on) {
      f.at = way === 'out' ? .52 : .5;
      if (this.phase === way && this.tug.way === way) {
        const stop = this.tug.v ** 2 / (2 * this.accel(way)) + .01;
        f.at = clamp(Math.max(f.at, this.tug.s + stop), 0, .9);
        this.freed = false;
      }
    }
    this.changed();
  }

  hold(p: number) { this.pull.held = true; this.pull.want = clamp(p); this.hand(); this.changed(); }
  release(wait = 1.2) { this.pull.held = false; this.pull.wait = this.pull.want > .5 ? wait : .05; this.lastInput = this.t; this.changed(); }

  /** Hold the note's payment at the barrier while somebody changes it. A changed one is a new payment. */
  inspect(order: Order) {
    const same = this.order && this.order.to.id === order.to.id && this.order.amount === order.amount;
    const crossing = this.pay.presses > 0;
    if (!same || crossing) {
      this.books = { accounts: structuredClone([this.source[0], order.to]), transactions: [], decisions: {}, closed: [] };
      this.order = order;
      this.begin('note', true);
      this.go('stopped'); this.tug.s = GATE;
    }
    this.order = order;
    this.changed();
  }
  /** Back to the film, on the accounts it started from. */
  leave() {
    if (!this.order) return;
    this.order = undefined;
    this.copy(...this.source);
    this.begin('easy', true);
  }

  /** Your own amount is aboard and waits for Send. */
  offer(amount: number) {
    if (this.pay.own && !this.pay.presses) this.pay.own.amount = amount;
    else { this.begin('easy', true); this.pay.own = { amount }; }
    this.changed();
  }
  /** The app has sent a real payment. The same tug carries it. */
  send(own: Own) {
    this.begin('easy', !!this.pay.own && !this.pay.presses);
    this.pay.own = own;
    this.pay.presses = 1;
    this.hand();
    this.down = .14;
    this.changed();
  }
  report(news: Partial<Own>) {
    const own = this.pay.own;
    if (!own) return;
    Object.assign(own, news);
    if (own.receipt || own.refused) { this.freed = true; for (const way of ['out', 'back'] as const) this.fog[way].on = this.fog[way].hand = false; }
    else if (own.lost && !this.landed) this.fog.out.on = true;
    this.changed();
  }
  finishOwn() { if (this.pay.own) { this.pay = this.payment(); this.begin('easy'); this.pay.touched = true; } }

  /* ---- the light asks one thing: are you there? ---- */
  private ask() {
    const light = this.light;
    light.flash = 1;
    if (light.state === 'off' || light.state === 'shut') { light.state = 'out'; light.t = 0; this.asking = true; return; }
    if (light.state === 'out') { this.pay.waiting++; return; }
    light.state = 'on';                      // already looking: it blinks and stays a little longer
    light.hold = Math.max(light.hold, light.t + .4);
    this.arrive();
  }
  private asking = false;
  private arrive() { if (this.landed) this.reach(); else this.pay.waiting++; }

  private shine(dt: number) {
    const light = this.light;
    light.flash = Math.max(0, light.flash - dt / .13);
    if (light.state === 'off') return;
    light.t += dt;
    if (light.state === 'out' && light.t >= .38) {
      light.state = 'on'; light.t = 0; light.hold = .55;
      if (this.asking) this.arrive();
      this.asking = false;
      if (this.landed) this.bump = 1;
    } else if (light.state === 'on') {
      // Nobody on the pier: then the tug that is waiting out there carries the same crate on.
      if (!this.landed && light.t > .42 && this.held && this.phase === 'out' && !this.pay.own) this.free();
      if (light.t >= light.hold) { light.state = this.landed ? 'home' : 'shut'; light.t = 0; }
    } else if (light.state === 'home' && light.t >= .34) {
      light.state = 'off';
      this.answer();
    } else if (light.state === 'shut' && light.t >= .22) light.state = 'off';
  }
  private free() {
    if (this.freed) return;
    this.freed = true; this.toot = this.t; this.held = 0;
    this.changed();
  }
  private answer() {
    if (this.pay.answered >= 0) return;
    this.pay.answered = this.t;
    this.fog.back.on = this.fog.back.hand = false;
    this.changed();
  }

  /* ---- the film ---- */
  private next() {
    this.index++;
    if (rounds[this.index % rounds.length] === 'note' && !this.note) this.index++;
    this.begin(rounds[this.index % rounds.length]);
  }
  begin(round: Round, loaded = false) {
    const wasThere = this.landed;
    if (this.pay && (this.pay.answered >= 0 || this.phase === 'stopped')) this.last = this.words;
    this.round = round;
    this.pay = this.payment();
    this.landed = false; this.aboard = loaded; this.freed = false; this.opened = false; this.held = 0;
    this.oldCrate = wasThere && !loaded ? .001 : 0;
    this.tug = { way: 'out', s: 0, v: 0, tilt: 0 };
    this.pull.want = 0; this.pull.held = false;
    // An answer belongs to its own payment, so light still on its way home goes out.
    this.light = { state: 'off', t: 0, hold: 0, flash: 0 }; this.asking = false;
    for (const way of ['out', 'back'] as const) if (!this.fog[way].hand) this.fog[way].on = false;
    if (round === 'money' && this.film) this.cut('out', true, false);
    this.go(loaded ? 'ready' : 'load');
    this.changed();
  }
  /** Move the film to one round, for the still pictures and the tests. */
  show(round: Round) { this.index = rounds.indexOf(round); this.begin(round, true); }

  private go(phase: Phase) { this.phase = phase; this.pt = 0; }
  private accel(way: Way) { return 4.6 / SAIL[way] ** 2; }

  private sail(dt: number) {
    const { tug } = this, way = tug.way, f = this.fog[way], a = this.accel(way), top = 1.32 / SAIL[way];
    const gate = way === 'out' && this.barred;
    const caught = f.on && !this.freed && f.at - tug.s > -.012;
    const end = gate ? GATE : caught ? f.at : 1;
    const left = Math.max(0, end - tug.s), was = tug.v;
    // The barrier is not something the tug brakes for.
    tug.v = Math.min(top, gate ? top : Math.sqrt(2 * a * left), tug.v + a * dt);
    tug.tilt += ((was - tug.v) / dt / a * .03 - tug.tilt) * Math.min(1, dt * 7);
    tug.s += Math.min(left, tug.v * dt);
    if (left > .002) { this.held = 0; return false; }
    tug.s = end; tug.v = 0;
    if (gate) return true;
    if (!caught) return true;
    this.held += dt;
    if (this.held <= dt) this.changed();
    return false;
  }

  update(dt: number) {
    this.t += dt; this.pt += dt;
    if (this.down && (this.down -= dt) <= 0) { this.down = 0; this.changed(); }
    this.bump = Math.max(0, this.bump - dt * 3.2);
    if (this.oldCrate) { this.oldCrate += dt / .4; if (this.oldCrate >= 1) this.oldCrate = 0; }
    for (const way of ['out', 'back'] as const) {
      const f = this.fog[way]; f.a = clamp(f.a + clamp(+f.on - f.a, -dt / .6, dt / .5));
      if (way === 'out' && this.freed && f.on && (this.tug.s > f.at + .16 || this.phase !== 'out')) { f.on = f.hand = false; this.changed(); }
    }
    const shut = this.barred && (this.phase === 'ready' ? this.pt > .7 : this.phase !== 'load');
    this.gate = clamp(this.gate + (shut ? dt / .22 : -dt / .4));
    const auto = this.film && this.quiet && !this.pay.own && !this.order;

    // Somebody hammers the button, from the moment the tug leaves.
    if (this.round === 'ten' && auto && !this.pay.touched && this.phase !== 'load' && this.pay.presses > 0 && this.pay.presses < 10 && this.t - this.pressed > .17) this.press(false);

    switch (this.phase) {
      case 'load':
        if (this.pt > 1.12) { this.aboard = true; this.go('ready'); }
        break;
      case 'ready':
        if (this.round === 'note' && !this.pay.own && !this.order) { if (this.pt > 1.5) this.go('out'); }
        else if (this.pay.presses) { this.toot = this.t; this.go('out'); }
        else if (auto && this.pt > (this.t < 1 ? .55 : .22)) this.press(false);
        break;
      case 'out': {
        const { own } = this.pay;
        // The bank hasn't said anything yet, so nobody may claim it arrived.
        if (own && !own.receipt && !own.refused && !this.fog.out.on && this.tug.s > .2) { this.fog.out.on = true; this.fog.out.at = .52; }
        if (this.sail(dt)) {
          if (this.barred) { this.gateHit = this.t; this.go('stopped'); this.changed(); }
          else if (own?.refused) { this.go('back'); this.tug.way = 'back'; this.tug.s = 0; }
          else this.go('unload');
        }
        break;
      }
      case 'stopped':
        if (this.order) { if (this.pay.presses && this.order.allowed) { this.toot = this.t; this.go('out'); } break; }
        if (this.pt > 2 && this.aboard) { this.aboard = false; this.changed(); }
        if (this.pt > 3.4 && auto) this.next();
        break;
      case 'unload':
        if (this.pt > .4 && !this.landed) {
          this.landed = true; this.aboard = false; this.bump = 1;
          while (this.pay.waiting > 0) { this.reach(); this.pay.waiting--; }
          if (this.light.state === 'on') this.light.hold = this.light.t + .45;
          if (this.round === 'answer' && !this.pay.touched && this.film && !this.pay.own) this.cut('back', true, false);
          this.changed();
        }
        if (this.pt > .55) { this.tug.way = 'back'; this.tug.s = 0; this.go('back'); }
        break;
      case 'back':
        if (this.sail(dt)) {
          this.tug = { way: 'out', s: 0, v: 0, tilt: 0 };
          if (this.pay.answered < 0) this.toot = this.t;
          this.answer();
          this.go('home');
        }
        break;
      case 'home': {
        const since = this.t - this.pay.answered;
        // The easy payment has time to show its two sides.
        if (this.round === 'easy' && auto && !this.opened && !this.pay.touched && since > .15) { this.opened = true; this.pull.want = 1; this.pull.wait = 1.9; this.changed(); }
        if (auto && !this.pull.held && this.pull.p < .02 && since > (this.opened ? 2.4 : 1.5)) this.next();
        break;
      }
    }
    if (this.held > .85 && auto && this.light.state === 'off' && !this.freed && this.pay.answered < 0) this.press(false);
    if (this.held && this.pay.answered >= 0 && this.quiet) this.fog.back.on = this.fog.back.hand = false;
    this.shine(dt);

    const { pull } = this;
    if (!pull.held && pull.want && (pull.wait -= dt) < 0) { pull.want = 0; this.changed(); }
    if (!this.landed || !this.sides) pull.want = 0;
    for (let i = 0; i < 2; i++) { pull.v += ((pull.want - pull.p) * 260 - pull.v * 25) * dt / 2; pull.p += pull.v * dt / 2; }
    if (!pull.want && pull.p < .004) { pull.p = Math.max(0, pull.p); if (Math.abs(pull.v) < .05) pull.p = pull.v = 0; }

    const now = this.words.join('|');
    if (now !== this.said) { this.said = now; this.changed(); }
  }

  /** Nothing more happens by itself: the tug is stuck, or the payment is through and the tug is home. */
  get resting() {
    if (this.light.state === 'on' && this.light.t > .3 && this.landed && this.pay.presses > 1) { this.answer(); return true; }
    return this.light.state === 'off' && (this.held > .2 && !this.freed || this.phase === 'home' || this.phase === 'stopped' && (this.order ? this.gate === +this.barred : this.pt > 1.7) || this.phase === 'ready' && !this.pay.presses && this.round !== 'note');
  }

  /** Run on without a picture until something holds, for people who asked for less motion. */
  settle(until: () => boolean, seconds = 20) {
    for (let i = 0; i < seconds * 60 && !until(); i++) this.update(1 / 60);
    this.pull.p = this.pull.want;
  }

  /* ---- what it says ---- */
  get words(): [string, string] {
    const { pay, round } = this, sum = dollars(this.value);
    if (pay.own) {
      if (!pay.presses) return ['Now your own.', 'Press it twice.'];
      if (pay.own.refused) return ['It wasn’t sent.', 'No money moved.'];
      if (this.landed) return [sum + ' arrived.', pay.own.proof ? 'It moved once.' : 'Your bank has it.'];
      return this.held ? ['No answer yet.', 'We won’t send it twice.'] : [`Your ${sum}`, 'is on its way.'];
    }
    if (this.film && this.phase === 'load' && !pay.presses && (round !== 'note' || this.pt < .5)) return this.last;
    if (this.order) {
      if (this.landed) return [sum + ' arrived,', 'because you said so.'];
      if (pay.presses && !this.held) return [`Your ${sum}`, 'is on its way.'];
      if (!pay.presses) return this.order.allowed ? ['The bank agrees.', 'Now you decide.'] : ['The bank', 'says no.'];
    } else if (round === 'note') {
      if (this.phase === 'stopped') return this.pt > 1.5 ? ['A note can’t spend', 'your money.'] : ['The bank', 'says no.'];
      return ['A note tells your AI:', 'send $900.'];
    }
    if (pay.answered >= 0) {
      if (pay.presses > 2) return [(count[pay.presses] ?? pay.presses) + ' presses.', 'One payment.'];
      if (round === 'easy' && pay.presses === 1) return ['Minus here, plus there,', 'in the same moment.'];
      if (round === 'money' || this.freed) return ['No money leaves', 'until it arrives.'];
      if (pay.presses === 1) return ['It arrived.', 'You paid once.'];
      return ['Only the news got lost.', 'You paid once.'];
    }
    if (this.freed && !this.landed) return ['Not there yet.', 'So it sails on.'];
    if (this.freed && !this.held) return ['No money leaves', 'until it arrives.'];
    if (this.held) return [this.tug.way === 'out' ? 'Stuck in the fog.' : 'The news got lost.', 'Did the money go?'];
    if (!pay.presses && !this.film) return ['Press twice.', 'Pay once.'];
    if (!pay.presses) return this.t < 1 ? ['You send ' + sum + '.', 'Did it go?'] : this.last;
    return ['You send ' + sum + '.', 'Did it go?'];
  }
  /** A round's last sentence stays up while the next crate comes aboard. */
  private last: [string, string] = ['Press Send', 'as often as you like.'];
  private said = '';
}
