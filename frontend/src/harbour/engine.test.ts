import { describe, expect, test } from 'vitest';
import seed from '../demo/seed.json';
import example from './example.json';
import type { Account } from '../types';
import { Harbour, rounds } from './engine';
import { Example, Payment } from './payment';

const [checking, savings] = seed.accounts as Account[];
const cast = example as Account[];
const frame = 1 / 60;
const run = (h: Harbour, seconds: number, each?: () => void) => { for (let i = 0; i < seconds * 60; i++) { h.update(frame); each?.(); } };
const until = (h: Harbour, done: () => boolean, seconds = 40) => {
  let time = 0;
  while (!done()) { h.update(frame); time += frame; if (time > seconds) throw new Error(`Never happened in ${h.round}/${h.phase}/${h.pay.state}`); }
  return time;
};
const film = () => new Harbour(cast, true);

/** A visitor's payment with a sample bank behind it: it keeps every request and answers when its answer is home. */
function visit(h: Harbour, amount = 40, from = checking, to = savings) {
  const pay = new Payment('yours', amount, from, to), bank = { requests: 0, moved: 0 };
  pay.wire = {
    deliver: () => { bank.requests++; if (!pay.posted) { bank.moved++; pay.posted = true; } },
    reply: () => pay.hear({ state: 'made' }),
  };
  h.take(pay);
  h.press();
  return { pay, bank };
}

/** What the page may say, whatever happens on the water. */
function honest(h: Harbour) {
  const { words, presses, payments, state } = h.told, all = words.join(' '), { pay } = h;
  const faults = [
    payments !== undefined && payments > 1 && 'paid ' + payments + ' times',
    h.landed && !pay.posted && 'a crate on the pier which the bank doesn’t have',
    payments === undefined && state !== 'waiting' && 'not known, but the button says ' + state,
    payments === undefined && !presses && 'not known without a press',
    payments === 1 && state !== 'sent' && 'paid, but the button says ' + state,
    payments === 0 && presses > 0 && pay.state !== 'refused' && 'says nothing was paid after a press',
    state === 'waiting' && /paid once|One payment|arrived|came late|all along/.test(all) && 'an answer in the headline while the button waits: ' + all,
    state === 'sent' && /Did |No reply|Not there/.test(all) && 'a question after the answer: ' + all,
    h.phase !== 'load' && /all along|No reply/.test(all) && !pay.wasLost && 'something got lost that never was: ' + all,
    state !== 'waiting' && payments === 1 && presses === 0 && 'paid without a press',
    pay.unfinished && pay.balances[0] !== pay.from.balance && 'a new balance before the answer',
    pay.state === 'settled' && Math.round((pay.balances[0] + pay.balances[1]) * 100) !== Math.round((pay.from.balance + pay.to.balance) * 100) && 'the balances don’t add up',
  ].filter(Boolean);
  if (faults.length) throw new Error(faults.join(', '));
}

test('the film goes on by itself: three rounds, none over twelve seconds, none twice in a row', () => {
  const h = film(), seen: string[] = [h.round];
  for (let i = 0; i < 9; i++) {
    const { pay } = h;
    expect(until(h, () => { honest(h); return h.pay !== pay; })).toBeLessThanOrEqual(12);
    seen.push(h.round);
  }
  expect(seen.slice(0, 6)).toEqual([...rounds, ...rounds]);
});

test('the question and its answer are both there by about second four, and nobody sees the crate land before', () => {
  const h = film();
  const question = until(h, () => h.told.words[0] === 'No reply from the bank.');
  expect(question).toBeLessThan(2.6);
  expect(h.veil.a).toBe(1);
  expect(h.pay.presses).toBe(1);
  expect(question + until(h, () => h.told.words[1] === 'You paid once.')).toBeLessThan(4.3);
  expect(h.pay.presses).toBe(2);
});

test.each([['reply', 2, 'You paid once.'], ['ten', 10, 'One payment.'], ['money', 2, 'You paid once.']] as const)(
  'round %s ends after %i presses with one payment', (round, presses, last) => {
    const h = film();
    h.begin(round, true);
    until(h, () => h.pay.finished);
    expect([h.told.presses, h.told.payments, h.told.words[1]]).toEqual([presses, 1, last]);
    expect(h.pay.sides).toHaveLength(2);
  });

test('the film has payments of its own and never reaches the visitor’s', () => {
  const h = film();
  run(h, 3);
  const { pay, bank } = visit(h, 100);
  until(h, () => pay.finished);
  expect(h.told.words).toEqual(['$100 arrived.', 'You paid once.']);
  expect(pay.balances).toEqual([9877.83, 7515.96]);
  // Their payment keeps the stage for a good while. Then the film starts its own three examples, between its own people.
  expect(until(h, () => h.pay !== pay)).toBeGreaterThan(19);
  run(h, 60, () => { expect(h.pay).toBeInstanceOf(Example); expect([h.pay.to.accountName, h.pay.amount]).toEqual({ reply: ['Sam', 40], ten: ['Taxi', 18], money: ['Landlord', 1600] }[h.round]); });
  expect([pay.presses, pay.state, bank.moved, h.record]).toEqual([1, 'settled', 1, { presses: 1, payments: 1 }]);
});

