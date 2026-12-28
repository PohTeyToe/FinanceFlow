import { GATE, type Harbour, type Way } from './engine';
import { ink, type Art } from './print';
import { money } from '../bank/format';

/* Draws the harbour on two canvases: one for what never moves, one for the strip where things do. */
interface Point { x: number; y: number }
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const soft = (t: number) => { t = clamp(t); return t * t * (3 - 2 * t); };

/** A way across the water, walked at an even pace. */
function path(...curves: [Point, Point, Point, Point][]) {
  const points: (Point & { d: number })[] = [];
  let d = 0;
  for (const [a, b, c, e] of curves) for (let i = 0; i <= 40; i++) {
    const t = i / 40, u = 1 - t;
    const x = u ** 3 * a.x + 3 * u * u * t * b.x + 3 * u * t * t * c.x + t ** 3 * e.x;
    const y = u ** 3 * a.y + 3 * u * u * t * b.y + 3 * u * t * t * c.y + t ** 3 * e.y;
    const last = points[points.length - 1];
    if (last) d += Math.hypot(x - last.x, y - last.y);
    points.push({ x, y, d });
  }
  const find = (s: number) => {
    const goal = clamp(s) * d;
    let i = 1;
    while (i < points.length - 1 && points[i].d < goal) i++;
    const a = points[i - 1], b = points[i], t = (goal - a.d) / (b.d - a.d || 1);
    return { x: mix(a.x, b.x, t), y: mix(a.y, b.y, t) };
  };
  return find;
}
export type Layout = ReturnType<typeof layout>;
export function layout(W: number, H: number) {
  const short = H < 520 && W > H, tall = !short && (W < 760 || H > W * 1.1);
  const u = tall ? Math.min(W / 390, H / 740) : short ? Math.min(H / 390, W / 700) : Math.min(W / 1440, H / 860);
  const base = tall ? 844 : short ? 390 : 900, y = (v: number) => H * v / base;
  // A small phone needs its height for the balances and the button.
  const low = tall && H < 720 ? .955 : 1;
  const pick = <T,>(t: T, s: T, w: T) => tall ? t : short ? s : w;
  const length = u * pick(128, 128, 236);
  const horizon = y(pick(330, 176, 556)), rear = y(pick(384, 202, 612)), deck = y(pick(462, 224, 648)), pierDeck = y(pick(424, 224, 648));
  const near = y(pick(596, 318, 806)) * low, far = y(pick(530, 318, 806)) * low;
  const quay = u * pick(46, 232, 356), pier = W - u * pick(76, 150, 330);
  const x0 = pick(76 * u, quay + length * .56, quay + length * .52), x1 = pick(W - 96 * u, pier - length * .5, pier - length * .55);
  const crate = u * pick(40, 38, 68), cape = u * pick(.48 * clamp(H / W / 2.16, .6) ** 1.4, .3, 1), lampX = u * pick(46, 58, 196);
  const p = (x: number, yy: number): Point => ({ x, y: yy });
  const bulge = u * pick(46, 44, 92);
  const out = path([p(x0, near), p(mix(x0, x1, .4), near + u * pick(14, 0, 0)), p(mix(x0, x1, .7), mix(near, far, .8)), p(x1, far)]);
  const back = path(
    [p(x1, far), p(x1 + bulge, far - u * 6), p(x1 + bulge, rear + u * 4), p(x1 - bulge * .7, rear)],
    [p(x1 - bulge * .7, rear), p(mix(x0, x1, .6), rear), p(mix(x0, x1, .4), rear), p(x0 + bulge * .7, rear)],
    [p(x0 + bulge * .7, rear), p(x0 - bulge, rear + u * 4), p(x0 - bulge, near - u * 8), p(x0, near)]);
  return {
    W, H, u, tall, short, horizon, rear, deck, pierDeck, near, far, quay, pier, x0, x1, crate, out, back, length,
    k: length / 430, floor: tall ? y(646) * low : H, foot: tall ? y(520) : H, bottom: Math.min(H, Math.ceil(tall ? y(646) * low + 12 * u : near + 60 * u)),
    cape, lampX, lamp: p(lampX, horizon - (326 - 51) * cape),
    berth: W - u * pick(38, 72, 226), shed: u * pick(22, 170, 262),
    fogW: u * pick(178, 190, 390), fogH: u * pick(82, 78, 146),
    card: { w: u * pick(158, 124, 232), h: u * pick(112, 76, 156), gap: u * pick(26, 60, 140) },
    top: 0, middle: 0,
  };
}

