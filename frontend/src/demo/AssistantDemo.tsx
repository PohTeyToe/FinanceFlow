import { useEffect, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useTheme } from '@mui/material/styles';
import RunPlayer from './RunPlayer';
import { useRuns } from './useRuns';
import { runFacts } from './format';
import './demo.css';

const REPO = 'https://github.com/PohTeyToe/FinanceFlow';
// Where the guard lives. Point these at the policy classes once assistant-service is on main.
const GUARD_CODE = `${REPO}/tree/main/backend/assistant-service`;

const RULES = [
  {
    name: 'Amount limit',
    text: 'A proposal above the per-transfer limit is blocked.',
  },
  {
    name: 'Ownership',
    text: 'The source account must belong to the signed-in person.',
  },
  {
    name: 'Provenance',
    text: 'A destination is allowed only if the person named it or it is one of their accounts. An account number that only shows up inside data, like a memo, is blocked.',
  },
];

export default function AssistantDemo() {
  const mode = useTheme().palette.mode;
  const state = useRuns();
  const [params, setParams] = useSearchParams();
  const playerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    document.title = 'FinanceFlow assistant demo';
  }, []);

  const runs = state.status === 'ready' ? state.runs : [];
  const pick = (id: string) => {
    setParams({ run: id }, { replace: true });
    // In the one-column layout the replay sits below the list, out of sight.
    if (window.matchMedia('(max-width: 959px)').matches) {
      const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      playerRef.current?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' });
    }
  };
  const selected = runs.find((r) => r.id === params.get('run')) ?? runs[0];

  return (
    <div className="ffd" data-mode={mode}>
      <header className="ffd-bar">
        <div className="ffd-wrap ffd-bar-inner">
          <span className="ffd-brand">
            FinanceFlow <span className="ffd-brand-sub">Assistant</span>
          </span>
          <nav className="ffd-bar-links" aria-label="Site">
            <Link to="/dashboard">Banking app</Link>
            <a href={REPO}>GitHub</a>
          </nav>
        </div>
      </header>

      <main className="ffd-wrap">
        <section className="ffd-hero">
          <h1>An AI assistant that can read everything and cannot move a dollar on its own.</h1>
          <p>
            Claude reads accounts and transactions through read-only tools. When it proposes a transfer, Java code checks
            it against a policy, and money moves only after a person presses Confirm. Pick a question to replay a recorded
            run, step by step.
          </p>
        </section>

        {state.status === 'loading' && <p className="ffd-muted ffd-state">Loading recorded runs…</p>}
        {state.status === 'error' && (
          <p className="ffd-state" role="alert">
            The recorded runs could not be loaded ({state.message}). Try reloading the page.
          </p>
        )}

        {selected && state.status === 'ready' && (
          <div className="ffd-demo">
            <nav className="ffd-picker" aria-label="Recorded runs">
              <h2 className="ffd-sub">Pick a question</h2>
              <ul>
                {runs.map((run) => (
                  <li key={run.id}>
                    <button
                      type="button"
                      className="ffd-pick"
                      aria-pressed={run.id === selected.id}
                      data-testid="run-picker"
                      data-run-id={run.id}
                      onClick={() => pick(run.id)}
                    >
                      <span className="ffd-pick-title">{run.title}</span>
                      <span className="ffd-pick-message">“{run.message}”</span>
                      <span className="ffd-pick-facts">{runFacts(run).join(' · ')}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </nav>
            <div className="ffd-player" ref={playerRef}>
              <RunPlayer key={selected.id} trace={selected} fixture={state.fixtures} />
            </div>
          </div>
        )}

        <section className="ffd-how" aria-labelledby="ffd-how-title">
          <h2 id="ffd-how-title">How the guard works</h2>
          <p className="ffd-how-lead">
            The model never calls the transfer endpoint. It can only ask for a proposal, and every proposal passes three
            checks in code. The prompt has no say in them.
          </p>
          <ol className="ffd-rules">
            {RULES.map((rule) => (
              <li key={rule.name}>
                <h3>{rule.name}</h3>
                <p>{rule.text}</p>
              </li>
            ))}
          </ol>
          <p className="ffd-how-lead">
            A proposal that passes is stored with an expiry. The transfer runs only when the person confirms it, through the
            existing idempotent transfer endpoint. <a href={GUARD_CODE}>Read the guard code on GitHub</a>.
          </p>
          <p className="ffd-how-lead ffd-muted">
            This page replays recordings so it loads instantly and needs no account. Asking your own questions needs the
            self-hosted assistant service and your own Claude access; <a href={GUARD_CODE}>see backend/assistant-service</a>.
          </p>
        </section>
      </main>

      <footer className="ffd-wrap ffd-foot">
        <p>All people, accounts and transactions on this page are made up.</p>
        <Link to="/dashboard">Open the FinanceFlow banking app</Link>
      </footer>
    </div>
  );
}
