import { createContext, useContext, useCallback, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import transactionService from '../services/transactionService';
import type { Payment } from '../services/unansweredTransactions';
import type { MoneyRequest, Transaction, TransactionFilters } from '../types';

export function useTransactions(filters?: TransactionFilters) {
  return useQuery({
    queryKey: ['transactions', filters],
    queryFn: () => transactionService.getTransactions(filters),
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

interface Payments {
  pending?: Payment;
  pendingNotice?: ReactNode;
  draft?: MoneyRequest;
  notice: string;
  revision: string;
  send: (request: MoneyRequest) => void;
  receipt?: Transaction;
  dismiss: () => void;
}

export const PaymentContext = createContext<Payments | null>(null);
export function usePayments() {
  const payments = useContext(PaymentContext);
  if (!payments) throw new Error('Missing payment provider');
  return payments;
}