const strips = [[-.2, .74, .83, .09, ink.dim], [.24, .7, .5, .1, ink.dim], [-.14, .8, .16, .1, ink.dim],
  [.1, .74, 0, .2, ink.mist], [-.05, 1, .14, .24, ink.mist], [.05, .78, .32, .24, ink.mist], [-.04, .94, .5, .23, ink.mist],
  [-.13, .5, .69, .2, ink.mist], [-.08, .26, .85, .15, ink.mist]] as const;

// evening, night with stars, first light
const skies = [['#1b4a60', '#22566b', '#2c6677', '#3d7c86'], ['#0f2d43', '#143850', '#1b465d', '#265a6b'], ['#294962', '#46586e', '#84676d', '#cf8a66']];

export class View {
  L!: Layout;
  private g: CanvasRenderingContext2D;
  private D = 1;
  private boxes = new Map<string, HTMLCanvasElement>();
  private mist: HTMLCanvasElement[] = [];
  private quays: HTMLCanvasElement[] = [];
  private tug!: [HTMLCanvasElement, HTMLCanvasElement];
  private ends!: Record<'hull' | 'bow' | 'stern', HTMLCanvasElement>;

  private low: CanvasRenderingContext2D;
  private high: CanvasRenderingContext2D;
  private lit = false;

  constructor(private airs: HTMLCanvasElement[], private still: HTMLCanvasElement, private live: HTMLCanvasElement, private sky: HTMLCanvasElement, private cheer: HTMLCanvasElement,
    private art: Art, public calm = false) {
    this.g = this.low = live.getContext('2d')!;
    this.high = sky.getContext('2d')!;
  }

  resize(L: Layout, density: number) {
    this.L = L;
    // Flat shapes don't need every pixel of a phone, and each one costs time.
    this.D = Math.min(L.tall ? 1.75 : 2, density || 1);
    L.top = Math.max(0, Math.floor(L.lamp.y - 34 * L.u));
    const { live, sky, D } = this;
    // Only the light and the open crate reach up into the sky. That strip rests while neither is there.
    L.middle = Math.max(L.top, Math.floor(Math.min(L.rear - 214 * L.k, L.pierDeck - L.crate * 2.4)));
    for (const [canvas, from, to] of [[live, L.middle, L.bottom], [sky, L.top, L.middle]] as const) {
      canvas.width = L.W * D; canvas.height = Math.max(1, (to - from) * D);
      canvas.style.cssText = `top:${from}px;width:${L.W}px;height:${to - from}px`;
    }
    this.lit = false;
    this.boxes.clear();
    this.sprites();
    this.paintAirs();
    this.paintStill();
    this.paintCheer();
  }

  private sprite(w: number, h: number, paint: (c: CanvasRenderingContext2D) => void) {
    const canvas = document.createElement('canvas'), { D } = this;
    canvas.width = Math.max(1, Math.ceil(w * D)); canvas.height = Math.max(1, Math.ceil(h * D));
    const c = canvas.getContext('2d')!;
    c.scale(D, D); paint(c);
    return canvas;
  }
  private sprites() {
    const { L, art } = this, w = 450 * L.k, h = 300 * L.k, edge = L.u * (L.tall ? 7 : L.short ? 6 : 12);
    this.tug = [this.sprite(w, h, c => c.drawImage(art.tug, 0, 0, w, h)),
      this.sprite(w, h, c => { c.translate(w, 0); c.scale(-1, 1); c.drawImage(art.tug, 0, 0, w, h); })];
    // Drawn once. A vector picture would be worked out again in every frame of a turn.
    const end = (image: HTMLImageElement) => this.sprite(180 * L.k, h, c => c.drawImage(image, 0, 0, 180 * L.k, h));
    this.ends = { hull: end(art.hull), bow: end(art.bow), stern: end(art.stern) };
    this.mist = strips.map(([, sw, , sh, colour]) => this.sprite(L.fogW * sw, L.fogH * sh, c => {
      c.fillStyle = colour; c.beginPath(); c.roundRect(0, 0, L.fogW * sw, L.fogH * sh, L.fogH * sh / 2); c.fill();
    }));
    const wall = (width: number, deck: number, inner: number) => this.sprite(width, L.foot - deck, c => {
      c.fillStyle = ink.wall; c.fillRect(0, 0, width, L.H);
      c.fillStyle = ink.edge; c.fillRect(0, 0, width, edge);
      c.fillStyle = ink.shade; c.fillRect(0, edge, width, edge * .7);
      if (!L.tall) { c.fillStyle = ink.night; c.fillRect(inner, edge * 1.7, 14 * L.u, L.H); }
    });
    this.quays = [wall(L.quay, L.deck, L.quay - 14 * L.u), wall(L.W - L.pier, L.pierDeck, 0)];
  }

