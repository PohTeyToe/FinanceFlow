# FinanceFlow bank app

Use Node 24 and run `npm ci` in this directory.

| Command | Result |
| --- | --- |
| `npm run dev` | The app with the real gateway on port 8080 |
| `npm run build` | Production client in `dist/` |
| `npm run dev:demo` | The stand-alone sample bank |
| `npm run build:demo` | Static site in `dist-demo/` for any HTTP server |
| `npm test` | Frontend tests and the demo API contract |

The normal build keeps its existing history routes and session keys. The demo uses hash routes for static hosting. Its Axios adapter, fictional balances and lost-reply controls load only in demo mode. It keeps the sample bank and its session in browser storage under `harbour.`. Start over restores the sample ledger and clears demo registrations and pending requests across tabs. Untouched sample dates follow the current day. After a change, **Refresh the sample** moves only the original sample entries forward. If storage is blocked the sample lasts for one page load. An unreadable or incompatible saved bank is replaced with a fresh one and a notice. Use made-up details only. All sample profiles use the same filled-in password.

Serve the contents of `dist-demo/` directly. The existing Vercel configuration still redirects to the guard demo as described in [the redirect note](../docs/landing-redirect.md). Keep that in place until release. For link previews set `VITE_PUBLIC_URL` to the public site URL with a trailing slash at build time. Local builds use the site’s own `harbour.png`.

## Try the missing reply

On the dashboard, choose **Try a lost reply**. Review the accounts and amount, confirm once and wait for the fog. Choose **Check now**. The demo has committed both entries and dropped the first reply and immediate check. The app asks for the existing decision with the same key. The receipt says **Moved once** only after the ledger shows one matching debit and one matching credit. It uses the balances recorded on those entries. Checking missing entries does not send a transfer.

The demo and the disposable gateway in the payment workflow run the same assertions in `src/demo/contract.test.ts`. The workflow sets `VITE_CONTRACT_API` only for that test command. The normal app continues to use the gateway for all requests.

## Reading the tide

The tide uses daily closing balances in the visitor’s time zone. Transactions filters match the local dates shown on the entries. The API filters whole UTC days, so the app requests overlapping dates and trims them locally. Monthly analytics use the bank’s reporting period.

The chart reads every page between two account snapshots. It rejects missing, duplicate or shifting entries and changed balances. Only completed entries affect the history of currently open accounts, starting on each account’s opening day. The water, trace and gauge share one signed scale. Zero is at the bottom for nonnegative balances and at the top for accounts entirely in debt. If the balance crosses zero, the gauge shows both sides. Use arrow keys for days, Page Up or Page Down for weeks, and Home or End for the first or last day.

The harbour illustrations adapt the project's guard-demo artwork. DM Sans and Fraunces are served locally with the OFL licenses in `public/`.
