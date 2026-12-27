import { TransactionType, type Transaction } from '../types';
import type { Books } from './ledger';

const DAY = 86400000;
const round = (n: number) => Math.round(n * 100) / 100;
const isSpending = (t: Transaction) => t.transactionType === TransactionType.WITHDRAWAL || (t.transactionType === TransactionType.TRANSFER_OUT);
const isIncome = (t: Transaction) => t.transactionType === TransactionType.DEPOSIT || (t.transactionType === TransactionType.TRANSFER_IN);
const total = (list: Transaction[]) => round(list.reduce((sum, t) => sum + t.amount, 0));
const monthOf = (t: Transaction) => t.createdAt.slice(0, 7);
const today = () => new Date().toISOString().slice(0, 10);
const daysBefore = (date: string, days: number) => new Date(Date.parse(date) - days * DAY).toISOString().slice(0, 10);

/** Months back from this one, as 2026-12. */
function monthBack(months: number) {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - months, 1)).toISOString().slice(0, 7);
}

function between(books: Books, query: URLSearchParams) {
  const accountId = query.get('accountId');
  const end = query.get('endDate') || today();
  const start = query.get('startDate') || daysBefore(end, 30);
  const list = books.transactions.filter((t) => {
    const day = t.createdAt.slice(0, 10);
    return day >= start && day <= end && (!accountId || t.accountId === accountId);
  });
  return { start, end, list };
}

function byCategory(list: Transaction[]) {
  const spent = list.filter(isSpending);
  const all = total(spent);
  return [...new Set(spent.map((t) => t.category || 'Uncategorized'))]
    .map((category) => {
      const own = spent.filter((t) => (t.category || 'Uncategorized') === category);
      return { category, amount: total(own), percentage: round((total(own) * 100) / all), transactionCount: own.length };
    })
    .sort((a, b) => b.amount - a.amount);
}

export function analytics(books: Books, report: string, query: URLSearchParams) {
  const active = new Set(books.accounts.map(account => account.id));
  const own = new Set([...active, ...books.closed]);
  books = { ...books, transactions: books.transactions.filter(t => active.has(t.accountId) && !own.has(t.recipientAccountId ?? '')) };
  if (report === 'spending-by-category') {
    const { start, end, list } = between(books, query);
    return { startDate: start, endDate: end, totalSpending: total(list.filter(isSpending)), categories: byCategory(list) };
  }
  if (report === 'income-vs-expenses') {
    const { start, end, list } = between(books, query);
    const totalIncome = total(list.filter(isIncome));
    const totalExpenses = total(list.filter(isSpending));
    const netSavings = round(totalIncome - totalExpenses);
    const savingsRate = totalIncome ? round((netSavings * 100) / totalIncome) : 0;
    return { startDate: start, endDate: end, totalIncome, totalExpenses, netSavings, savingsRate };
  }
  const inMonth = (month: string) =>
    books.transactions.filter(
      (t) => monthOf(t) === month && (!query.get('accountId') || t.accountId === query.get('accountId'))
    );
  if (report === 'monthly-trend') {
    const numberOfMonths = Number(query.get('months') ?? 6);
    const months = Array.from({ length: numberOfMonths }, (_, i) => monthBack(i))
      .filter((month) => inMonth(month).length > 0)
      .map((month) => {
        const income = total(inMonth(month).filter(isIncome));
        const expenses = total(inMonth(month).filter(isSpending));
        return { month, income, expenses, netSavings: round(income - expenses) };
      });
    return { numberOfMonths, months };
  }
  // The bank's summary covers a calendar month. On the first of one the sample would have next to
  // nothing to show, so here it covers the last 30 days, and the dashboard says so. It makes no
  // comparison: rent is paid monthly, so some 30-day spans would hold none.
  const recent = books.transactions.filter((t) => Date.now() - Date.parse(t.createdAt) < 30 * DAY);
  return {
    totalBalance: round(books.accounts.reduce((sum, account) => sum + account.balance, 0)),
    accounts: books.accounts.map(({ id, accountName, balance, accountType }) => ({ accountId: id, accountName, balance, accountType })),
    thisMonthSpending: total(recent.filter(isSpending)),
    thisMonthIncome: total(recent.filter(isIncome)),
    topSpendingCategory: byCategory(recent)[0]?.category ?? null,
    comparedToLastMonth: 0,
  };
}