  private crate(label: string) {
    let box = this.boxes.get(label);
    const s = this.L.crate, b = s * .075;
    if (!box) {
      box = this.sprite(s, s, c => {
        c.fillStyle = ink.red; c.fillRect(0, 0, s, s);
        c.fillStyle = ink.darkRed; c.fillRect(0, s - b, s, b); c.fillRect(s - b, 0, b, s);
        c.fillRect(0, s * .2, s, s * .035); c.fillRect(0, s * .78, s, s * .035);
        c.fillStyle = ink.brick; c.fillRect(0, s * .235, s - b, s * .545); // a long amount is small, so it stands on the darker red
        c.fillStyle = ink.cream; c.textAlign = 'center'; c.textBaseline = 'middle';
        let size = s * .47;
        do c.font = `800 ${size}px Archivo, "DM Sans", sans-serif`; while (c.measureText(label).width > s * .86 && (size *= .92) > 6);
        c.fillText(label, s * .48, s * .52);
      });
      this.boxes.set(label, box);
    }
    return box;
  }

  /** Three skies in flat bands, each drawn once. The page only fades from one to the next. */
  private paintAirs() {
    const { L, D } = this, { W, u, horizon: hz } = L;
    this.airs.forEach((air, i) => {
      const [top, ...bands] = skies[i];
      air.width = W * D; air.height = (hz + 2) * D; air.style.width = W + 'px'; air.style.height = hz + 2 + 'px';
      const c = air.getContext('2d')!;
      c.setTransform(D, 0, 0, D, 0, 0);
      c.fillStyle = top; c.fillRect(0, 0, W, hz + 2);
      bands.forEach((colour, k) => {
        const y = hz - hz * [.56, .3, .13][k];
        c.fillStyle = colour; c.beginPath(); c.moveTo(0, y);
        c.bezierCurveTo(W * .3, y - 16 * u, W * .6, y + 14 * u, W, y - 6 * u);
        c.lineTo(W, hz + 2); c.lineTo(0, hz + 2); c.fill();
      });
      if (i !== 1) return;
      c.fillStyle = ink.cream;
      for (let k = 0; k < 46; k++) {
        // None of them between the letters of the headline.
        const [left, top, right, low] = L.tall ? [0, 66, 350, 168] : L.short ? [225, 44, 470, 116] : [380, 84, 1180, 330];
        const x = (k * .6180339 % 1) * W, y = (k * .7548776 % 1) * hz * .8, r = (k % 7 ? 1.1 : 2.1) * Math.max(1, u * 1.1);
        if (x > left * u && x < right * u && y > top * u && y < low * u) continue;
        c.globalAlpha = k % 3 ? .55 : .95; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill();
      }
      c.globalAlpha = 1;
    });
  }

  private paintStill() {
    const { L, D, still, art } = this, { W, H, u, horizon: hz } = L;
    still.width = W * D; still.height = H * D; still.style.width = W + 'px'; still.style.height = H + 'px';
    const c = still.getContext('2d')!;
    c.setTransform(D, 0, 0, D, 0, 0);
    const rise = u * (L.tall ? .38 : L.short ? .28 : .62);
    c.save(); c.translate(0, hz - 282 * rise); c.scale(W / 1440, rise);
    c.fillStyle = '#2f6d7b'; c.fill(new Path2D('M0 114l72-19 100 61 56 12 148 61 84-18 116 44 175-2 77-27 61-5 26 5 151-47 100 39 150-57 124 24v105H0z'));
    c.fillStyle = '#255d6e'; c.fill(new Path2D('M0 126l125 50 74-2 109 45 70 4 79 28 161 28h140l156-32 63 4 102-38 78 13 283-91v152H0z'));
    c.restore();
    c.fillStyle = '#17475d'; c.fillRect(0, hz, W, H);
    for (const [colour, part] of [['#134056', .22], ['#10384d', .52]] as const) { c.fillStyle = colour; c.fillRect(0, mix(hz, L.floor, part), W, H); }
    c.fillStyle = ink.edge; c.fillRect(0, hz - 1, W, 2);
    this.paintSails(c);
    const mirrored = (image: HTMLImageElement, x: number, y: number, w: number, h: number) => {
      c.save(); c.translate(x + w, y); c.scale(-1, 1); c.drawImage(image, 0, 0, w, h); c.restore();
    };
    mirrored(art.cape, L.lampX - 192 * L.cape, hz - 326 * L.cape, 404 * L.cape, 360 * L.cape);
    const t = u * (L.tall ? .42 : L.short ? .36 : .82);
    mirrored(art.town, W - 330 * t, hz - 222 * t, 330 * t, 280 * t);
    c.drawImage(this.quays[0], 0, L.deck, L.quay, L.foot - L.deck);
    c.drawImage(this.quays[1], L.pier, L.pierDeck, W - L.pier, L.foot - L.pierDeck);
    if (L.tall) {
      c.fillStyle = ink.wall; c.fillRect(0, L.floor, W, H);
      c.fillStyle = ink.edge; c.fillRect(0, L.floor, W, 7 * u);
      c.fillStyle = ink.shade; c.fillRect(0, L.floor + 7 * u, W, 5 * u);
    }
  }