test('each round has its own payment, and the last one stays whole until the next crate appears', () => {
  const h = film(), firsts = new Set<string>();
  let before = h.told;
  for (let i = 0; i < 30 * 60; i++) {
    h.update(frame);
    const { told } = h;
    if (told.value !== before.value) expect(told.pay).not.toBe(before.pay);
    else expect(told.pay.to).toBe(before.pay.to);
    firsts.add(told.words[0]);
    before = told;
  }
  for (const first of ['You pay for dinner.', 'You pay the taxi.', 'You pay the rent.']) expect(firsts).toContain(first);
});

test('every headline of the film stands long enough to be read, and the film takes about sixteen seconds', () => {
  // The lines take a third of a second to change places. Only then does a headline stand still.
  const h = film(), stands: { [words: string]: number } = {}, change = .33, words = () => h.told.words.join(' ');
  let time = 0;
  do {
    const now = words();
    stands[now] = until(h, () => words() !== now) - change;
    time += stands[now] + change;
  } while (words() !== 'You pay for dinner. Did it go?');
  expect(Object.keys(stands)).toEqual(['You pay for dinner. Did it go?', 'No reply from the bank. Did the $40 go?', 'It was there all along. You paid once.',
    'You pay the taxi. Did it go?', 'Ten presses. One payment.', 'You pay the rent. Did it go?', 'Not there yet. So it sails on.', 'It came late. You paid once.']);
  for (const [headline, seconds] of Object.entries(stands)) expect(seconds, headline).toBeGreaterThan(1.2);
  expect(stands['No reply from the bank. Did the $40 go?']).toBeGreaterThan(1.4);
  for (const end of ['It was there all along. You paid once.', 'Ten presses. One payment.', 'It came late. You paid once.']) expect(stands[end] + change).toBeGreaterThan(1.99);
  expect(time).toBeLessThan(16.1);
});

test('in the third round the tug itself stands in the fog, in plain sight and well before the pier', () => {
  const h = film();
  h.begin('money', true);
  until(h, () => h.pay.state === 'lost');
  expect(h.told.words).toEqual(['You pay the rent.', 'Did it go?']);
  expect([h.veil.on, h.mist.on, h.landed, h.pay.posted]).toEqual([false, true, false, false]);
  expect(h.tug.s).toBeCloseTo(.5, 1);
  until(h, () => h.pay.finished);
  expect(h.mist.on).toBe(false);
});

test('only the first press of a visitor says that it is about their own accounts now', () => {
  const h = film(), { pay } = visit(h);
  expect(h.handover).toBe(true);
  until(h, () => pay.finished);
  visit(h);
  expect(h.handover).toBe(false);
});

test('thirteen fast presses are one payment', () => {
  const h = film(), { pay, bank } = visit(h);
  for (let i = 0; i < 12; i++) { run(h, .1, () => honest(h)); h.press(); }
  until(h, () => { honest(h); return pay.finished; });
  expect([pay.presses, bank.moved, h.told.payments]).toEqual([13, 1, 1]);
  expect(h.told.words).toEqual(['13 presses.', 'One payment.']);
});

test('two presses without fog don’t say that anything got lost', () => {
  const h = film(), { pay } = visit(h);
  run(h, .3);
  h.press();
  until(h, () => { honest(h); return pay.finished; });
  expect(h.told.words).toEqual(['Two presses.', 'One payment.']);
});

test('a cut on the way back leaves the money there and only the reply missing', () => {
  const h = film(), { pay, bank } = visit(h);
  h.cut('back');
  until(h, () => h.held > .2);
  expect([bank.moved, h.told.payments, h.told.words[0], pay.balances[0]]).toEqual([1, undefined, 'No reply from the bank.', 9977.83]);
  h.press();
  until(h, () => pay.finished);
  expect([bank.moved, h.told.words[0]]).toEqual([1, 'It was there all along.']);
});

test('a cut on the way out keeps the request from the bank until the same crate gets there', () => {
  const h = film(), { pay, bank } = visit(h);
  h.cut('out');
  until(h, () => h.held > .2);
  run(h, 3);
  expect([bank.requests, h.landed]).toEqual([0, false]);
  h.press();
  until(h, () => pay.finished);
  expect([bank.moved, h.told.words[0]]).toEqual([1, 'It came late.']);
});

test('nobody presses for a visitor: left alone, the fog lifts', () => {
  const h = film(), { pay } = visit(h);
  h.cut('back');
  until(h, () => pay.finished, 20);
  expect(pay.presses).toBe(1);
});

