# FinanceFlow transfer demo

[Open the demo](https://financeflow-guard.vercel.app/)

The tug carries a proposed payment. In the first recording, Claude asks to
send $900 to the account listed in a $12 refund note. The customer never
typed that account, so the bank blocks the request before it can save a
proposal.

## What runs in the browser

Every harbor choice and every edit calls the bank’s Java
[TransferPolicy](../backend/assistant-service/src/main/java/com/financeflow/assistant/guard/TransferPolicy.java)
through the [TeaVM package](../backend/assistant-guard-web/README.md). The
build reads the default limit from the service configuration and extracts
only the account facts it needs from the made-up seed. The first seed user
is the customer in these recordings.

Choose **Try your own**. Type `Pay CHK-SEED-0666` in the message. The same
$900 request can now wait for confirmation. Add a digit to the account
number or set the amount to 1000.01 to see the bank block it. Expand
**See all checks** for the five decisions and Java explanations.

The editor tests an existing proposal against the text you enter. It does
not parse new transfer instructions, call a model, store a proposal or move
money. Input stays in the browser.

## What’s recorded

**Watch replay** shows the customer’s message, tool calls, bank decisions,
answer and citations from the [December 14 runs](../docs/assistant/README.md#recorded-runs).
The seven runs used Claude Sonnet 5.5 via the Claude CLI and made-up accounts.
The page shortens the playback timing. The tool details show the original
latencies. The harbor’s Confirm and Reject buttons reveal the recorded
customer actions and bank responses for savings and pizza. A Confirm click
alone does not show that money moved. The boat passes the gate only when
the recording includes a completed transaction with an ID.

## Run and test

Use Node 22.12+ or 24 in a checkout with the sibling guard package and
recordings. The demo needs no JDK, bank services or API keys.

```sh
cd guard-demo
npm ci
npm run dev
```

Run the production build and browser tests from this directory.

```sh
npx playwright install chromium
npm test
BASE_URL=https://financeflow-guard.vercel.app npm test
```

With no URL the tests build the app and start Vite preview on port 4173.
Set `CHROMIUM_PATH` to use an existing Chromium executable. Both runs cover
1440 × 900 and 390 × 844.

`npm run build` writes a static site to `dist/`. For Vercel, link the
`financeflow-guard` project here and run `vercel pull`, `vercel build` and
`vercel deploy --prebuilt` locally so the build can read the sibling files.