  /** The town with every window bright and flags out, laid over the quiet one for a moment when a payment is through. */
  private paintCheer() {
    const { L, D, cheer, art } = this, { u } = L, t = u * (L.tall ? .42 : L.short ? .36 : .82), w = 330 * t, h = 280 * t;
    cheer.width = w * D; cheer.height = h * D;
    cheer.style.cssText = `left:${L.W - w}px;top:${L.horizon - 222 * t}px;width:${w}px;height:${h}px`;
    const c = cheer.getContext('2d')!;
    c.setTransform(D, 0, 0, D, 0, 0);
    c.save(); c.translate(w, 0); c.scale(-1, 1); c.drawImage(art.party, 0, 0, w, h); c.restore();
  }
  private paintSails(c: CanvasRenderingContext2D) {
    const { L } = this, { u, horizon } = L;
    for (const [part, size, sail] of [[.44, .62, ink.coral], [.6, .4, ink.amber]] as const) {
      const x = L.W * (L.tall ? part + .02 : part), s = size * u * (L.tall ? .7 : L.short ? .6 : 1);
      c.save(); c.translate(x, horizon + 7 * s); c.scale(s, s);
      c.fillStyle = sail; c.beginPath(); c.moveTo(-2, 0); c.lineTo(-2, -58); c.lineTo(-32, 0); c.fill();
      c.fillStyle = ink.cream; c.beginPath(); c.moveTo(3, 0); c.lineTo(3, -46); c.lineTo(24, 0); c.fill();
      c.fillStyle = ink.night; c.beginPath(); c.moveTo(-36, 4); c.lineTo(32, 4); c.lineTo(22, 13); c.lineTo(-26, 13); c.fill();
      c.restore();
    }
  }

  /* ---- where things are ---- */
  spot(way: Way, s: number) { return (way === 'out' ? this.L.out : this.L.back)(s); }
  private size(y: number) { const { L } = this; return mix(1, L.tall ? .72 : .74, clamp((L.near - y) / (L.near - L.rear))); }
  private place(h: Harbour) {
    const { way, s } = h.tug, at = this.spot(way, s), a = this.spot(way, s - .012), b = this.spot(way, s + .012);
    // The water lies almost flat, so a small step up the picture is a long way out.
    const heading = way === 'out' ? 0 : Math.atan2(-(b.y - a.y) * 2.6, b.x - a.x);
    const bob = this.calm ? 0 : Math.sin(h.t * 2.1) * 2 * this.L.u;
    return { x: at.x, y: at.y + bob, size: this.size(at.y), turn: heading };
  }
  private aboard(h: Harbour): Point {
    const { L } = this, p = this.place(h);
    return { x: p.x + 100 * L.k * p.size * Math.cos(p.turn), y: p.y - 92 * L.k * p.size - L.crate * p.size / 2 };
  }
  private crateAt(h: Harbour): Point {
    const { L } = this, berth = { x: L.berth, y: L.pierDeck - L.crate / 2 }, shed = { x: L.shed, y: L.deck - L.crate / 2 };
    const hop = (a: Point, b: Point, t: number) => ({ x: mix(a.x, b.x, soft(t)), y: mix(a.y, b.y, t) - Math.sin(clamp(t) * Math.PI) * L.crate * (h.veil.a > .5 ? .3 : 1.2) });
    if (h.landed) return berth;
    if (h.phase === 'incoming') return h.pt < 1.12 ? this.aboard(h) : hop(this.aboard(h), shed, clamp((h.pt - 1.12) / .35));
    if (h.phase === 'intro') return shed;
    if (h.phase === 'load') return h.pt < .6 ? { x: mix(-L.crate, shed.x, soft((h.pt - .24) / .36)), y: shed.y } : hop(shed, this.aboard(h), clamp((h.pt - .6) / .35));
    if (h.phase === 'unload') return hop(this.aboard(h), berth, clamp(h.pt / .3));
    return this.aboard(h);
  }

