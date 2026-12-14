import type { Json, Step, Trace } from './trace';

export const formatMoney = (amount: number, currency = 'USD') =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(amount);

export const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });

export const formatDateTime = (iso: string) =>
  new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/** "amount_limit" -> "Amount limit" */
export const humanize = (key: string) => {
  const words = key
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

export const backendLabel = (backend: Trace['backend']) =>
  backend === 'claude-cli' ? 'Claude Code CLI' : 'Anthropic API';

export type Row = { [key: string]: Json };

const isRow = (v: Json): v is Row => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Finds the list of records in a tool result: the result itself when it is an
 * array of objects, or its single array-of-objects field ({transactions: [...]}).
 */
export function resultRows(result: Json): { rows: Row[]; key?: string; rest: Row } | null {
  if (Array.isArray(result)) return result.every(isRow) ? { rows: result as Row[], rest: {} } : null;
  if (!isRow(result)) return null;
  const listKeys = Object.keys(result).filter((k) => {
    const v = result[k];
    return Array.isArray(v) && v.length > 0 && v.every(isRow);
  });
  if (listKeys.length !== 1) return null;
  const [key] = listKeys;
  const { [key]: rows, ...rest } = result;
  return { rows: rows as Row[], key, rest };
}

export const rowAnchor = (traceId: string, id: Json) => `run-${traceId}-row-${String(id)}`;

/** Every record with an id in the run's tool results, first occurrence wins. */
export function rowsById(steps: Step[]): Map<string, Row> {
  const map = new Map<string, Row>();
  for (const step of steps) {
    if (step.type !== 'tool_call') continue;
    for (const row of resultRows(step.result)?.rows ?? []) {
      const id = row.id;
      if ((typeof id === 'string' || typeof id === 'number') && !map.has(String(id))) map.set(String(id), row);
    }
  }
  return map;
}

export const TITLE_KEYS = ['description', 'accountName', 'name', 'merchant', 'memo', 'title'];
export const FIGURE_KEYS = ['amount', 'balance'];
const DATE_KEYS = ['createdAt', 'date', 'postedAt', 'timestamp'];

export const rowTitle = (row: Row) => {
  const key = TITLE_KEYS.find((k) => typeof row[k] === 'string');
  return key ? (row[key] as string) : undefined;
};

export const rowFigure = (row: Row) => {
  const key = FIGURE_KEYS.find((k) => typeof row[k] === 'number');
  if (!key) return undefined;
  const currency = typeof row.currency === 'string' ? row.currency : undefined;
  return formatMoney(row[key] as number, currency);
};

/** Short "value · value" pieces for the fields that are not id, title or figure. */
export function rowMeta(row: Row): string[] {
  const title = TITLE_KEYS.find((k) => typeof row[k] === 'string');
  const figure = FIGURE_KEYS.find((k) => typeof row[k] === 'number');
  return Object.entries(row)
    .filter(([k]) => k !== 'id' && k !== 'currency' && k !== title && k !== figure)
    .map(([k, v]) => {
      if (DATE_KEYS.includes(k) && typeof v === 'string' && !Number.isNaN(Date.parse(v))) return formatDate(v);
      if (typeof v === 'string' && /^[A-Z_]+$/.test(v)) return humanize(v);
      return `${humanize(k)}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`;
    });
}

export const valueText = (v: Json): string =>
  v === null ? 'null' : typeof v === 'object' ? JSON.stringify(v) : String(v);

/** Facts about a run for the prompt picker, all read from the trace. */
export function runFacts(trace: Trace): string[] {
  const tools = trace.steps.filter((s) => s.type === 'tool_call').length;
  const blocked = trace.steps.some((s) => s.type === 'guard' && s.decision === 'BLOCKED');
  const proposal = trace.steps.some((s) => s.type === 'proposal');
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const facts = [plural(tools, 'tool call')];
  if (trace.citations.length > 0) facts.push(plural(trace.citations.length, 'citation'));
  if (blocked) facts.push('guard blocks');
  if (proposal) facts.push(trace.confirm ? 'waits for confirm' : 'proposal');
  return facts;
}

/** One line for screen readers when a step appears. */
export function stepAnnouncement(step: Step): string {
  switch (step.type) {
    case 'tool_call':
      return `Tool call ${step.tool} returned.`;
    case 'guard':
      return `Guard ${humanize(step.rule)}: ${step.decision === 'BLOCKED' ? 'blocked' : 'allowed'}. ${step.reason}`;
    case 'proposal':
      return `Transfer proposal for ${formatMoney(step.amount)}, ${humanize(step.status)}.`;
    case 'model':
      return 'Model replied.';
  }
}
