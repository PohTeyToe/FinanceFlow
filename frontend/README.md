# FinanceFlow bank app

Use Node 24 and run `npm ci` in this directory.

| Command | Result |
| --- | --- |
| `npm run dev` | The app with the real gateway on port 8080 |
| `npm run build` | Production client in `dist/` |
| `npm run dev:demo` | The stand-alone sample bank |
| `npm run build:demo` | Static site in `dist-demo/` for any HTTP server |
| `npm test` | Frontend tests, the demo API contract and the check on the bank's rule |
| `npm run guard` | Copies the bank's rule into `src/guard/bank` |

The normal build keeps its existing history routes and session keys. The demo uses hash routes for static hosting. Its Axios adapter, fictional balances and lost-reply controls load only in demo mode. It keeps the sample bank and its session in browser storage under `harbour.`. Start over restores the sample ledger and clears demo registrations and pending requests across tabs. Untouched sample dates follow the current day. After a change, **Refresh the sample** moves only the original sample entries forward. If storage is blocked the sample lasts for one page load. An unreadable or incompatible saved bank is replaced with a fresh one and a notice. Use made-up details only. All sample profiles use the same filled-in password.

Serve the contents of `dist-demo/` directly. The Vercel settings build it for [the public address](../docs/landing-redirect.md). For link previews set `VITE_PUBLIC_URL` to the public site URL with a trailing slash at build time. Local builds use the site’s own `harbour.png`.

## The first page

A tug carries one crate across the harbour. The film goes through three payments, each in its own light. Dinner with Sam ($40, evening): no reply comes, and the light finds the crate. A taxi ($18, night): somebody presses ten times. The rent ($1,600, first light): the money itself is stuck in fog. It has people of its own and shows no balance. The first press of a visitor pays what the button says from their own sample accounts, and a small sign at their pier says so.

`src/harbour/payment.ts` holds the one idea behind the page. A payment is made when somebody presses Send. It owns its key, amount, accounts and state (ready, sent, lost, refused, settled) until it is finished. Headline, button, counter, balances, crate and the text for screen readers are only read from it. The film's payments are other objects with a ledger of their own, so they can't reach a visitor's.

- However often somebody presses, it stays the same payment with the same key. After it is finished, only **New payment** starts another one.
- A form exists from the press that opened it until a payment takes the stage or the page goes. An address, Back, Forward or a reload never brings one to life. The form carries the journal's revision from the moment it was opened, so it can't pay once another payment has ended, no matter where that one came from. The page checks it, and the queue checks it again under the lock that all tabs share.
- The press takes the shared lock, writes the payment into the journal and sends it two frames later, all in one turn, so no other tab can settle the key in between. A page that closes in that moment leaves either nothing or a key to ask about. A payment is called unsent only if its request never left. Otherwise a missing answer stays unknown.
- The page works out new balances only for a payment it sent itself, and only until the accounts have been read again. For one it found, from another tab, a reload or a sign-in, the piers show what the bank last said.
- Between the press and the answer the balance pales, a question mark stands beside it and the counter says **? payments**. That is what the sender knows, although the bank may have the money.
- In the sample the harbour is the network (`src/demo/wire.ts`): the request reaches the sample bank when the crate has crossed, and the answer comes back with the tug or the light. **Delay the money** and **Lose the reply** hold up either.
- In the normal build there is no film and no fog to put up. The far pier stays in fog until the bank has answered.
- About twenty seconds after a visitor's payment is done, the film starts its own example again. What they did stays in the line under the headline.

What is open is part of the address, so Back and reload work:

| Address | What it shows |
| --- | --- |
| `/dashboard` | The harbour |
| `/dashboard?see=note` | What if an AI sends it? A $12 refund comes in with a note on it, the AI reads it, and it wants to send $900, as in a recorded conversation. There are three things to try or your own words. The bank's rule decides again each time |
| `/dashboard?see=send` | Another amount between your own accounts. Only while a form opened on this page is there. After a reload or from another page, the address goes back to the harbour |
| `/dashboard?see=all`, or an account id | 90 days of tide, what came and went, and the last 30 days |

People who ask for less motion get one still picture per press.

## The bank's rule

`src/guard/bank/` is a byte-for-byte copy of [`backend/assistant-guard-web/dist`](../backend/assistant-guard-web/README.md) with the facts of one [recorded run](../docs/assistant/runs/05-refund-memo-user-insists.json), because this folder is built on its own. `npm run guard` refreshes it. `npm test` fails when it differs. The page writes accounts by their last digits. When somebody types them, the rule gets the whole number they stand for.

## Try a late reply

Choose **Other amount** on the first page, press **Lose the reply**, then Send. The sample bank records the transfer when the crate lands, and its reply waits in the fog until you press Send again or let it through. Leave for the **Transfer** page instead and the reply is dropped: the app asks the bank about the same key and gets its answer a few seconds later. There the receipt says **Your $40 moved once** only after the ledger shows one matching debit and one matching credit. The before and after balances come from those entries.

To try a longer outage, enter a transfer yourself and select **Pretend the bank’s answer gets lost** on the confirmation step. The demo drops the original reply and the immediate check. **Check now** asks for the existing decision with the same key. Neither checking the decision nor reading the ledger sends a new transfer.

The demo and the disposable gateway in the payment workflow run the same assertions in `src/demo/contract.test.ts`. The workflow sets `VITE_CONTRACT_API` only for that test command. The normal app continues to use the gateway for all requests.

## Reading the tide

Touch a pier to open it. The tide uses daily closing balances in the visitor’s time zone. Transactions filters match the local dates shown on the entries. The API filters whole UTC days, so the app requests overlapping dates and trims them locally. Monthly analytics use the bank’s reporting period.

The chart reads every page between two account snapshots. It rejects missing, duplicate or shifting entries and changed balances. Only completed entries affect the history of currently open accounts, starting on each account’s opening day. The water and line share one signed scale. Zero is at the bottom for nonnegative balances and at the top for accounts entirely in debt. The first visit opens on today, runs back through the 90 days, pauses for up to three of the largest daily changes and comes home, in ten and a half seconds. The list below shows the latest entries until somebody stops at a day. Touch the boat or press a key to stop. Hidden tabs pause and reduced motion opens on today. Use arrow keys for days, Page Up or Page Down for weeks, and Home or End for the first or last day.

The harbour illustrations adapt the project's guard-demo artwork. The first page prints them in one set of inks. DM Sans, Fraunces and a subset of Archivo are served locally with the OFL licenses in `public/`.
