const compact = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  notation: 'compact',
  maximumFractionDigits: 1,
});

/** Axis labels such as $1.5K. */
export const formatTick = (value: number) => compact.format(value);
