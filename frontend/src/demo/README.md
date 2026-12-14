# Assistant demo (`/assistant`)

A public page that replays recorded runs of the assistant service. It never
calls a backend, so it loads instantly and works while the API sleeps.

## Adding recorded runs

1. Put each trace in `public/runs/<name>.json`. The shape is
   `docs/assistant/trace.schema.json`, mirrored in `trace.ts`.
2. List them, in display order, in `public/runs/index.json`:

   ```json
   { "runs": ["food-spending.json", "injected-memo.json"] }
   ```

`npm run build` fails if the index is missing or empty, a listed file is
missing or invalid, two runs share an id, or a trace file is not listed.

## Dev fixtures

`src/demo/__fixtures__/` holds made-up traces for building the page. They are
never bundled. `npm run dev` serves them at `/runs/` while `public/runs/` has no
index. `DEMO_FIXTURES=1 npm run build` puts them in a throwaway build (refused on
a Vercel production deploy); the page then labels every run as a dev fixture.

## Tests

`npm run test:e2e` builds the app, serves it and clicks through every run at
1440x900 and 390x844. Set `BASE_URL` to test a deployed site instead.
