import { useState } from 'react';
import { TextField, MenuItem, Skeleton } from '@mui/material';
import { money } from '../bank/format';
import { useSpendingByCategory, useMonthlyTrend } from '../hooks/useAnalytics';
import { useAccounts } from '../hooks/useAccounts';
import { SpendingPieChart, MonthlyTrendChart, IncomeExpensesChart } from '../components/Charts';
import { ErrorAlert } from '../components/common';

/** First day of the period the monthly trend covers, in UTC like the API. */
function periodStart(months: number): string {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (months - 1), 1)).toISOString().slice(0, 10);
}

export default function Analytics() {
  const [selectedAccountId, setSelectedAccountId] = useState<string | undefined>(undefined);
  const [months, setMonths] = useState(6);

  const { data: accounts, isLoading: accountsLoading, error: accountsError, refetch: fetchAccounts } = useAccounts();
  const {
    data: spendingData,
    isLoading: spendingLoading,
    error: spendingError, refetch: fetchSpending,
  } = useSpendingByCategory({ accountId: selectedAccountId, startDate: periodStart(months) });
  const {
    data: trendData,
    isLoading: trendLoading,
    error: trendError, refetch: fetchTrend,
  } = useMonthlyTrend({ accountId: selectedAccountId, months });

  // Transform MonthlyTrend data for the IncomeExpenses area chart
  // The backend /income-vs-expenses returns a single aggregate, not time series,
  // so we reuse the monthly trend data which already has income vs expenses per month
  const incomeExpensesData = trendData?.map((item) => ({
    period: item.month,
    income: item.income,
    expenses: item.expenses,
    savings: item.netSavings,
    savingsRate: item.income > 0 ? (item.netSavings / item.income) * 100 : 0,
  })) || [];

  // Added up from the months in the charts, so the cards and the charts always agree
  const totalIncome = trendData?.reduce((sum, month) => sum + month.income, 0) || 0;
  const totalExpenses = trendData?.reduce((sum, month) => sum + month.expenses, 0) || 0;
  const netSavings = totalIncome - totalExpenses;
  const totalBalance = accounts
    ?.filter((account) => !selectedAccountId || account.id === selectedAccountId)
    .reduce((sum, account) => sum + account.balance, 0) || 0;

  const stats = [
    { title: 'Balance', when: 'Now', value: totalBalance, loading: accountsLoading },
    { title: 'Income', when: `Last ${months} months`, value: totalIncome, loading: trendLoading },
    { title: 'Expenses', when: `Last ${months} months`, value: totalExpenses, loading: trendLoading },
    {
      title: 'Net Savings',
      when: `Last ${months} months`,
      value: netSavings,
      loading: trendLoading,
    },
  ];

  return (
    <div className="reports">
      <div className="page-heading">
        <h1>Analytics</h1>
        <div className="report-filters">
          <TextField
            fullWidth
            select
            label="Account"
            value={selectedAccountId || ''}
            InputLabelProps={{ shrink: true }}
            SelectProps={{ displayEmpty: true }}
            onChange={(e) => setSelectedAccountId(e.target.value || undefined)}
            size="small"
          >
            <MenuItem value="">All Accounts</MenuItem>
            {accounts?.map((account) => (
              <MenuItem key={account.id} value={account.id}>
                {account.accountName}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            fullWidth
            select
            label="Time Period"
            value={months}
            onChange={(e) => setMonths(parseInt(e.target.value))}
            size="small"
          >
            <MenuItem value={3}>Last 3 months</MenuItem>
            <MenuItem value={6}>Last 6 months</MenuItem>
            <MenuItem value={12}>Last 12 months</MenuItem>
          </TextField>
        </div>
      </div>
      <dl className="report-totals">
        {stats.map((stat, i) => <div key={stat.title}>
          <dt>{stat.title}</dt>
          <dd>{stat.loading ? <Skeleton /> : (i ? trendError : accountsError) ? '—' : money(stat.value)}
            <small>{stat.when}</small></dd>
        </div>)}
      </dl>
      <div className="charts">
        <section>
          <h2>Spending by category</h2>
          {spendingError ? <ErrorAlert message="Failed to load spending data" onRetry={() => fetchSpending()} /> :
            spendingLoading ? <Skeleton height={240}/> : <SpendingPieChart data={spendingData || []} />}
        </section>
        <section>
          <h2>Monthly income vs expenses</h2>
          {trendError ? <ErrorAlert message="Failed to load trend data" onRetry={() => fetchTrend()} /> :
            trendLoading ? <Skeleton height={240}/> : <MonthlyTrendChart data={trendData || []} />}
        </section>
      </div>
      {!trendError && <section>
        <h2>Income &amp; expenses trend</h2>
        {trendLoading ? <Skeleton height={240}/> : <IncomeExpensesChart data={incomeExpensesData} />}
        {!!trendData?.length && <details><summary>Monthly figures</summary>
          <table>
            <thead><tr><th>Month</th><th>Income</th><th>Expenses</th><th>Net savings</th></tr></thead>
            <tbody>{trendData.map(row => <tr key={row.month}><th>{row.month}</th><td>{money(row.income)}</td>
              <td>{money(row.expenses)}</td><td>{money(row.netSavings)}</td></tr>)}</tbody>
          </table>
        </details>}
      </section>}
      <section>
        <h2>Account summary</h2>
        {accountsError ? <ErrorAlert message="Failed to load accounts" onRetry={() => fetchAccounts()} /> :
          accountsLoading ? <Skeleton height={120}/> : accounts?.length ? <table>
            <thead><tr><th>Account</th><th>Type</th><th>Balance</th></tr></thead>
            <tbody>{accounts.map(account => <tr key={account.id}><th>{account.accountName}</th>
              <td>{account.accountType.toLowerCase()}</td><td>{money(account.balance)}</td></tr>)}</tbody>
          </table> : <p className="quiet">No accounts yet</p>}
      </section>
    </div>
  );
}
