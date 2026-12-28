import type { ReactNode } from 'react';
import { vi } from 'vitest';
import { AxiosError, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import api from '../services/api';

// jsdom has no layout, so it can't scroll and there is nothing to measure
Element.prototype.scrollIntoView = () => {};
vi.stubGlobal('scrollTo', () => {});
vi.stubGlobal('ResizeObserver', class {
  observe() {}
  unobserve() {}
  disconnect() {}
});

export const CHECKING = '11111111-1111-1111-1111-111111111111';
export const SAVINGS = '22222222-2222-2222-2222-222222222222';

// Copied from a real GET /api/accounts answer
export const accounts = [
  { id: CHECKING, accountNumber: 'CHK-001-0001', accountType: 'CHECKING', accountName: 'Primary Checking', balance: 5420.5 },
  { id: SAVINGS, accountNumber: 'SAV-001-0001', accountType: 'SAVINGS', accountName: 'Emergency Fund', balance: 15000 },
];

type Answer = { status: number; data?: unknown } | 'down' | 'timeout';

/** Answers the app's requests in place of the bank, and returns every request it saw. */
export function serve(answer: (method: string, path: string) => Answer) {
  const requests: InternalAxiosRequestConfig[] = [];
  api.defaults.adapter = async (config) => {
    requests.push(config);
    const reply = answer(config.method!.toUpperCase(), config.url!.split('?')[0]);
    if (reply === 'down') throw new AxiosError('Network Error', AxiosError.ERR_NETWORK, config);
    if (reply === 'timeout') throw new AxiosError('timeout exceeded', AxiosError.ECONNABORTED, config);
    const response: AxiosResponse = { data: reply.data, status: reply.status, statusText: '', headers: {}, config };
    if (reply.status >= 400) throw new AxiosError('refused', AxiosError.ERR_BAD_REQUEST, config, null, response);
    return response;
  };
  return requests;
}

export function Providers({ children }: { children: ReactNode }) {
  // Answers stay fresh for 5 minutes, as in App.tsx, so a test sees a changed balance only if the app refetches
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 1000 * 60 * 5 } } });
  return (
    <QueryClientProvider client={client}>
      <MemoryRouter>{children}</MemoryRouter>
    </QueryClientProvider>
  );
}
