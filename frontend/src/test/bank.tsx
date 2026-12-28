import { vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { AxiosError, type AxiosResponse } from 'axios';

export const CHECKING = '11111111-1111-1111-1111-111111111111';
export const SAVINGS = '22222222-2222-2222-2222-222222222222';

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

// Simulate the single origin-wide lock shared by tabs even across module reloads.
const locks = new Map<string, Promise<void>>();
Object.defineProperty(navigator, 'locks', {
  configurable: true,
  value: {
    request(name: string, callback: () => Promise<void>) {
      const current = (locks.get(name) ?? Promise.resolve()).then(callback);
      locks.set(name, current.catch(() => {}));
      return current;
    },
  },
});

type Receipt = {
  id: string;
  createdAt: string;
  transactionType: string;
  status: string;
  amount: number;
  accountId: string;
  recipientAccountId?: string;
};

const refused = (status: number) => ({
  answer: { status },
  data: { outcome: 'REFUSED', message: status === 404 ? 'Account not found' : 'Insufficient funds in account' },
});

/** A bank for the whole app. Only the original request can move money. */
export function openBank() {
  const people = new Map<string, { checking: number; made: Map<string, Receipt>; refused: Map<string, number> }>();
  const person = (name: string) => {
    if (!people.has(name)) people.set(name, { checking: 5420.5, made: new Map(), refused: new Map() });
    return people.get(name)!;
  };
  const bank = {
    next: 'answer' as Answer,
    check: 'answer' as Answer,
    refuse: 0,
    late: false,
    hold: undefined as Promise<void> | undefined,
    keys: [] as string[],
    checks: [] as string[],
    accountReads: 0,
    finish: () => {},
    person,
    made: (name: string) => person(name).made.size,
    handle(path: string, token: string, body: string, key: string): { answer: Answer; data?: unknown } {
      if (path === '/auth/login') {
        const name = JSON.parse(body).email.split('@')[0];
        return { answer: 'answer', data: { accessToken: name, refreshToken: name, user: user(name) } };
      }
      const me = person(token);
      if (path === '/transactions/settle') {
        bank.checks.push(key);
        if (bank.check !== 'answer') return { answer: bank.check };
        if (me.made.has(key)) return { answer: 'answer', data: me.made.get(key) };
        if (!me.refused.has(key)) me.refused.set(key, 400);
        return refused(me.refused.get(key)!);
      }
      if (['/transactions/transfer', '/transactions/deposit', '/transactions/withdraw'].includes(path)) {
        const deposit = path === '/transactions/deposit';
        const { accountId, fromAccountId, toAccountId, amount } = JSON.parse(body);
        const answer = bank.next;
        bank.next = 'answer';
        bank.keys.push(key);
        // The gateway checks sign-in before it lets the request reach the bank.
        if (typeof answer === 'object' && answer.status === 401) return { answer };
        const make = () => {
          if (me.made.has(key) || me.refused.has(key)) return;
          if (bank.refuse || (!deposit && amount > me.checking)) {
            me.refused.set(key, bank.refuse || 400);
            return;
          }
          me.made.set(key, {
            id: key, createdAt: new Date().toISOString(), accountId: fromAccountId ?? accountId, recipientAccountId: toAccountId,
            amount, status: 'COMPLETED', transactionType: deposit ? 'DEPOSIT' : toAccountId ? 'TRANSFER_OUT' : 'WITHDRAWAL',
          });
          me.checking += deposit ? amount : -amount;
        };
        if (bank.late) bank.finish = make;
        else make();
        if (answer !== 'answer') return { answer };
        if (me.refused.has(key)) return refused(me.refused.get(key)!);
        return { answer, data: me.made.get(key) };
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
    if (/^\/transactions\/(transfer|deposit|withdraw)$/.test(config.url!)) await bank.hold;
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
