import { vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { AxiosError, type AxiosResponse } from 'axios';

const CHECKING = '11111111-1111-1111-1111-111111111111';
const SAVINGS = '22222222-2222-2222-2222-222222222222';

// jsdom has no layout: no screen size, no scrolling and nothing to measure
Element.prototype.scrollIntoView = () => {};
vi.stubGlobal('scrollTo', () => {});
vi.stubGlobal('matchMedia', () => ({
  matches: false,
  addListener() {},
  removeListener() {},
  addEventListener() {},
  removeEventListener() {},
}));
vi.stubGlobal('ResizeObserver', class {
  observe() {}
  unobserve() {}
  disconnect() {}
});

type Answer = 'answer' | 'timeout' | 'down' | { status: number };

const REFUSED = { answer: { status: 400 }, data: { message: 'Insufficient funds in account' } };

/**
 * A bank for the whole app. It keeps balances, and its first receipt or refusal for a key is final.
 * `next` decides how the next transfer request is answered, `late` leaves it unmade until finish(), and `unreached`
 * loses requests on the way to the bank.
 */
export function openBank() {
  const people = new Map<string, { checking: number; made: Map<string, number>; refused: Set<string> }>();
  const person = (name: string) => {
    if (!people.has(name)) people.set(name, { checking: 5420.5, made: new Map(), refused: new Set() });
    return people.get(name)!;
  };
  const bank = {
    next: 'answer' as Answer,
    late: false,
    unreached: false,
    keys: [] as string[],
    accountReads: 0,
    finish: () => {},
    person,
    /** How many transfers this person's money really made. */
    made: (name: string) => person(name).made.size,
    handle(path: string, token: string, body: string, key: string): { answer: Answer; data?: unknown } {
      if (path === '/auth/login') {
        const name = JSON.parse(body).email.split('@')[0];
        return { answer: 'answer', data: { accessToken: name, refreshToken: name, user: user(name) } };
      }
      const me = person(token);
      if (path === '/transactions/transfer') {
        const { amount } = JSON.parse(body);
        const answer = bank.next;
        const make = () => {
          if (!me.made.has(key)) {
            me.made.set(key, amount);
            me.checking -= amount;
          }
        };
        bank.next = 'answer';
        bank.keys.push(key);
        if (bank.unreached) return { answer: 'down' };
        if (typeof answer === 'object' && answer.status < 500) return { answer };
        if (me.refused.has(key)) return REFUSED;
        if (!me.made.has(key) && amount > me.checking) {
          me.refused.add(key);
          return REFUSED;
        }
        if (bank.late) bank.finish = make;
        else make();
        return { answer, data: {} };
      }
      if (path === '/auth/me') return { answer: 'answer', data: user(token) };
      if (path === '/accounts') {
        bank.accountReads++;
        return {
          answer: 'answer',
          data: [
            { id: CHECKING, accountNumber: 'CHK-1', accountType: 'CHECKING', accountName: 'Primary Checking', balance: me.checking },
            { id: SAVINGS, accountNumber: 'SAV-1', accountType: 'SAVINGS', accountName: 'Emergency Fund', balance: 0.25 },
          ],
        };
      }
      if (path === '/transactions') return { answer: 'answer', data: { content: [], totalElements: 0, totalPages: 0 } };
      return { answer: 'answer', data: {} };
    },
  };
  return bank;
}

const user = (name: string) => ({ id: `id-${name}`, email: `${name}@example.com`, firstName: name, lastName: 'Example' });

/** Opens the real app in a new tab, or reloads it: nothing kept in memory survives. */
export async function openApp(bank: ReturnType<typeof openBank>, path: string) {
  cleanup();
  vi.resetModules();
  window.history.replaceState(null, '', path);
  const { default: api } = await import('../services/api');
  const { default: App } = await import('../App');
  api.defaults.adapter = async (config) => {
    const token = String(config.headers.Authorization ?? '').replace('Bearer ', '');
    const { answer, data } = bank.handle(
      config.url!.split('?')[0],
      token,
      config.data,
      String(config.headers.get('Idempotency-Key'))
    );
    if (answer === 'down') throw new AxiosError('Network Error', AxiosError.ERR_NETWORK, config);
    if (answer === 'timeout') throw new AxiosError('timeout exceeded', AxiosError.ECONNABORTED, config);
    const status = answer === 'answer' ? 200 : answer.status;
    const response: AxiosResponse = { data, status, statusText: '', headers: {}, config };
    if (status >= 400) throw new AxiosError('refused', AxiosError.ERR_BAD_REQUEST, config, null, response);
    return response;
  };
  render(<App />);
  await screen.findAllByText('FinanceFlow');
}