describe('any order of presses and cuts', () => {
  test.each(Array.from({ length: 24 }, (_, i) => i + 1))('moves the money once (%i)', seedNumber => {
    let state = seedNumber * 7919;
    const random = () => (state = state * 16807 % 2147483647) / 2147483647;
    const h = film();
    run(h, random() * 9);
    for (let turn = 0; turn < 4; turn++) {
      const { pay, bank } = visit(h);
      run(h, 5 + random() * 5, () => {
        const r = random();
        if (r < .05) h.press();
        else if (r < .06) h.cut('out');
        else if (r < .07) h.cut('back');
        else if (r < .074) { h.hold(1); h.release(); }
        honest(h);
      });
      until(h, () => { honest(h); return pay.finished; });
      expect(bank.moved).toBe(1);
      run(h, random() * 4);
    }
  });
});

test.each(rounds)('a hand takes over in the middle of %s', round => {
  for (const at of [.1, .5, 1, 1.6, 2.4, 3.3, 4.5]) {
    const h = film();
    h.begin(round, true);
    run(h, at);
    const { pay, bank } = visit(h);
    expect([h.told.presses, h.told.payments, h.told.state]).toEqual([1, undefined, 'waiting']);
    until(h, () => { honest(h); return pay.finished; });
    expect(bank.moved).toBe(1);
    run(h, 15, () => { expect(h.pay).toBe(pay); });
  }
});

test('a real bank decides alone: no crate on the pier and no answer before it has one', () => {
  const h = new Harbour([checking, savings], false), pay = new Payment('yours', 27.5, checking, savings);
  expect([h.told.words[0], h.told.payments, h.told.presses]).toEqual(['Press twice.', 0, 0]);
  run(h, 30);
  expect(h.pay.state).toBe('ready');
  h.take(pay); h.press();
  run(h, 12, () => honest(h));
  expect([h.landed, h.told.words[0], h.told.payments]).toEqual([false, 'No reply from the bank.', undefined]);
  pay.hear({ state: 'made' });
  expect([h.told.words[0], h.told.payments, pay.balances[0]]).toEqual(['$27.50 arrived.', 1, 9950.33]);
  until(h, () => h.phase === 'home');
  run(h, 90);
  expect(h.pay).toBe(pay);
});

test('refused: the crate comes home again and no balance has changed', () => {
  const h = new Harbour([checking, savings], false), pay = new Payment('yours', 40, checking, savings);
  h.take(pay); h.press();
  run(h, 2);
  pay.hear({ state: 'refused' });
  expect([h.told.words, h.told.payments, pay.balances[0]]).toEqual([['It wasn’t sent.', 'No money moved.'], 0, 9977.83]);
  until(h, () => h.phase === 'home');
  expect(h.landed).toBe(false);
});

test('a final answer stays final', () => {
  const pay = new Payment('yours', 40, checking, savings);
  pay.press(); pay.hear({ state: 'made' });
  pay.hear({ state: 'lost' }); pay.hear({ state: 'refused' }); pay.press();
  expect([pay.state, pay.presses, pay.payments]).toEqual(['settled', 2, 1]);
});

test('what if an AI sends it: first the refund with the note, then who reads it, and Send only rattles the barrier until the bank agrees', () => {
  const h = film(), { pay } = visit(h);
  until(h, () => pay.finished);
  h.imagine(checking, savings, 900, false, 'Only the note named it.', 12);
  expect([h.landed, h.told.words[0]]).toEqual([false, 'A $12 refund comes in.']);
  until(h, () => h.phase === 'intro');
  expect(h.told.words).toEqual(['The AI reads it:', 'send $900.']);
  until(h, () => h.phase === 'stopped');
  for (let i = 0; i < 6; i++) { h.press(); run(h, .2, () => honest(h)); }
  expect([h.told.presses, h.told.payments, h.told.state]).toEqual([0, 0, 'barred']);
  expect(h.told.words).toEqual(['The bank says no.', 'Only the note named it.']);
  h.imagine(checking, savings, 0, false, '');
  expect(h.told.words).toEqual(['How much?', 'Enter an amount.']);
  h.imagine(checking, savings, 900, true, 'Both accounts are yours.');
  run(h, 30);
  expect(h.told.words).toEqual(['The bank agrees.', 'Both accounts are yours.']);
  h.press();
  until(h, () => { honest(h); return h.pay.finished; });
  expect(h.told.words[0]).toBe('$900 arrived,');
  h.leave();
  expect([h.pay.kind, h.record]).toEqual(['film', { presses: 1, payments: 1 }]);
});

test('let through again, money that was stopped sails on, without a picture in between too', () => {
  for (const way of ['out', 'back'] as const) {
    const h = film(), { pay, bank } = visit(h);
    h.cut(way);
    h.settle(() => h.resting);
    expect(pay.state).toBe('lost');
    h.cut(way);
    h.settle(() => h.resting);
    expect([pay.state, bank.moved]).toEqual(['settled', 1]);
  }
});

test('what is told belongs to one payment, also while the next crate comes in', () => {
  const h = film(), { pay } = visit(h, 27.5);
  until(h, () => { expect(h.told.value).toBe(h.told.pay.amount); return h.turning; });
  expect([h.pay.kind, h.told.pay, h.told.value]).toEqual(['film', pay, 27.5]);
  h.settle(() => !h.turning, 1);
  expect([h.told.pay, h.told.value]).toEqual([h.pay, 40]);
});
