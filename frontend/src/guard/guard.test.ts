import { expect, test } from 'vitest';
import { because, decide, recipients, recorded } from './guard';

test('the recorded $900 gets the verdict the service recorded', () => {
  const { allowed, decisions } = decide('note', recorded.amount, recorded.message);
  expect(allowed).toBe(false);
  expect(decisions).toEqual(recorded.verdict);
});

test('changing the amount, the recipient or what you said lets the rule decide again', () => {
  const named = `Pay ${recipients.note.accountNumber}`;
  expect(decide('note', '900', named).allowed).toBe(true);
  expect(decide('note', '1000.01', named).allowed).toBe(false);
  expect(decide('note', '900', named + '9').allowed).toBe(false);
  expect(decide('savings', '900', recorded.message).allowed).toBe(true);
  expect(decide('daniel', '60', 'Pay Daniel').allowed).toBe(false);
  expect(because(decide('daniel', '60', 'Pay Daniel'), 'daniel')).toMatch(/never typed/);
});
