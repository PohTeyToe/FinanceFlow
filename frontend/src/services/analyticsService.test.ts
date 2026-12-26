import { expect, test } from 'vitest';
import analyticsService from './analyticsService';
import { serve } from '../test/server';

test('the monthly trend runs oldest to newest', async () => {
  const month = (name: string) => ({ month: name, income: 0, expenses: 0, netSavings: 0 });
  serve(() => ({ status: 200, data: { numberOfMonths: 3, months: ['2027-01', '2026-12', '2026-11'].map(month) } }));
  const trend = await analyticsService.getMonthlyTrend({ months: 3 });
  expect(trend.map((m) => m.month)).toEqual(['2026-11', '2026-12', '2027-01']);
});