  /* ---- drawing ---- */
  private drawTug(h: Harbour) {
    const { g, L, ends } = this, p = this.place(h), k = L.k * p.size, cos = Math.cos(p.turn), sin = Math.sin(p.turn);
    const w = 450 * k, top = -286 * k;
    if (h.tug.v > .06 && !this.calm) {
      g.fillStyle = ink.foam;
      const pace = Math.min(1, h.tug.v * 1.4), back = this.spot(h.tug.way, h.tug.s - .05), dx = back.x - p.x, dy = back.y - p.y, step = Math.hypot(dx, dy) || 1;
      for (let i = 0; i < 4; i++) {
        const q = (h.t * 1.7 + i / 4) % 1, len = (12 + 46 * q) * L.length / 236 * pace, far = w * (.42 + q * .5);
        g.fillRect(p.x + dx / step * far - len / 2, p.y + dy / step * far * .5 - 2 * L.u + (i % 2) * 6 * L.u * p.size, len, 3 * L.u * p.size * (1 - q) + .5);
      }
    }
    g.fillStyle = ink.night; g.globalAlpha = .55;
    g.beginPath(); g.ellipse(p.x, p.y + 1, Math.abs(cos) * w * .45 + Math.abs(sin) * 78 * k, 15 * k, 0, 0, 7); g.fill(); g.globalAlpha = 1;
    // A turning tug shows its side and one end at once, like a box: each as wide as you can see of it.
    const end = Math.abs(sin), side = Math.abs(cos), face = sin > 0 ? ends.stern : ends.bow;
    const push = h.gateHit > h.t - .5 ? -Math.sin((h.t - h.gateHit) * 6.3) * 9 * L.u : 0;
    g.save(); g.translate(p.x + push, p.y);
    g.rotate((h.tug.tilt * Math.sign(cos || 1) + (this.calm ? 0 : Math.sin(h.t * 1.7) * .007)) * side);
    if (side > .03) {
      g.save(); g.scale(side, 1);
      g.drawImage(this.tug[cos >= 0 ? 0 : 1], -w / 2, top, w, 300 * k); g.restore();
    }
    if (end > .06) {
      const width = 180 * k * end, at = -Math.sign(sin) * cos;
      g.drawImage(face, at * 76 * k - 48 * k * cos - width / 2, top, width, 300 * k);
      g.drawImage(ends.hull, at * 184 * k - width / 2, top, width, 300 * k);
    }
    g.restore();
    const since = h.t - h.toot;
    if (since < 1.2 && !this.calm) {
      g.fillStyle = ink.cream;
      for (let i = 0; i < 3; i++) {
        const q = clamp(since - i * .13); if (!q || q >= 1) continue;
        g.beginPath(); g.arc(p.x - 140 * k * cos - q * 40 * k + i * 5 * k, p.y - 200 * k - q * 84 * k, (13 + q * 20) * k * (1 - q * q), 0, 7); g.fill();
      }
    }
  }
  private drawFog(f: { at: number; a: number }, way: Way, t: number, tall = 1) {
    if (f.a <= .01) return;
    const { g, L } = this, at = this.spot(way, f.at), s = way === 'out' ? this.size(at.y) : .86;
    strips.forEach(([dx, sw, up, sh], i) => {
      const a = soft(clamp(f.a * 1.6 - (i % 5) * .13)); if (!a) return;
      const slide = (1 - a) * L.fogW * .7 * (i % 2 ? -1 : 1), drift = this.calm ? 0 : Math.sin(t * .8 + i * 2.1) * 8 * L.u, w = L.fogW * sw * s;
      g.globalAlpha = Math.min(1, a * 1.6);
      g.drawImage(this.mist[i], at.x + dx * L.fogW * s + slide + drift - w / 2, at.y + 13 * L.u - (up + sh) * L.fogH * s * tall, w, sh * L.fogH * s * tall);
    });
    g.globalAlpha = 1;
  }
  /** Fog over the far pier and the water before it. The light parts it. */
  private drawVeil(h: Harbour) {
    if (h.veil.a <= .01) return;
    const { g, L } = this, { u } = L;
    const banks = [[L.berth + 6 * u, L.pierDeck + 16 * u, 1.02], [L.x1 + 8 * u, L.far + 22 * u, .98],
      [mix(L.x1, L.berth, .45), mix(L.far, L.pierDeck, .5) + 16 * u, .8]] as const;
    // Where the wall of the pier carries a name and an amount, they stay in front of any fog.
    g.save(); g.beginPath(); g.rect(0, 0, L.pier, L.bottom); g.rect(L.pier, 0, L.W - L.pier, L.tall ? L.bottom : L.pierDeck + 12 * u); g.clip();
    banks.forEach(([x, y, size], k) => strips.forEach(([dx, sw, up, sh], i) => {
      const a = soft(clamp(h.veil.a * 1.5 - ((i + k * 2) % 5) * .1)); if (!a) return;
      const w = L.fogW * sw * size, tall = L.fogH * size, slide = (1 - a) * L.fogW * .8 * (i % 2 ? -1 : 1), drift = this.calm ? 0 : Math.sin(h.t * .7 + i * 2.1 + k) * 7 * u;
      g.globalAlpha = Math.min(1, a * 1.6);
      g.drawImage(this.mist[i], x + dx * L.fogW * size + slide + drift - w / 2, y - (up + sh) * tall, w, sh * tall);
    }));
    g.restore();
  }
  /** Three gulls go up when a payment is through. */
  private drawGulls(h: Harbour) {
    const since = h.t - h.settledAt;
    if (since > 1.5 || this.calm || h.pay.state !== 'settled') return;
    const { g, L } = this, u = L.u * (L.tall || L.short ? .62 : 1);
    g.strokeStyle = ink.cream; g.lineWidth = 3.4 * u; g.lineCap = 'round';
    for (let i = 0; i < 3; i++) {
      const q = clamp(since / 1.5 - i * .06); if (!q || q >= 1) continue;
      const x = L.berth + (-70 - i * 34) * u * q * 1.7, y = L.pierDeck - L.crate * 1.25 - (60 + i * 24) * u * q, flap = Math.sin(since * 17 + i) * 8 * u, s = (13 - i * 2) * u;
      g.globalAlpha = 1 - q * q; g.beginPath(); g.moveTo(x - s, y - flap); g.quadraticCurveTo(x - s * .4, y - s * .3 - flap * .3, x, y); g.quadraticCurveTo(x + s * .4, y - s * .3 - flap * .3, x + s, y - flap); g.stroke();
    }
    g.globalAlpha = 1;
  }
  private drawGate(h: Harbour) {
    if (h.gate <= 0) return;
    const { g, L } = this, u = L.length / 236, bow = L.out(GATE).x + L.length * .52, hit = h.t - h.gateHit, shake = hit < .5 && hit > 0 ? Math.sin(hit * 40) * (0.5 - hit) * .12 : 0;
    const y = L.near, height = 128 * u, thick = 19 * u, long = 212 * u, x = bow + 26 * u;
    const drop = h.gate * h.gate, up = (1 - drop) * -1.35 + shake;
    g.fillStyle = ink.night; g.fillRect(x - 13 * u, y - height, 26 * u, height + 14 * u);
    g.fillStyle = ink.edge; g.fillRect(x - 18 * u, y - height - 9 * u, 36 * u, 13 * u);
    g.save(); g.translate(x, y - height + 16 * u); g.rotate(-up);
    g.fillStyle = ink.night; g.fillRect(-long - 3 * u, -thick / 2 - 3 * u, long + 26 * u, thick + 6 * u);
    g.fillStyle = ink.cream; g.fillRect(-long, -thick / 2, long + 20 * u, thick);
    g.fillStyle = ink.night;
    for (let i = 0; i < 6; i++) { const at = -long + 6 * u + i * 38 * u; g.beginPath(); g.moveTo(at + 9 * u, -thick / 2); g.lineTo(at + 27 * u, -thick / 2); g.lineTo(at + 18 * u, thick / 2); g.lineTo(at, thick / 2); g.fill(); }
    g.restore();
    g.fillStyle = ink.cream; g.beginPath(); g.arc(x, y - height + 16 * u, 9 * u, 0, 7); g.fill();
  }
  private drawLight(h: Harbour) {
    const { light } = h;
    if (light.state === 'off') return;
    const { g, L } = this, { lamp } = L, to = { x: L.berth, y: L.pierDeck - L.crate / 2 }, wide = L.crate * .82;
    const dx = to.x - lamp.x, dy = to.y - lamp.y, len = Math.hypot(dx, dy), nx = -dy / len, ny = dx / len;
    const reach = light.state === 'out' ? soft(light.t / .38) : light.state === 'home' ? 1 - soft(light.t / .34) : 1;
    const open = light.state === 'shut' ? 1 - soft(light.t / .22) : 1;
    const cone = (part: number, colour: string) => {
      const p = (r: number, s: number) => { const w = mix(5 * L.u, wide, r) * open * part; return [lamp.x + dx * r + nx * w * s, lamp.y + dy * r + ny * w * s] as const; };
      g.fillStyle = colour; g.beginPath(); g.moveTo(...p(0, 1)); g.lineTo(...p(reach, 1)); g.lineTo(...p(reach, -1)); g.lineTo(...p(0, -1)); g.fill();
    };
    if (reach > .01) cone(1, ink.light);
    // One lamp, however fast somebody presses: each press is a short bright blink inside the same beam.
    if (light.flash > 0 && light.state === 'on') cone(.3 + .7 * light.flash, ink.pale);
    if (light.state === 'on' || light.state === 'shut') {
      g.fillStyle = light.flash > .4 ? ink.pale : ink.light; g.beginPath(); g.arc(to.x, to.y, L.crate * mix(.6, 1, open), 0, 7); g.fill();
      if (!h.landed) { // nobody there: only the empty place
        g.strokeStyle = ink.night; g.lineWidth = Math.max(1.6, L.crate * .05); g.setLineDash([L.crate * .16, L.crate * .12]);
        g.strokeRect(to.x - L.crate / 2, to.y - L.crate / 2, L.crate, L.crate); g.setLineDash([]);
      }
    }
    g.fillStyle = ink.pale; g.beginPath(); g.arc(lamp.x, lamp.y, (17 + 7 * light.flash) * L.cape, 0, 7); g.fill();
  }
  private drawCrate(h: Harbour, at: Point, size: number, bump = 0) {
    const { g, L } = this, s = L.crate * size, w = s * (1 + bump * .16), tall = s * (1 - bump * .2);
    const gift = h.phase === 'incoming' || h.phase === 'intro', label = money(gift ? h.gift : h.pay.amount).replace(/\.00$/, '');
    g.drawImage(this.crate(label), at.x - w / 2, at.y + s / 2 - tall, w, tall);
    if (gift) { // the note that hangs on it
      g.save(); g.translate(at.x + s * .2, at.y - s * .52); g.rotate(.13);
      g.fillStyle = ink.night; g.fillRect(-s * .27, -s * .32, s * .56, s * .6);
      g.fillStyle = ink.cream; g.fillRect(-s * .29, -s * .34, s * .56, s * .6);
      g.fillStyle = ink.edge; for (let i = 0; i < 4; i++) g.fillRect(-s * .21, -s * .24 + i * s * .12, s * (i === 3 ? .22 : .4), s * .045);
      g.restore();
    }
  }
  private drawHalves(h: Harbour) {
    const both = h.pay.sides;
    if (!both) return;
    const { g, L } = this, p = clamp(h.pull.p, 0, 1.08), q = clamp(p), s = L.crate, c = L.card, u = L.u;
    const w = mix(s / 2, c.w, q), tall = mix(s, c.h, q), edgeX = mix(L.berth, Math.min(L.berth, L.W - c.w - 12 * u), q);
    const cy = mix(L.pierDeck - s / 2, L.pierDeck - c.h / 2 - u * 14, q), gap = c.gap * p, tooth = mix(s * .07, c.w * .055, q);
    const face = this.crate(money(h.pay.amount).replace(/\.00$/, ''));
    both.forEach((side, i) => {
      const edge = i ? edgeX : edgeX - gap, reach = i ? w : -w, y0 = cy - tall / 2, sign = i ? 1 : -1;
      const teeth = () => { for (let j = 0; j <= 6; j++) g.lineTo(edge + (j % 2 ? 1 : -1) * tooth, y0 + tall * j / 6); };
      g.fillStyle = ink.brick; g.beginPath(); g.moveTo(edge + reach, y0); teeth(); g.lineTo(edge + reach, y0 + tall); g.fill();
      const old = clamp(1 - q * 2.8);
      if (old) { g.globalAlpha = old; g.drawImage(face, i ? face.width / 2 : 0, 0, face.width / 2, face.height, i ? edge : edge - w, y0, w, tall); g.globalAlpha = 1; }
      g.strokeStyle = ink.cream; g.lineWidth = Math.max(1.5, 3 * u); g.beginPath(); teeth(); g.stroke();
      const shown = clamp((q - .45) / .3);
      if (!shown) return;
      const mx = edge + reach / 2 + sign * tooth * .4, room = c.w * .84;
      const text = (value: string, size: number, dy: number, weight: number) => {
        g.font = `${weight} ${size * q}px Archivo, "DM Sans", sans-serif`;
        const wide = g.measureText(value).width; if (wide > room * q) g.font = `${weight} ${size * q * room * q / wide}px Archivo, "DM Sans", sans-serif`;
        g.fillText(value, mx, cy + dy * q); return Math.min(wide, room * q);
      };
      g.globalAlpha = shown; g.fillStyle = ink.cream; g.textAlign = 'center'; g.textBaseline = 'middle';
      text((i ? '+' : '−') + money(side.row.amount), c.h * .31, h.pay.kind === 'yours' ? -c.h * .2 : 0, 760);
      // An example has no account behind it, so it has no balance to show either.
      if (h.pay.kind !== 'yours') return void (g.globalAlpha = 1);
      const cut = text(money(side.before), c.h * .145, c.h * .11, 560);
      g.fillRect(mx - cut / 2 - 3 * u, cy + c.h * .105 * q, cut + 6 * u, Math.max(1, 1.6 * u)); // the old balance, crossed out
      text(money(side.after), c.h * .16, c.h * .31, 680);
      g.globalAlpha = 1;
    });
  }

