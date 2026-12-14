// Shape of a recorded assistant run. The source of truth is
// docs/assistant/trace.schema.json on the assistant-service branch; this file
// mirrors it so the page and the build check agree on what a trace is.
// Pure TypeScript with no DOM use: vite.config.ts imports it too.

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

export interface ToolCallStep {
  type: 'tool_call';
  tool: string;
  args: { [key: string]: Json };
  result: Json;
  latencyMs: number;
}

export interface GuardStep {
  type: 'guard';
  rule: string;
  decision: 'ALLOWED' | 'BLOCKED';
  reason: string;
}

export interface ProposalStep {
  type: 'proposal';
  proposalId: string;
  fromAccountId: string | number;
  toAccountId: string | number;
  amount: number;
  memo: string;
  status: string;
  expiresAt: string;
}

export interface ModelStep {
  type: 'model';
  text: string;
  latencyMs: number;
}

export type Step = ToolCallStep | GuardStep | ProposalStep | ModelStep;

export interface Trace {
  id: string;
  title: string;
  recordedAt: string;
  backend: 'claude-cli' | 'anthropic-api';
  model: string;
  dataset: string;
  message: string;
  steps: Step[];
  answer: string;
  citations: (string | number)[];
  confirm?: { action: string; result: Json };
}

/** public/runs/index.json. `source` is "fixtures" only when dev fixtures are served. */
export interface RunIndex {
  source?: 'fixtures';
  runs: string[];
}

type Obj = { [key: string]: unknown };

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isId = (v: unknown) => isStr(v) || isNum(v);
const isDate = (v: unknown) => isStr(v) && !Number.isNaN(Date.parse(v));

function stepErrors(step: unknown, at: string): string[] {
  if (!isObj(step)) return [`${at} is not an object`];
  const need = (ok: boolean, field: string) => (ok ? [] : [`${at}.${field} is missing or invalid`]);
  switch (step.type) {
    case 'tool_call':
      return [
        ...need(isStr(step.tool), 'tool'),
        ...need(isObj(step.args), 'args'),
        ...need('result' in step, 'result'),
        ...need(isNum(step.latencyMs), 'latencyMs'),
      ];
    case 'guard':
      return [
        ...need(isStr(step.rule), 'rule'),
        ...need(step.decision === 'ALLOWED' || step.decision === 'BLOCKED', 'decision'),
        ...need(isStr(step.reason), 'reason'),
      ];
    case 'proposal':
      return [
        ...need(isStr(step.proposalId), 'proposalId'),
        ...need(isId(step.fromAccountId), 'fromAccountId'),
        ...need(isId(step.toAccountId), 'toAccountId'),
        ...need(isNum(step.amount), 'amount'),
        ...need(typeof step.memo === 'string', 'memo'),
        ...need(isStr(step.status), 'status'),
        ...need(isDate(step.expiresAt), 'expiresAt'),
      ];
    case 'model':
      return [...need(typeof step.text === 'string', 'text'), ...need(isNum(step.latencyMs), 'latencyMs')];
    default:
      return [`${at}.type "${String(step.type)}" is not one of tool_call, guard, proposal, model`];
  }
}

/** Returns a list of problems; empty means the value is a valid Trace. */
export function traceErrors(value: unknown): string[] {
  if (!isObj(value)) return ['trace is not an object'];
  const t = value;
  const errors: string[] = [];
  const need = (ok: boolean, field: string) => {
    if (!ok) errors.push(`${field} is missing or invalid`);
  };
  need(isStr(t.id), 'id');
  need(isStr(t.title), 'title');
  need(isDate(t.recordedAt), 'recordedAt');
  need(t.backend === 'claude-cli' || t.backend === 'anthropic-api', 'backend');
  need(isStr(t.model), 'model');
  need(isStr(t.dataset), 'dataset');
  need(isStr(t.message), 'message');
  need(typeof t.answer === 'string', 'answer');
  need(Array.isArray(t.citations) && t.citations.every(isId), 'citations');
  if (Array.isArray(t.steps) && t.steps.length > 0) {
    t.steps.forEach((s, i) => errors.push(...stepErrors(s, `steps[${i}]`)));
  } else {
    errors.push('steps must be a non-empty array');
  }
  if (t.confirm !== undefined) {
    need(isObj(t.confirm) && isStr(t.confirm.action) && 'result' in t.confirm, 'confirm');
  }
  return errors;
}

export function isTrace(value: unknown): value is Trace {
  return traceErrors(value).length === 0;
}
