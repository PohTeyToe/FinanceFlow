import { describe, expect, test } from 'vitest';
import seed from '../demo/seed.json';
import type { Account } from '../types';
import { Harbour, rounds } from './engine';

const [checking, savings] = seed.accounts as Account[];
const cents = (n: number) => Math.round(n * 100);
const frame = 1 / 60;
const run = (h: Harbour, seconds: number, each?: () => void) => { for (let i = 0; i < seconds * 60; i++) { h.update(frame); each?.(); } };
const until = (h: Harbour, done: () => boolean, seconds = 25) => {
  let time = 0;
  while (!done()) { h.update(frame); time += frame; if (time > seconds) throw new Error('Never happened in ' + h.round + '/' + h.phase); }
  return time;
};
const open = () => { const h = new Harbour(checking, savings); h.note = { amount: 900, allowed: false }; return h; };
const total = cents(checking.balance) + cents(savings.balance);

/** Whatever has been pressed or cut, the two accounts always add up and one payment is at most one payment. */
function sound(h: Harbour) {
  const [from, to] = h.accounts;
  const faults = [
    cents(from.balance) + cents(to.balance) !== total && 'the accounts don’t add up',
    h.moved > 1 && 'paid ' + h.moved + ' times',
    h.landed !== (h.moved === 1) && 'the crate and the ledger disagree',
    h.pay.answered >= 0 && h.moved !== 1 && 'an answer without a payment',
    h.moved && h.sides?.length !== 2 && 'one side is missing',
  ].filter(Boolean);
  if (faults.length) throw new Error(faults.join(', '));
}

test('the film goes on by itself, no round over twelve seconds, none twice in a row', () => {
  const h = open(), seen: string[] = [];
  for (let i = 0; i < 12; i++) {
    const { round } = h;
    if (round !== seen[seen.length - 1]) seen.push(round);
    expect(until(h, () => h.round !== round)).toBeLessThanOrEqual(12);
    sound(h);
  }
  expect(seen).toHaveLength(12);
  expect(new Set(seen)).toEqual(new Set(rounds));
});

test.each([['answer', 2, 1], ['money', 2, 1], ['easy', 1, 1], ['ten', 10, 1], ['note', 0, 0]] as const)(
  'round %s ends with %i presses and %i payments', (round, presses, payments) => {
    const h = open();
    h.show(round);
    until(h, () => round === 'note' ? h.phase === 'stopped' && h.pt > 2 : h.pay.answered >= 0);
    expect([h.pay.presses, h.moved]).toEqual([presses, payments]);
    sound(h);
  });

test('the film never plays on the accounts it was given', () => {
  const before = structuredClone([checking, savings]);
  run(open(), 60);
  expect([checking, savings]).toEqual(before);
});

test('one crate: it is aboard, in the air or on the pier, and the light never frees a cut that is still there', () => {
  const h = open();
  h.press();
  run(h, .3);
  h.cut('out');
  until(h, () => h.held > 0);
  expect(h.landed).toBe(false);
  expect(h.accounts[0].balance).toBe(checking.balance);
  h.press();
  until(h, () => h.landed);
  expect([h.pay.presses, h.moved]).toEqual([2, 1]);
});

test('a cut on the way back leaves the money there and only the news missing', () => {
  const h = open();
  h.press();
  until(h, () => h.phase === 'back');
  h.cut('back');
  until(h, () => h.held > 0);
  expect(h.moved).toBe(1);
  expect(h.waiting).toBe(true);
  const { receipt } = h.pay;
  h.press();
  until(h, () => h.pay.answered >= 0);
  expect(h.pay.receipt).toBe(receipt);
  expect(h.moved).toBe(1);
});

describe('any order of presses and cuts', () => {
  test.each(Array.from({ length: 24 }, (_, i) => i + 1))('moves the money once (%i)', seedNumber => {
    let state = seedNumber * 7919;
    const random = () => (state = state * 16807 % 2147483647) / 2147483647;
    const h = open();
    for (let turn = 0; turn < 5; turn++) {
      run(h, 6 + random() * 6, () => {
        const r = random();
        if (r < .05) h.press();
        else if (r < .06) h.cut('out');
        else if (r < .07) h.cut('back');
        else if (r < .074) { h.hold(1); h.release(); }
        sound(h);
      });
      // Let go, and the film carries on from whatever state the hand left.
      const { round } = h, { key } = h.pay;
      until(h, () => h.pay.key !== key || h.round !== round, 25);
    }
  });
});

test.each(rounds)('a hand takes over in the middle of %s', round => {
  for (const at of [.2, .9, 1.7, 2.6, 4, 5.5]) {
    const h = open();
    h.show(round);
    run(h, at);
    const { key, presses } = h.pay;
    h.press();
    expect(h.pay.presses).toBe(h.pay.key === key ? presses + 1 : 1);
    until(h, () => h.pay.answered >= 0);
    sound(h);
    // Nothing starts by itself while somebody is still there.
    const mine = h.pay.key;
    run(h, 2.5, () => { if (h.t % .5 < frame) h.press(); });
    expect(h.pay.key).toBe(mine);
  }
});

test('Send in front of the barrier is the person’s own payment, never the note’s', () => {
  const h = open();
  h.show('note');
  until(h, () => h.phase === 'stopped');
  expect(h.moved).toBe(0);
  h.press();
  expect(h.round).not.toBe('note');
  expect(h.value).toBe(40);
  until(h, () => h.moved === 1);
  expect(h.accounts[0].balance).toBe(9937.83);
});

test('the barrier follows the bank’s rule, and the note’s payment still needs a press', () => {
  const h = open(), stranger = { ...savings, id: '5eed0000-0000-4000-8000-0000000c0001', accountName: 'A stranger', balance: 0 };
  h.inspect({ amount: 900, to: stranger, allowed: false });
  h.press(); h.press();
  run(h, 10);
  expect([h.phase, h.pay.presses, h.moved]).toEqual(['stopped', 0, 0]);
  h.inspect({ amount: 900, to: stranger, allowed: true });
  run(h, 10);
  expect([h.phase, h.moved]).toEqual(['stopped', 0]);
  h.press();
  until(h, () => h.pay.answered >= 0);
  expect([h.moved, h.accounts[0].balance]).toEqual([1, 9077.83]);
  expect(h.words[0]).toBe('$900 arrived,');
  h.leave();
  expect(h.accounts.map(a => a.balance)).toEqual([checking.balance, savings.balance]);
  run(h, 60);
});

test('without the bank’s rule the film leaves the note out', () => {
  const h = new Harbour(checking, savings), seen = new Set<string>();
  run(h, 70, () => seen.add(h.round));
  expect(seen).toEqual(new Set(['answer', 'money', 'easy', 'ten']));
});

test('a real payment only lands with the bank’s receipt', () => {
  const h = open();
  h.send({ amount: 25 });
  run(h, 8);
  expect(h.landed).toBe(false);
  expect(h.words[0]).toBe('No answer yet.');
  h.report({ refused: true });
  until(h, () => h.phase === 'home');
  expect(h.landed).toBe(false);
  expect(h.words).toEqual(['It wasn’t sent.', 'No money moved.']);
});

test('the film starts over from its copy before it runs out of money', () => {
  const h = new Harbour({ ...checking, balance: 90 }, savings, 40);
  run(h, 60);
  expect(h.accounts[0].balance).toBeGreaterThanOrEqual(10);
});