  draw(h: Harbour) {
    const { L, D } = this, { u } = L, g = this.g = this.low;
    g.setTransform(D, 0, 0, D, 0, -L.middle * D); g.clearRect(0, L.middle, L.W, L.bottom - L.middle);
    g.fillStyle = ink.glint;
    for (let i = 0; i < 16; i++) {
      const p = (i * .618) % 1, y = mix(L.horizon + 10 * u, L.bottom - 26 * u, ((i * .37) % 1) ** 1.2), z = (y - L.horizon) / (L.floor - L.horizon);
      const w = (26 + 90 * z) * u * (L.tall || L.short ? .6 : 1) * (this.calm ? 1 : .75 + .25 * Math.sin(h.t * 1.1 + i * 2));
      g.fillRect(p * L.W - w / 2 + (this.calm ? 0 : Math.sin(h.t * .5 + i) * 8 * u), y, w, 1.5 + 2 * z);
    }
    const p = this.place(h), behind = p.y < L.pierDeck, at = this.crateAt(h);
    const riding = h.phase === 'incoming' ? h.pt < 1.12 : h.aboard && !['intro', 'load', 'unload'].includes(h.phase);
    const boat = () => { this.drawTug(h); if (riding) this.drawCrate(h, at, p.size); };
    if (behind) boat();
    this.drawFog(h.fog.back, 'back', h.t);
    g.drawImage(this.quays[0], 0, L.deck, L.quay, L.foot - L.deck);
    g.drawImage(this.quays[1], L.pier, L.pierDeck, L.W - L.pier, L.foot - L.pierDeck);
    if (L.tall) { g.fillStyle = ink.wall; g.fillRect(0, L.floor, L.W, 14 * u); g.fillStyle = ink.edge; g.fillRect(0, L.floor, L.W, 7 * u); g.fillStyle = ink.shade; g.fillRect(0, L.floor + 7 * u, L.W, 5 * u); }
    // the one place where the crate belongs
    g.fillStyle = ink.cream;
    for (const d of [-1, 1]) g.fillRect(L.berth + d * (L.crate / 2 + 5 * u) - 2 * u, L.pierDeck - 14 * u, 4 * u, 14 * u);
    if (h.oldCrate) { const x = L.berth + soft(h.oldCrate) * (L.W - L.berth + L.crate); g.drawImage(this.crate(this.lastLabel), x - L.crate / 2, L.pierDeck - L.crate, L.crate, L.crate); }
    else if (h.landed) this.lastLabel = money(h.pay.amount).replace(/\.00$/, '');
    if (h.pay.kind === 'whatif' && h.phase === 'load' && h.pt < .24) g.drawImage(this.crate(money(h.gift).replace(/\.00$/, '')), mix(L.shed, -L.crate * 1.5, soft(h.pt / .24)) - L.crate / 2, L.deck - L.crate, L.crate, L.crate);
    // This one stands around the tug: high behind it, low in front, so everybody sees who is waiting there.
    this.drawFog(h.mist, 'out', h.t);
    if (!behind) boat();
    this.drawGate(h);
    this.drawFog(h.fog.out, 'out', h.t);
    this.drawFog(h.mist, 'out', h.t, .5);
    // What the fog hides stays hidden, until the light is on it.
    const under = h.pull.p <= .012 && h.light.state !== 'on' && (h.landed || h.veil.a > .3 && h.phase === 'unload');
    if (under) this.drawCrate(h, at, 1, h.landed ? Math.sin(h.bump * Math.PI) * h.bump : 0);
    this.drawVeil(h);
    if (h.pull.p < .3) this.drawLight(h);
    if (h.landed && h.pull.p > .012) this.drawHalves(h);
    else if (!riding && !under) this.drawCrate(h, at, 1, h.landed ? Math.sin(h.bump * Math.PI) * h.bump : 0);
    this.drawGulls(h);

    const lit = h.light.state !== 'off' || h.pull.p > .012;
    if (lit || this.lit) {
      const s = this.g = this.high;
      s.setTransform(D, 0, 0, D, 0, -L.top * D); s.clearRect(0, L.top, L.W, L.middle - L.top);
      if (h.pull.p < .3) this.drawLight(h);
      if (h.landed && h.pull.p > .012) this.drawHalves(h);
    }
    this.lit = lit;
  }
  private lastLabel = '$40';
}
