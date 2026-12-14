# The Retry Machine

[Run the press](https://financeflow-press.vercel.app/) · [Solve today's puzzle](https://financeflow-press.vercel.app/#daily) · [Write your own requests](https://financeflow-press.vercel.app/#compose)

A payment succeeds and the reply gets lost. What should the app do next?

The machine starts with a fictional $500 wallet. Send the same $60 request six times. Reuse its key and the till gets $60. Switch the key off and the till gets $360. Tap any segment under the machine to stop there. Drag the machine to turn it.

## Take a run with you

In [Agent desk](https://financeflow-press.vercel.app/#agent), start with the agent's recorded refund, savings or pizza proposal. Read the original tool results in Agent trace. Editing a proposal runs the actual Java policy in your browser. It never sends a new message to a model. Confirmation starts a local transfer between two temporary accounts. Their starting wallet equals the fictional per-transfer limit. A declined or blocked proposal sends nothing. Each edit starts a fresh experiment. Links share the original recording only.

The build reads the checked-in guard module and recordings when present. On older branches it fetches their pinned Git revision from this public repository. The policy and the three recordings are checked against each other on every build.

Open the ledger to see the debit and credit after each request. A receipt number identifies a payment within the run. A copy has the same number as its original. A conflict means the key already paid a different amount. Low funds leave the key available.

- **Share** gives you a link and an iframe for a lesson. Anyone with the link can read your fictional amounts and keys. The app runs locally and never connects to an account.
- **Composer** lets you give each request a different amount and key. To make a puzzle, choose Share, then Turn this run into a puzzle. The app tries key assignments for up to seven requests and verifies the target before giving you a link. The link contains amounts, the target and the copy count. The recipient starts with all keys set to A.
- **Daily puzzle** uses the UTC date. Yesterday's puzzle is available with the back arrow. A solution link includes your keys.
- **Save JUnit test** turns the observed responses and balances into assertions. In a clean clone, run the checkout command in the file to match the machine's revision. Place the file in [the transaction service test package](../backend/transaction-service/src/test/java/com/financeflow/transaction/service/) and run `mvn -Dtest=PressPostgresTest test` in `backend/transaction-service` with Java 17 and Docker.

## What runs where

[The build](engine/prepare.mjs) copies the bodies of `transfer`, `executeTransfer` and `replayTransfer` from [TransactionService](../backend/transaction-service/src/main/java/com/financeflow/transaction/service/TransactionService.java). TeaVM compiles those methods, the request and result classes, entities, and exceptions into JavaScript. The Java source link on the slip opens the exact revision used for the build.

[The adapter](engine/Machine.java.in) supplies one caller, two active USD accounts, in-memory repositories, comparable local IDs, sequential receipt numbers and unscoped keys. The form accepts 1 to 10 requests of $0.01 to $999.99. Every edit runs that sequence again. The press animates the resulting records. Its speed is for readability. There are no recorded payment runs, bank calls or model responses.

The browser runs serial requests. It cannot demonstrate locking, credential checks, cross-user isolation, rollback or network timing. [The PostgreSQL tests](../backend/transaction-service/src/test/java/com/financeflow/transaction/service/TransferIdempotencyPostgresTest.java) cover concurrent retries and key isolation. This app's [comparison suite](tests/fixtures.mjs) exports observed runs from the browser engine and executes them with the original Spring service against PostgreSQL in a temporary copy.

## Run locally

Use Node 22, Java 17, Maven, Git and Docker. From this folder run

```sh
npm ci
npm run engine
npm run dev
```

Rebuild the engine after a service change. To check a release on Linux run

```sh
npx playwright install --with-deps --only-shell chromium
bash check.sh
```

[The workflow](../.github/workflows/press.yml) runs that check on relevant changes and weekly. It publishes the tested static `dist/` directory as an artifact only if the browser and database tests pass. Serve that directory at the root of its own site. The build needs the surrounding checkout, the finished site does not.

## Adding a case

Add the sequence to [the shared examples](tests/fixtures.mjs). Each entry starts with A, B, C or an underscore for no key, followed by integer cents. For example, [A100,A100,A200](https://financeflow-press.vercel.app/#compose/A100,A100,A200) pays once, returns the original receipt and rejects the changed amount. Add an explicit expectation in [the engine tests](tests/engine.test.mjs) before changing the behavior.
