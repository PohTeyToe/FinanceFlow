import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from 'recharts';
import { Box, Typography, useTheme } from '@mui/material';
import { money, monthLabel } from '../../bank/format';
import { formatTick } from './formatTick';
import type { MonthlyTrend } from '../../types';

interface MonthlyTrendChartProps {
  data: MonthlyTrend[];
}

export default function MonthlyTrendChart({ data }: MonthlyTrendChartProps) {
  const theme = useTheme();

  const chartData = data.map((item) => ({
    ...item,
    name: monthLabel(item.month),
  }));

  if (data.length === 0) {
    return (
      <Box sx={{ py: 8, textAlign: 'center' }}>
        <Typography color="text.secondary">No trend data available</Typography>
      </Box>
    );
  }

  return (
    <ResponsiveContainer width="100%" height={290}>
      <BarChart data={chartData} margin={{ top: 12, right: 15, left: -6, bottom: 5 }}>
        <CartesianGrid strokeDasharray="3 3" stroke={theme.palette.divider} />
        <XAxis
          dataKey="name"
          stroke={theme.palette.text.secondary}
          fontSize={13}
        />
        <YAxis
          stroke={theme.palette.text.secondary}
          fontSize={13}
          tickFormatter={formatTick}
        />
        <Tooltip
          formatter={(value: number) => money(value)}
          contentStyle={{
            backgroundColor: theme.palette.background.paper,
            border: `1px solid ${theme.palette.divider}`,
            borderRadius: 8,
          }}
        />
        <Legend />
        <Bar isAnimationActive={false} maxBarSize={43} dataKey="income" name="Income" fill={theme.palette.primary.main} radius={[4, 4, 0, 0]} />
        <Bar isAnimationActive={false} maxBarSize={43} dataKey="expenses" name="Expenses" fill={theme.palette.error.main} radius={[4, 4, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}
