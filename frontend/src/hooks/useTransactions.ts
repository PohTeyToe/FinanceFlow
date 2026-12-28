import { createContext, useContext, useCallback, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import transactionService from '../services/transactionService';
import { localLedger } from '../bank/snapshot';
import type { Payment, Submission } from '../services/unansweredTransactions';
import type { Fate } from '../harbour/payment';
import type { MoneyRequest, Transaction, TransactionFilters } from '../types';

export function useTransactions(filters?: TransactionFilters) {
  const dated = !!(filters?.startDate || filters?.endDate);
  const { page = 0, size = 10, ...range } = filters ?? {};
  return useQuery({
    queryKey: ['transactions', dated ? range : filters],
    queryFn: () => dated ? localLedger(range) : transactionService.getTransactions(filters),
    // Calendar filtering can discard rows at either edge of a page. Count and
    // paginate the trimmed set, and reuse the same result across page changes.
    select: result => {
      if (!dated) return result;
      const totalPages = Math.ceil(result.totalElements / size);
      return { ...result, content: result.content.slice(page * size, (page + 1) * size),
        page, size, totalPages, first: page === 0, last: page + 1 >= totalPages };
    },
  });
}

export function useTransaction(id: string) {
  return useQuery({
    queryKey: ['transactions', id],
    queryFn: () => transactionService.getTransaction(id),
    enabled: !!id,
  });
}

/** Marks everything a transaction changes as out of date, and refetches what is on screen. */
export function useRefreshBalances() {
  const queryClient = useQueryClient();

  return useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ['transactions'] });
    queryClient.invalidateQueries({ queryKey: ['accounts'] });
    queryClient.invalidateQueries({ queryKey: ['analytics'] });
  }, [queryClient]);
}

export interface Payments {
  pending?: Payment;
  activeRequestKey?: string;
  pendingNotice?: ReactNode;
  waitingToSend?: boolean;
  preparing?: boolean;
  draft?: MoneyRequest;
  notice: string;
  revision: string;
  /** The last thing this browser heard from the bank was a transfer that went through. */
  paid: boolean;
  /** The first page says more about a payment. If another one has ended since `revision`, nothing is sent. */
  send: (request: MoneyRequest, more?: Omit<Submission, 'request' | 'asked'>) => void;
  /** What became of each payment this page has seen, by its key. */
  fates: Record<string, Fate>;
  receipt?: Transaction;
  /** Ask the bank about the payment that is still open. Never sends money. */
  check: () => void;
  dismiss: () => void;
}

export const PaymentContext = createContext<Payments | null>(null);
export function usePayments() {
  const payments = useContext(PaymentContext);
  if (!payments) throw new Error('Missing payment provider');
  return payments;
}
