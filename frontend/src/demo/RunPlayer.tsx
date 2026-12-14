import { useEffect, useMemo, useState, type MouseEvent } from 'react';
import type { Step, Trace } from './trace';
import { StepView, type ConfirmState, type RunContext } from './StepView';
import { backendLabel, formatDate, rowAnchor, rowFigure, rowTitle, rowsById, stepAnnouncement } from './format';

// Playback is faster than the recording so a run takes seconds, not a minute.
// The latency printed on each step is the recorded one.
const SPEEDUP = 4;
const stepDelay = (step: Step) =>
  'latencyMs' in step ? Math.min(1200, Math.max(300, step.latencyMs / SPEEDUP)) : 450;

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function jumpTo(e: MouseEvent<HTMLAnchorElement>, anchor: string) {
  const target = document.getElementById(anchor);
  if (!target) return;
  e.preventDefault();
  target.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'center' });
  target.focus({ preventScroll: true });
  target.classList.remove('is-flash');
  void target.offsetWidth; // restart the highlight animation
  target.classList.add('is-flash');
}

interface Props {
  trace: Trace;
  fixture: boolean;
}

export default function RunPlayer({ trace, fixture }: Props) {
  // shown counts revealed steps; steps.length + 1 means the answer is visible too.
  const total = trace.steps.length + 1;
  const [shown, setShown] = useState(0);
  const [decision, setDecision] = useState<ConfirmState>('idle');
  const done = shown >= total;

  useEffect(() => {
    if (done) return;
    const next = trace.steps[shown];
    const timer = window.setTimeout(() => setShown((n) => n + 1), next ? stepDelay(next) : 500);
    return () => window.clearTimeout(timer);
  }, [shown, done, trace]);

  const ctx = useMemo<RunContext>(() => {
    const accountNames = new Map<string, string>();
    for (const [id, row] of rowsById(trace.steps)) {
      if (typeof row.accountName === 'string') accountNames.set(id, row.accountName);
    }
    const citationNumbers = new Map(trace.citations.map((id, i) => [String(id), i + 1]));
    return { trace, citationNumbers, accountNames };
  }, [trace]);
  const rows = useMemo(() => rowsById(trace.steps), [trace]);

  const announcement =
    shown === 0 ? '' : done ? 'Answer ready.' : stepAnnouncement(trace.steps[shown - 1]);
  const decide = done
    ? { state: decision, onConfirm: () => setDecision('confirmed'), onReject: () => setDecision('rejected') }
    : undefined;

  return (
    <section aria-labelledby="ffd-run-title">
      <div className="ffd-run-label">
        {fixture ? (
          <p>
            <strong>Dev fixture, not a recorded run.</strong> All data is made up.
          </p>
        ) : (
          <p>
            Replay of a real run recorded {formatDate(trace.recordedAt)} with{' '}
            <span className="ffd-mono">{trace.model}</span>. All data is made up.
          </p>
        )}
        <p className="ffd-run-sub">
          Via {backendLabel(trace.backend)} · played back {SPEEDUP}× faster, times shown as recorded
        </p>
      </div>

      <h2 id="ffd-run-title" className="ffd-visually-hidden">
        {trace.title}
      </h2>

      <div className="ffd-message">
        <span className="ffd-message-who">You asked</span>
        <p>{trace.message}</p>
      </div>

      <ol className="ffd-steps" aria-label="Steps the assistant took">
        {trace.steps.slice(0, shown).map((step, i) => {
          const blocked = step.type === 'guard' && step.decision === 'BLOCKED';
          return (
            <li
              key={i}
              className={`ffd-step ffd-step-${step.type}${blocked ? ' is-blocked' : ''}`}
              data-testid="step"
              data-step-type={step.type}
              data-decision={step.type === 'guard' ? step.decision : undefined}
            >
              <StepView step={step} ctx={ctx} decide={step.type === 'proposal' ? decide : undefined} />
            </li>
          );
        })}
        {!done && (
          <li className="ffd-step ffd-step-pending" aria-hidden="true">
            <span className="ffd-pending-dot" />
            {shown < trace.steps.length ? 'Working' : 'Writing the answer'}
          </li>
        )}
      </ol>

      {done && (
        <div className="ffd-answer" data-testid="answer">
          <span className="ffd-message-who">Answer</span>
          {trace.answer.split(/\n{2,}/).map((p, i) => (
            <p key={i}>{p}</p>
          ))}
          {trace.citations.length > 0 && (
            <div className="ffd-citations">
              <h3 className="ffd-sub">Cited transactions</h3>
              <ol>
                {trace.citations.map((id, i) => {
                  const row = rows.get(String(id));
                  const label = (
                    <>
                      <span className="ffd-cite-mark">[{i + 1}]</span>
                      <span className="ffd-mono">#{String(id)}</span>
                      {row && rowTitle(row) && <span className="ffd-cite-title">{rowTitle(row)}</span>}
                      {row && rowFigure(row) && <span className="ffd-figure">{rowFigure(row)}</span>}
                    </>
                  );
                  const anchor = rowAnchor(trace.id, id);
                  return (
                    <li key={String(id)}>
                      {row ? (
                        <a
                          className="ffd-cite"
                          href={`#${anchor}`}
                          onClick={(e) => jumpTo(e, anchor)}
                          data-testid="citation"
                        >
                          {label}
                        </a>
                      ) : (
                        <span className="ffd-cite">{label}</span>
                      )}
                    </li>
                  );
                })}
              </ol>
            </div>
          )}
        </div>
      )}

      <div className="ffd-controls">
        {done ? (
          <button
            type="button"
            className="ffd-btn"
            onClick={() => {
              setShown(0);
              setDecision('idle');
            }}
          >
            Replay
          </button>
        ) : (
          <button type="button" className="ffd-btn" onClick={() => setShown(total)}>
            Show all steps
          </button>
        )}
        <span className="ffd-progress" aria-hidden="true">
          {Math.min(shown, trace.steps.length)} / {trace.steps.length} steps
        </span>
      </div>

      <p className="ffd-visually-hidden" aria-live="polite">
        {announcement}
      </p>
    </section>
  );
}

