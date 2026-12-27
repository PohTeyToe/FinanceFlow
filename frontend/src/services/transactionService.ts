import api from './api';
import type {
  Transaction,
  TransactionFilters,
  PagedResponse,
} from '../types';

export const transactionService = {
  async getTransactions(filters?: TransactionFilters): Promise<PagedResponse<Transaction>> {
    const params = new URLSearchParams();
    
    if (filters) {
      if (filters.accountId) params.append('accountId', filters.accountId);
      if (filters.type) params.append('type', filters.type);
      if (filters.category) params.append('category', filters.category);
      if (filters.startDate) params.append('startDate', filters.startDate);
      if (filters.endDate) params.append('endDate', filters.endDate);
      if (filters.page !== undefined) params.append('page', filters.page.toString());
      if (filters.size !== undefined) params.append('size', filters.size.toString());
    }

    const response = await api.get<PagedResponse<Transaction>>(`/transactions?${params.toString()}`);
    return response.data;
  },

  async getTransaction(id: string): Promise<Transaction> {
    const response = await api.get<Transaction>(`/transactions/${id}`);
    return response.data;
  },
};

export default transactionService;
