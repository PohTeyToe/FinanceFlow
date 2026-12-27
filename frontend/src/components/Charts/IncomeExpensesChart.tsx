import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from 'recharts';
import { Box, Typography, useTheme } from '@mui/material';
import { formatTick } from './formatTick';
import type { IncomeVsExpenses } from '../../types';

interface IncomeExpensesChartProps {
  data: IncomeVsExpenses[];
}

export default function IncomeExpensesChart({ data }: IncomeExpensesChartProps) {
  const theme = useTheme();

  const formatCurrency = (value: number) => {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      maximumFractionDigits: 2,
    }).format(value);
  };

  if (data.length === 0) {
    return (
      <Box sx={{ py: 8, textAlign: 'center' }}>
        <Typography color="text.secondary">No data available</Typography>
      </Box>
    );
  }

  return (
    <ResponsiveContainer width="100%" height={290}>
      <AreaChart data={data} margin={{ top: 12, right: 15, left: -6, bottom: 5 }}>
        <defs>
          <linearGradient id="incomeGradient" x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor={theme.palette.primary.main} stopOpacity={0.3} />
            <stop offset="95%" stopColor={theme.palette.primary.main} stopOpacity={0} />
          </linearGradient>
          <linearGradient id="expensesGradient" x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor={theme.palette.error.main} stopOpacity={0.3} />
            <stop offset="95%" stopColor={theme.palette.error.main} stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 3" stroke={theme.palette.divider} />
        <XAxis
          dataKey="period"
          stroke={theme.palette.text.secondary}
          fontSize={13}
        />
        <YAxis
          stroke={theme.palette.text.secondary}
          fontSize={13}
          tickFormatter={formatTick}
        />
        <Tooltip
          formatter={(value: number) => formatCurrency(value)}
          contentStyle={{
            backgroundColor: theme.palette.background.paper,
            border: `1px solid ${theme.palette.divider}`,
            borderRadius: 8,
          }}
        />
        <Legend />
        <Area
          isAnimationActive={false}
          type="linear"
          dataKey="income"
          name="Income"
          stroke={theme.palette.primary.main}
          fill="url(#incomeGradient)"
          strokeWidth={2}
        />
        <Area
          isAnimationActive={false}
          type="linear"
          dataKey="expenses"
          name="Expenses"
          stroke={theme.palette.error.main}
          fill="url(#expensesGradient)"
          strokeWidth={2}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}
