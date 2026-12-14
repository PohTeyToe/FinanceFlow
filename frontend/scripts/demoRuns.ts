// Vite plugin for the assistant demo's recorded runs (public/runs/).
//
// build: fails unless public/runs/index.json lists at least one valid trace and
//        every trace file in the folder is listed. Dev fixtures never ship,
//        except with DEMO_FIXTURES=1 for a throwaway preview, which is refused
//        on a Vercel production build and labels every run as a fixture.
// serve: when public/runs/ has no index, serves the dev fixtures in its place.
import fs from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';
import { traceErrors, type RunIndex } from '../src/demo/trace';

const RUNS_DIR = path.resolve(__dirname, '../public/runs');
const FIXTURES_DIR = path.resolve(__dirname, '../src/demo/__fixtures__');

interface RunFiles {
  index: RunIndex;
  files: Map<string, string>; // file name -> raw JSON
}

/** Reads and validates a runs folder. Throws one error listing every problem. */
export function loadRuns(dir: string): RunFiles {
  const indexPath = path.join(dir, 'index.json');
  if (!fs.existsSync(indexPath)) {
    throw new Error(`${path.relative(process.cwd(), dir)}/index.json not found`);
  }
  const problems: string[] = [];
  const index = JSON.parse(fs.readFileSync(indexPath, 'utf8')) as RunIndex;
  const listed = Array.isArray(index.runs) ? index.runs : [];
  if (listed.length === 0) problems.push('index.json must list at least one run in "runs"');

  const files = new Map<string, string>();
  const ids = new Set<string>();
  for (const name of listed) {
    if (typeof name !== 'string' || !/^[\w.-]+\.json$/.test(name) || name === 'index.json') {
      problems.push(`index.json lists an invalid file name: ${JSON.stringify(name)}`);
      continue;
    }
    const file = path.join(dir, name);
    if (!fs.existsSync(file)) {
      problems.push(`${name} is listed in index.json but does not exist`);
      continue;
    }
    const raw = fs.readFileSync(file, 'utf8');
    let trace: unknown;
    try {
      trace = JSON.parse(raw);
    } catch (e) {
      problems.push(`${name}: ${(e as Error).message}`);
      continue;
    }
    problems.push(...traceErrors(trace).map((p) => `${name}: ${p}`));
    const id = (trace as { id?: unknown }).id;
    if (typeof id === 'string') {
      if (ids.has(id)) problems.push(`${name}: duplicate run id "${id}"`);
      ids.add(id);
    }
    files.set(name, raw);
  }
  for (const name of fs.readdirSync(dir)) {
    if (name.endsWith('.json') && name !== 'index.json' && !listed.includes(name)) {
      problems.push(`${name} is in the runs folder but not listed in index.json`);
    }
  }
  if (problems.length > 0) {
    throw new Error(`Invalid demo runs in ${dir}:\n  - ${problems.join('\n  - ')}`);
  }
  return { index: { runs: listed }, files };
}

const fixtureIndex = (runs: RunFiles) =>
  JSON.stringify({ ...runs.index, source: 'fixtures' } satisfies RunIndex);

export default function demoRuns(): Plugin[] {
  const useFixtures = process.env.DEMO_FIXTURES === '1';
  let runs: RunFiles | null = null;

  return [
    {
      name: 'demo-runs:build',
      apply: 'build',
      buildStart() {
        if (useFixtures) {
          if (process.env.VERCEL_ENV === 'production') {
            this.error('DEMO_FIXTURES=1 is not allowed in a production deploy. Add real traces to public/runs/.');
          }
          if (fs.existsSync(path.join(RUNS_DIR, 'index.json'))) {
            this.error('DEMO_FIXTURES=1 is only for when public/runs/ is empty. Unset it to ship the real traces.');
          }
          runs = loadRuns(FIXTURES_DIR);
          this.warn('Building with DEV FIXTURES (DEMO_FIXTURES=1). Every run is labeled as a fixture.');
          return;
        }
        try {
          runs = loadRuns(RUNS_DIR);
        } catch (e) {
          this.error(
            `${(e as Error).message}\nThe assistant demo needs recorded traces in public/runs/ (see src/demo/README.md).`,
          );
        }
      },
      generateBundle() {
        if (!useFixtures || !runs) return;
        this.emitFile({ type: 'asset', fileName: 'runs/index.json', source: fixtureIndex(runs) });
        for (const [name, raw] of runs.files) {
          this.emitFile({ type: 'asset', fileName: `runs/${name}`, source: raw });
        }
      },
    },
    {
      name: 'demo-runs:serve',
      apply: 'serve',
      configureServer(server) {
        if (fs.existsSync(path.join(RUNS_DIR, 'index.json'))) {
          loadRuns(RUNS_DIR); // surface broken traces at startup; Vite serves public/ itself
          return;
        }
        server.config.logger.info('  demo: public/runs/ is empty, serving dev fixtures at /runs/');
        server.middlewares.use('/runs', (req, res, next) => {
          const name = (req.url ?? '').split('?')[0].replace(/^\//, '');
          const fixtures = loadRuns(FIXTURES_DIR); // re-read so fixture edits show on reload
          const body = name === 'index.json' ? fixtureIndex(fixtures) : fixtures.files.get(name);
          if (body === undefined) return next();
          res.setHeader('Content-Type', 'application/json');
          res.end(body);
        });
      },
    },
  ];
}
