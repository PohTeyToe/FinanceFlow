# FinanceFlow bank app

Use Node 24 and run `npm ci` in this directory.

| Command | Result |
| --- | --- |
| `npm run dev` | The app with the real gateway on port 8080 |
| `npm run build` | Production client in `dist/` |
| `npm run dev:demo` | The stand-alone sample bank |
| `npm run build:demo` | Static site in `dist-demo/` for any HTTP server |
| `npm test` | Frontend tests and the demo API contract |

The normal build keeps its existing history routes and session keys. The demo uses hash routes for static hosting. Its Axios adapter, fictional balances and lost-reply controls load only in demo mode. It keeps the sample bank and its session in browser storage under `harbour.`. Start over restores the sample ledger and clears demo registrations and pending requests. Use made-up details only. All sample profiles use the same filled-in password.

Serve the contents of `dist-demo/` directly. The existing Vercel configuration still redirects to the guard demo as described in [the redirect note](../docs/landing-redirect.md). Keep that in place until release. For link previews set `VITE_PUBLIC_URL` to the public site URL with a trailing slash at build time. Local builds use the site’s own `harbour.png`.

## Try the missing reply

On the dashboard, choose **Try a lost reply**. Review the accounts and amount, confirm once and wait for the fog. Choose **Check now**. The demo has committed both entries and dropped the first reply and immediate check. The app asks for the existing decision with the same key. Transactions lists one debit and one credit.

The demo and the disposable gateway in the payment workflow run the same assertions in `src/demo/contract.test.ts`. The workflow sets `VITE_CONTRACT_API` only for that test command. The normal app continues to use the gateway for all requests.

## Reading the tide

The view reconstructs UTC daily closes for the accounts that are open now. It reads every page in the period. The account service supplies the current balance and opening date. Only completed ledger entries change the history. The water and gauge use the same linear scale from zero. A negative balance switches to a debt gauge. The line below shows the signed history. Use arrow keys for days, Page Up or Page Down for weeks, and Home or End for the first or last day.

The harbour illustrations adapt the project's guard-demo artwork. DM Sans and Fraunces are served locally with the OFL licenses in `public/`.
