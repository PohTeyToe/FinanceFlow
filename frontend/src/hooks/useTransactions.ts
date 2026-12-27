import { useCallback } from 'react';
import { useQuery, useMutation, useMutationState, useQueryClient } from '@tanstack/react-query';
import { gotNoAnswer } from '../services/api';
import transactionService from '../services/transactionService';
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

interface TransferVariables {
  data: TransferRequest;
  idempotencyKey: string;
}

export function useTransfer() {
  const refreshBalances = useRefreshBalances();

  return useMutation({
    mutationKey: ['transfer'],
    mutationFn: ({ data, idempotencyKey }: TransferVariables) => transactionService.transfer(data, idempotencyKey),
    // Not only on success: a transfer that got no answer may have gone through
    onSettled: refreshBalances,
  });
}

/**
 * True while a transfer may or may not have been made: it got no answer, and sending it again hasn't got one yet.
 * The query client forgets a transfer 5 minutes after its page closes, long after the bank would have finished it.
 */
export function useTransferUnanswered(): boolean {
  const answers = useMutationState({
    filters: {
      mutationKey: ['transfer'],
      predicate: ({ state }) => state.status === 'success' || state.status === 'error',
    },
    select: ({ state }) => ({
      key: (state.variables as TransferVariables).idempotencyKey,
      unanswered: state.status === 'error' && gotNoAnswer(state.error),
    }),
  });

  // Oldest first, so the last answer for a key wins
  const latest = new Map(answers.map(({ key, unanswered }) => [key, unanswered]));
  return [...latest.values()].includes(true);
}
