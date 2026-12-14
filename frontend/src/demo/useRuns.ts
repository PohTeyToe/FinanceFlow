import { useEffect, useState } from 'react';
import { traceErrors, type RunIndex, type Trace } from './trace';

export type RunsState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; runs: Trace[]; fixtures: boolean };

async function getJson(url: string): Promise<unknown> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} returned ${res.status}`);
  return res.json();
}

async function loadRuns(): Promise<{ runs: Trace[]; fixtures: boolean }> {
  const index = (await getJson('/runs/index.json')) as RunIndex;
  const runs = await Promise.all(
    index.runs.map(async (file) => {
      const trace = await getJson(`/runs/${file}`);
      const errors = traceErrors(trace);
      if (errors.length > 0) throw new Error(`${file}: ${errors[0]}`);
      return trace as Trace;
    }),
  );
  return { runs, fixtures: index.source === 'fixtures' };
}

/** Loads public/runs/index.json and every trace it lists. */
export function useRuns(): RunsState {
  const [state, setState] = useState<RunsState>({ status: 'loading' });
  useEffect(() => {
    let live = true;
    loadRuns().then(
      (data) => live && setState({ status: 'ready', ...data }),
      (e: Error) => live && setState({ status: 'error', message: e.message }),
    );
    return () => {
      live = false;
    };
  }, []);
  return state;
}
