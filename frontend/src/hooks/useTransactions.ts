import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { isAxiosError } from 'axios';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuth } from './useAuth';
import { gotNoAnswer } from '../services/api';
import transactionService from '../services/transactionService';
import {
  forgetTransfer,
  listUnanswered,
  NoAnswerError,
  rememberTransfer,
  stopWaiting,
  subscribe,
  type UnansweredTransfer,
} from '../services/unansweredTransfers';
import type { TransactionFilters, DepositRequest, WithdrawRequest, TransferRequest } from '../types';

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

export function useDeposit() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (data: DepositRequest) => transactionService.deposit(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['transactions'] });
      queryClient.invalidateQueries({ queryKey: ['accounts'] });
      queryClient.invalidateQueries({ queryKey: ['analytics'] });
    },
  });
}

export function useWithdraw() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (data: WithdrawRequest) => transactionService.withdraw(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['transactions'] });
      queryClient.invalidateQueries({ queryKey: ['accounts'] });
      queryClient.invalidateQueries({ queryKey: ['analytics'] });
    },
  });
}

/** Marks everything a transfer changes as out of date, and refetches what is on screen. */
export function useRefreshBalances() {
  const queryClient = useQueryClient();

  return useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ['transactions'] });
    queryClient.invalidateQueries({ queryKey: ['accounts'] });
    queryClient.invalidateQueries({ queryKey: ['analytics'] });
  }, [queryClient]);
}

/** Transfers by the signed-in person that the bank hasn't answered. */
export function useUnansweredTransfers(): UnansweredTransfer[] {
  const { user } = useAuth();
  const snapshot = useSyncExternalStore(subscribe, () => JSON.stringify(user ? listUnanswered(user.id) : []));
  return useMemo(() => JSON.parse(snapshot), [snapshot]);
}

export function useTransfer() {
  const { user } = useAuth();
  const refreshBalances = useRefreshBalances();

  return useMutation({
    mutationFn: async ({ data, promised }: { data: TransferRequest; promised?: UnansweredTransfer }) => {
      const { key, sentBefore } = rememberTransfer(user!.id, data, promised);
      try {
        const transaction = await transactionService.transfer(data, key);
        forgetTransfer(key);
        return transaction;
      } catch (error) {
        if (wasNotMade(error, sentBefore)) {
          forgetTransfer(key);
          throw error;
        }
        stopWaiting(key);
        throw new NoAnswerError();
      }
    },
    // Offline, fail now. By default it would wait in silence and send itself on reconnect.
    networkMode: 'always',
    onSettled: refreshBalances,
  });
}

/**
 * Whether the bank decided against this transfer. Its refusals are 400 and 404, and for one key they are final, so the
 * same details need a new key after them. Any other error on sending it again says nothing about the first time.
 */
function wasNotMade(error: unknown, sentBefore: boolean): boolean {
  if (gotNoAnswer(error)) return false;
  return !sentBefore || (isAxiosError(error) && [400, 404].includes(error.response!.status));
}
