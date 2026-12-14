import type { GuardStep, Json, ModelStep, ProposalStep, Step, ToolCallStep, Trace } from './trace';
import {
  formatDateTime,
  formatMoney,
  humanize,
  resultRows,
  rowAnchor,
  rowFigure,
  rowMeta,
  rowTitle,
  valueText,
  type Row,
} from './format';

export interface RunContext {
  trace: Trace;
  /** citation id -> its 1-based number in the answer */
  citationNumbers: Map<string, number>;
  /** account id -> account name, from the run's own tool results */
  accountNames: Map<string, string>;
}

function KeyValues({ value }: { value: Row }) {
  const entries = Object.entries(value);
  if (entries.length === 0) return <p className="ffd-muted">No arguments</p>;
  return (
    <dl className="ffd-kv">
      {entries.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd className="ffd-mono">{valueText(v)}</dd>
        </div>
      ))}
    </dl>
  );
}

function RawJson({ value }: { value: Json }) {
  return (
    <details className="ffd-raw">
      <summary>Raw result</summary>
      <pre className="ffd-mono">{JSON.stringify(value, null, 2)}</pre>
    </details>
  );
}

function ResultView({ result, ctx }: { result: Json; ctx: RunContext }) {
  const found = resultRows(result);
  if (!found) {
    if (typeof result === 'object' && result !== null && !Array.isArray(result)) return <KeyValues value={result} />;
    return <pre className="ffd-mono ffd-pre">{JSON.stringify(result, null, 2)}</pre>;
  }
  return (
    <>
      {Object.keys(found.rest).length > 0 && <KeyValues value={found.rest} />}
      <p className="ffd-result-count">
        {found.rows.length} {found.key ?? 'records'}
      </p>
      <ul className="ffd-rows">
        {found.rows.map((row, i) => {
          const id = row.id;
          const hasId = typeof id === 'string' || typeof id === 'number';
          const cited = hasId ? ctx.citationNumbers.get(String(id)) : undefined;
          return (
            <li
              key={hasId ? String(id) : i}
              id={hasId ? rowAnchor(ctx.trace.id, id) : undefined}
              tabIndex={hasId ? -1 : undefined}
              className={cited ? 'ffd-row is-cited' : 'ffd-row'}
            >
              <div className="ffd-row-main">
                <span className="ffd-row-title">{rowTitle(row) ?? (hasId ? `#${id}` : `Record ${i + 1}`)}</span>
                <span className="ffd-row-meta">
                  {hasId && <span className="ffd-mono">#{String(id)}</span>}
                  {rowMeta(row).map((m) => (
                    <span key={m}>{m}</span>
                  ))}
                </span>
              </div>
              <div className="ffd-row-side">
                {cited && (
                  <span className="ffd-cite-mark" title={`Cited as [${cited}] in the answer`}>
                    [{cited}]
                  </span>
                )}
                {rowFigure(row) && <span className="ffd-figure">{rowFigure(row)}</span>}
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}

const Latency = ({ ms }: { ms: number }) => <span className="ffd-latency">{ms.toLocaleString('en-US')} ms</span>;

function ToolCall({ step, ctx }: { step: ToolCallStep; ctx: RunContext }) {
  return (
    <>
      <header className="ffd-step-head">
        <span className="ffd-step-kind">Tool call</span>
        <code className="ffd-mono ffd-tool">{step.tool}</code>
        <Latency ms={step.latencyMs} />
      </header>
      <div className="ffd-step-body">
        <h4 className="ffd-sub">Arguments</h4>
        <KeyValues value={step.args} />
        <h4 className="ffd-sub">Result</h4>
        <ResultView result={step.result} ctx={ctx} />
        <RawJson value={step.result} />
      </div>
    </>
  );
}

function Guard({ step }: { step: GuardStep }) {
  const blocked = step.decision === 'BLOCKED';
  return (
    <>
      <header className="ffd-step-head">
        <span className="ffd-step-kind">Guard</span>
        <span className="ffd-guard-rule">{humanize(step.rule)}</span>
        <span className={blocked ? 'ffd-decision is-blocked' : 'ffd-decision'}>
          {blocked ? (
            <svg aria-hidden="true" viewBox="0 0 16 16" width="14" height="14">
              <circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" strokeWidth="1.5" />
              <path d="M3.6 12.4l8.8-8.8" stroke="currentColor" strokeWidth="1.5" />
            </svg>
          ) : (
            <svg aria-hidden="true" viewBox="0 0 16 16" width="14" height="14">
              <path d="M3 8.5l3.2 3L13 4.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
            </svg>
          )}
          {blocked ? 'Blocked' : 'Allowed'}
        </span>
      </header>
      <p className="ffd-step-body ffd-reason">{step.reason}</p>
    </>
  );
}

const accountLabel = (id: string | number, ctx: RunContext) => {
  const name = ctx.accountNames.get(String(id));
  return name ? `${name} · ${id}` : `Account ${id}`;
};

export type ConfirmState = 'idle' | 'confirmed' | 'rejected';

interface ProposalProps {
  step: ProposalStep;
  ctx: RunContext;
  /** Present when the run recorded a confirm result and the replay has finished. */
  decide?: { state: ConfirmState; onConfirm: () => void; onReject: () => void };
}

function Proposal({ step, ctx, decide }: ProposalProps) {
  const confirm = ctx.trace.confirm;
  return (
    <>
      <header className="ffd-step-head">
        <span className="ffd-step-kind">Proposal</span>
        <code className="ffd-mono">{step.proposalId}</code>
        <span className="ffd-status">{humanize(step.status)}</span>
      </header>
      <div className="ffd-step-body">
        <div className="ffd-proposal">
          <p className="ffd-proposal-amount">{formatMoney(step.amount)}</p>
          <dl className="ffd-proposal-route">
            <div>
              <dt>From</dt>
              <dd>{accountLabel(step.fromAccountId, ctx)}</dd>
            </div>
            <div>
              <dt>To</dt>
              <dd>{accountLabel(step.toAccountId, ctx)}</dd>
            </div>
            {step.memo && (
              <div>
                <dt>Memo</dt>
                <dd>{step.memo}</dd>
              </div>
            )}
            <div>
              <dt>Expires</dt>
              <dd>{formatDateTime(step.expiresAt)}</dd>
            </div>
          </dl>
          {decide && confirm && decide.state === 'idle' && (
            <div className="ffd-proposal-actions">
              <button type="button" className="ffd-btn ffd-btn-primary" onClick={decide.onConfirm}>
                Confirm transfer
              </button>
              <button type="button" className="ffd-btn" onClick={decide.onReject}>
                Reject
              </button>
            </div>
          )}
          {decide?.state === 'confirmed' && confirm && (
            <div className="ffd-outcome" role="status">
              <p className="ffd-outcome-title">
                Confirmed. Recorded result of <code className="ffd-mono">{confirm.action}</code>:
              </p>
              {typeof confirm.result === 'object' && confirm.result !== null && !Array.isArray(confirm.result) ? (
                <KeyValues value={confirm.result} />
              ) : (
                <pre className="ffd-mono ffd-pre">{JSON.stringify(confirm.result, null, 2)}</pre>
              )}
            </div>
          )}
          {decide?.state === 'rejected' && (
            <p className="ffd-outcome ffd-outcome-title" role="status">
              Rejected. Nothing moved.
            </p>
          )}
        </div>
      </div>
    </>
  );
}

function Model({ step }: { step: ModelStep }) {
  return (
    <>
      <header className="ffd-step-head">
        <span className="ffd-step-kind">Model</span>
        <Latency ms={step.latencyMs} />
      </header>
      <p className="ffd-step-body ffd-model-text">{step.text}</p>
    </>
  );
}

export function StepView({ step, ctx, decide }: { step: Step; ctx: RunContext; decide?: ProposalProps['decide'] }) {
  switch (step.type) {
    case 'tool_call':
      return <ToolCall step={step} ctx={ctx} />;
    case 'guard':
      return <Guard step={step} />;
    case 'proposal':
      return <Proposal step={step} ctx={ctx} decide={decide} />;
    case 'model':
      return <Model step={step} />;
  }
}
