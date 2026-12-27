import { afterEach, expect, test, vi } from 'vitest';
import accountService from '../services/accountService';
import transactionService from '../services/transactionService';
import { AccountType, type Transaction } from '../types';
import { snapshot } from './snapshot';

const account = { id: 'a', accountName: 'A', accountNumber: '1', balance: 50, accountType: AccountType.SAVINGS };
const page = (id: string, last = false) => ({
  content: [{ id } as Transaction], totalElements: 2, page: last ? 1 : 0, totalPages: 2, first: !last, last, size: 1,
});

afterEach(() => { vi.restoreAllMocks(); });

test('a history error, shifting balances or a repeated page never produces a partial snapshot', async () => {
  const accounts = vi.spyOn(accountService, 'getAccounts').mockResolvedValue([account]);
  const ledger = vi.spyOn(transactionService, 'getTransactions').mockResolvedValueOnce(page('A'))
    .mockRejectedValueOnce(new Error('Offline')).mockResolvedValueOnce(page('A')).mockResolvedValueOnce(page('A', true));
  await expect(snapshot('2026-01-01')).rejects.toThrow('Offline');
  await expect(snapshot('2026-01-01')).rejects.toThrow('between pages');
  accounts.mockResolvedValueOnce([account]).mockResolvedValueOnce([{ ...account, balance: 10 }]);
  ledger.mockImplementation(async filters => filters?.page ? page('B', true) : page('A'));
  await expect(snapshot('2026-01-01')).rejects.toThrow('Balances changed');
  await expect(snapshot('2026-01-01')).resolves.toMatchObject({ accounts: [account], entries: [{ id: 'A' }, { id: 'B' }] });
  expect(accounts).toHaveBeenCalledTimes(6);
});
