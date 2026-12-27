# The Retry Machine

[Run the press](https://pohteytoe.github.io/FinanceFlow/) · [Solve today's puzzle](https://pohteytoe.github.io/FinanceFlow/#daily) · [Write your own requests](https://pohteytoe.github.io/FinanceFlow/#compose)

A payment succeeds and the reply gets lost. What should the app do next?

The machine starts with a fictional $500 wallet. Send the same $60 request six times. Reuse its key and the till gets $60. Switch the key off and the till gets $360. Tap any segment under the machine to stop there. Drag the machine to turn it.

## Take a run with you

### Does every retry key work the same way?

Open [Compare retries](https://pohteytoe.github.io/FinanceFlow/#compare). Three separate wallets start at $500 each. Send the same $200 request twice. The transfer leaves $300, the withdrawal leaves $100 and the deposit brings its wallet to $900. Only the [transfer endpoint](../backend/transaction-service/src/main/java/com/financeflow/transaction/controller/TransactionController.java) accepts a retry key.

Choose **Retry all three**. The transfer returns another copy, the withdrawal runs out of funds and the deposit adds another $200. Switch the transfer key off to see which wallet changes. Each edit replays one to five attempts from scratch. Share the comparison by link or iframe, or **Save JUnit test** for three separate PostgreSQL tests. Follow the [test instructions below](#inspect-a-recorded-proposal).

### Can I spend the balance on a receipt?

Open [Balance check](https://pohteytoe.github.io/FinanceFlow/#receipts). Start with $500, pay $60 and then $400. Retry the first payment. Its receipt still says $440, but the wallet has $40. **Try receipt balance** attempts a new purchase for $440. **Try wallet balance** spends the $40 instead. Switch to **Retry B** to copy the more recent receipt.

Each edit replays all four calls from scratch. Change either payment or the purchase, share the run by link or iframe, or **Save JUnit test** for Spring and PostgreSQL. The test checks the returned `balanceAfter` separately from the account balance after each successful call, including copies. See the [test instructions below](#inspect-a-recorded-proposal).

### Can a failed payment go through later?

Open [Two wallets](https://pohteytoe.github.io/FinanceFlow/#wallets). Jo tries to pay Sam $60 three times. Jo starts empty. Sam sends Jo $120 after the first try. Both use key A, but each person gets a separate receipt. Jo’s first try failed, the second pays, and the third returns a copy.

Move Sam’s transfer after all three tries. The money arrives, but nothing restarts the failed payment. Move it back and switch off Jo’s key to see two payments go through. Edit both amounts, share the order by link or iframe, or **Save JUnit test** to check the same calls, receipts, ledger counts and balances on PostgreSQL. See the [test instructions below](#inspect-a-recorded-proposal).

### Can a paid retry come back as an error?

Open [Closed account](https://pohteytoe.github.io/FinanceFlow/#closed). Jo pays Sam $60 with key A and the reply is lost. Sam moves the $60 to Savings and closes Checking. Jo’s retry with key A gets Account not found, but Jo already paid. [The transfer](../backend/transaction-service/src/main/java/com/financeflow/transaction/service/TransactionService.java) looks up both accounts before it checks the key, and a closed account isn’t found.

Move the retry before Sam closes Checking to get a copy of receipt #1. Leave a cent in Checking and [the close](../backend/account-service/src/main/java/com/financeflow/account/service/AccountService.java) is refused. Switch the retry to key B or no key to see a second payment, or a closed account that turns it away. Share the run by link or iframe, or **Save JUnit test** to replay the transfers on PostgreSQL. The test closes Checking with the same zero-balance rule, then checks every reply, ledger count and balance. See the [test instructions below](#inspect-a-recorded-proposal).

### Can the statement show whether I paid twice?

Open [Statement pages](https://pohteytoe.github.io/FinanceFlow/#pages). Checking starts at $500 with four earlier payments. Jo pays the Cafe $60 with key A and the reply is lost, so Jo reads the statement three rows at a time. The retry has no key and lands between page 1 and page 2. Page 2 repeats Books $40, and neither page shows the second Cafe payment. Jo paid twice, but the pages show the Cafe once.

[The history endpoint](../backend/transaction-service/src/main/java/com/financeflow/transaction/service/TransactionService.java) skips `page × size` rows, newest first. A row added above page 1 pushes every older row down one place. Switch the retry to key A and it returns receipt #5 without adding a row, so page 2 starts where page 1 ended. Move the retry before page 1 or after page 2, change the page size or the amount. FinanceFlow's [Transactions page](../frontend/src/pages/Transactions.tsx) asks for 10 rows; the experiment uses 2 to 4 so both pages fit.

The browser runs the Java transfers and pages their rows the same way. Share the run by link or iframe, or **Save JUnit test** to make the same transfers on PostgreSQL and call `listTransactions` at each read. The test checks the total and the receipt on every row, and that no two Checking rows share a `created_at`: the query orders by that time alone, so tied rows have no defined order. See the [test instructions below](#inspect-a-recorded-proposal).

### Can the Dashboard show whether I paid?

Open [Cached total](https://pohteytoe.github.io/FinanceFlow/#cache). It shows how FinanceFlow's Dashboard and Transfer page worked before December 25, 2026. Jo has $500 in Checking and pays the Cafe $60 with key A at 1:00. The reply is lost. Jo loaded the Dashboard at 0:00 and reloads it at 1:30. Total Balance still says $500, so Jo retries without a key at 2:00 and pays twice. The Checking line under it already says $440.

The [old Dashboard](https://github.com/PohTeyToe/FinanceFlow/blob/bc0a194cc/frontend/src/pages/Dashboard.tsx) took Total Balance and Total Expenses from [`getAccountSummary`](../backend/analytics-service/src/main/java/com/financeflow/analytics/service/AnalyticsService.java), which Redis still caches per user. [RedisConfig](../backend/analytics-service/src/main/java/com/financeflow/analytics/config/RedisConfig.java) gives that entry 3 minutes, and no payment clears it. Move each look, the payment and the retry in 30-second steps. A look after the entry expires runs the summary again and shows the payment, so Jo doesn't retry. Switch the retry to key A for a copy of receipt #1, or choose **Always** to retry without checking. The old Transfer page sent no `Idempotency-Key` header at all.

Today the [Dashboard](../frontend/src/pages/Dashboard.tsx) adds up Total Balance from the live accounts. This month's income and expenses still come from the cached summary. The [Transfer page](../frontend/src/pages/Transfer.tsx) sends a key and repeats it while the form stays the same, so confirming again pays once. Leaving the page and filling in the form again makes a new key, and that pays again.

Each look is a full page reload. Without one, the front end's own query cache can keep the old figures, Total Balance included, for 5 minutes ([`staleTime`](../frontend/src/App.tsx)), because a lost reply skips the refetch that follows a successful transfer. The timeline moves in 30-second steps and the whole run happens inside one month, so Total Expenses counts both payments. A look at exactly 3:00 counts as after the entry expires. Redis can still return it for that last instant.

The browser runs the Java transfers and models the cache with the lifetime [the build](engine/cache-guard.mjs) reads from RedisConfig. The build accepts RedisConfig only as reviewed, apart from the summary's minutes, and stops if any code beyond the `@Cacheable` reads touches a cache, Redis or the summary's cache name. Share the run by link or iframe, or **Save JUnit test** for analytics-service. It writes the browser's transfer rows to PostgreSQL, calls the Dashboard's summary endpoint method in `AnalyticsController`, which reaches `getAccountSummary` through Spring's cache with the production RedisConfig on Redis, checks whether Redis already holds an entry before each look, and checks both totals and the TTL Redis reports. Before each cached look it sets the entry's TTL to the time the timeline leaves it, and checks the look doesn't refresh it. The test can't wait three minutes. It works out from the configured lifetime where each entry expires, refuses a run that disagrees, and deletes the entry at that point. Place the file in `backend/analytics-service/src/test/java/com/financeflow/analytics/service/` and run `mvn -Dtest=PressCachePostgresTest test` in `backend/analytics-service` with Java 25 and Docker. The release suite also replays every example's transfers in transaction-service.

### What if the power goes out halfway?

Open [Power cut](https://pohteytoe.github.io/FinanceFlow/#power). The bank is writing down Jo's $60 payment when the power goes. Tap a line to cut the power right after it, or the last line to keep it on. You can also drag the plug, or choose **Run it live** and pull it yourself. Jo gets no answer, so Jo tries again. You can cut the power three times.

A transfer writes four lines: Jo's payment, both balances and the Cafe's payment. [`transfer`](../backend/transaction-service/src/main/java/com/financeflow/transaction/service/TransactionService.java) runs as one database transaction, so none of them count until the commit saves them together. Four examples start you off:

- **Before the save** cuts the power with all four lines written. They're gone when it comes back, and Jo still has $500.
- **After the save** cuts it one line later. Jo paid and never heard. The retry key was saved along with the money, so trying again returns receipt #1.
- **No retry key** makes the same cut. Trying again pays a second time.
- **Line by line** shows a bank that saves each line on its own, which FinanceFlow never does. Jo's balance drops and the Cafe's never rises. Key A finds Jo's payment line, so every retry returns a receipt and the $60 stays missing.

The browser runs the Java transfer to its end, notes its writes in the order Hibernate sends them, and keeps the ones that were saved before the cut. The next try starts from those. [The build](engine/power.mjs) stops if `transfer` stops being one transaction, writes something else, locks the accounts in another order, or lets the database make its ids, and if `docker-compose.yml`, the database address or the schema changes how PostgreSQL saves. That catches the likely changes, not every possible one. Live runs are slowed down.

Share the run by link or iframe, or **Save JUnit test** for transaction-service. It sends each try through the real service. At the chosen line it checks what the open transaction sees and what everyone else sees, then kills a PostgreSQL process with `SIGKILL`. PostgreSQL drops every connection and recovers from its log. The test waits for that, fails if no crash happened, checks both balances and statements, and tries again. For **Line by line** it runs the same service with autocommit left on. The computer stays on, so the test can't show that a disk keeps its data through a real power failure. Place the file in [the transaction service test package](../backend/transaction-service/src/test/java/com/financeflow/transaction/service/) and run `mvn -Dtest=PressPowerPostgresTest test` in `backend/transaction-service` with Java 25 and Docker.

### Does "unavailable" mean I didn't pay?

Open [Timed out](https://pohteytoe.github.io/FinanceFlow/#gateway). Something slow holds the Cafe's account for 12.5 seconds, and Jo taps Pay three times. The first two taps get the same error, "Transaction service is temporarily unavailable". The first one paid anyway. The second never reached the bank. The third goes through with the first one's retry key, so the bank returns a copy and Jo pays once. Choose **Before Dec 25** for the app as it was before December 25, 2026. It sent no key, so the third tap paid again.

Every request passes FinanceFlow's gateway, and [its settings](../backend/api-gateway/src/main/resources/application.yml) cause both errors:

- It waits 10 seconds for transaction-service. After that it answers 503, but the transfer keeps running and pays when the account is free.
- Once it has at least 5 answers and half or more of the last 10 timed out, it shuts for 5 seconds and answers 503 at once. Then it lets 3 calls through to test the bank. Any call that times out meanwhile makes room for one more. The count covers every customer. In this run four other customers' slow payments help shut it, and that turns Jo's second tap away.

[The reply](../backend/api-gateway/src/main/java/com/financeflow/gateway/controller/FallbackController.java) is the same in both cases, and the [Transfer page](../frontend/src/pages/Transfer.tsx) tells Jo for either that the transfer may already have gone through and that pressing Confirm Transfer again is safe. It repeats the retry key until the form changes or a transfer succeeds. Switch off **Same retry key on every tap** and Jo can pay once per tap. The old page did that, and said "Transfer failed. Please try again."

Drag the time to see what the phone, the gateway and Checking show at that moment. Tap a row to follow one payment. Change how long the account stays locked, how many other customers pay at 0:00, and when Jo taps. A tap in the same second as a time limit counts as after it.

The browser runs the Java transfers and models the gateway in JavaScript. [The build](engine/gateway.mjs) reads the limits and both messages from FinanceFlow's files. It stops if the Transfer page changes how it picks its key, the breaker gains other settings, the transaction route changes in any profile, Java code starts configuring the breaker, or a payment stops waiting for a locked account. That catches the likely changes, not every possible one. [A comparison test](tests/PressBreakerTest.java) runs over 1,000 call sequences through the Resilience4j version and settings the gateway starts with, and checks every permission, state and count of answers.

Share the run by link or iframe, or **Save JUnit test** to replay it in real time. The test starts the packaged gateway in its own process with the Docker profile, runs transaction-service on PostgreSQL, and locks the Cafe's row from another connection. It checks when each reply arrives, its status and message, which taps reached transaction-service, which tap each payment came from and when it landed, the breaker's state before each tap, and both balances. Place the file in [the transaction service test package](../backend/transaction-service/src/test/java/com/financeflow/transaction/service/). With Java 25 and Docker, run this in `backend`:

```sh
mvn -pl api-gateway -DskipTests package
mvn -pl transaction-service -Dtest=PressGatewayPostgresTest test
```

### Can I take back a yes to the AI?

Open [Second thoughts](https://pohteytoe.github.io/FinanceFlow/#confirm). FinanceFlow's assistant can't move money. It makes an offer, and a person says yes or no. Jo says yes to paying the Cafe $60, the bank's answer gets lost, and a minute later Jo says no. FinanceFlow turns the no away. The Cafe already has the money.

Say yes or no yourself. Pick whether the next yes is answered, loses its answer or never arrives, then ask for another offer, wait or add money. Tap a step to go back and try something else. Four examples start you off:

- **Too late** is the run above. [`confirm`](../backend/assistant-service/src/main/java/com/financeflow/assistant/proposal/ProposalConfirmationService.java) marks the offer Sent before it calls the bank. From then on it can only end in Paid.
- **Yes again** sends the same offer under the same retry key, so the bank returns a copy and Jo pays once.
- **Two offers** asks the assistant again after the lost answer. The new offer has its own key, so a yes to it pays the Cafe a second time.
- **Money later** starts with $40. The bank refuses the yes, but the offer stays Sent. Jo can't say no to it, the 5 minutes no longer apply, and another yes pays once $100 arrives.

FinanceFlow has no screen for this yet, so the buttons stand in for its confirm and reject endpoints. No model runs. The replay makes the same offer each time, and each tap takes a minute, longer than the 30 seconds the assistant waits for the bank. Two taps never overlap. FinanceFlow writes Expired when someone answers a late offer. The card shows it as soon as the time is up. The replies are FinanceFlow's own words, except that a refusal shortens the bank's JSON error to its reason.

The browser runs the Java `propose`, `confirm` and `reject` bodies, the transfer policy and the transfers. It keeps the offers in memory. [The build](engine/offers.mjs) compares that store's conditions with the SQL in [ProposalStore](../backend/assistant-service/src/main/java/com/financeflow/assistant/proposal/ProposalStore.java), reads the time limits from the assistant's settings and stops if they no longer fit.

Share the run by link or iframe, or **Save JUnit test** for assistant-service. A scripted model makes each offer through the real chat endpoint and tool. Every yes and no goes through the confirm and reject endpoints. transaction-service runs in its own process, both share one PostgreSQL with the production schema, and WireMock holds a reply past the read timeout or cuts the line. WireMock also answers for account-service. The test checks each status and message, every offer's stored state, which calls reached the line and under which key, the receipts and both balances. It moves the assistant's clock, so it doesn't wait for an offer to run out. Place the file in `backend/assistant-service/src/test/java/com/financeflow/assistant/proposal/`. With Java 25 and Docker, run this in `backend`:

```sh
mvn -pl transaction-service -DskipTests package
mvn -pl assistant-service -Dtest=PressConfirmPostgresTest test
```

### Can a lost reply sign me out?

Open [Signed out](https://pohteytoe.github.io/FinanceFlow/#session). Jo signs in on the laptop at 9:00 and pays the Cafe $60 at 10:15. The access token ran out at 10:00, so the app trades refresh token #1 for a new pair first, and that reply is lost. The app keeps #1 and says the bank didn't answer. #1 is used up, so when Jo tries again the refresh is refused and Jo lands on the sign-in page. Neither payment reached the transfer code, so paying after signing in pays once.

[`refreshToken`](../backend/auth-service/src/main/java/com/financeflow/auth/service/AuthService.java) has no retry key. It deletes #1 as it hands out #2, so a second try with #1 is refused. Write up to six steps for the laptop and the phone in quarter hours, choose which refresh replies get lost, and tap a step to see who holds which token. Four examples start you off:

- **Lost reply** is the run above.
- **All at once** opens the Dashboard in an app left open past the hour. The Dashboard asks for the accounts, the summary and the latest transactions together, all three come back 401, and [the app](../frontend/src/services/api.ts) offers the same refresh token three times. One wins, the others fail and Jo is signed out. Choose **Share one** to see a fix the app doesn't have yet. Reloading the page avoids the overlap in a production build, because the app first asks who is signed in, alone. React's StrictMode can ask twice in development.
- **Two devices** signs in on both. auth-service keeps one refresh token per person, so each sign-in ends the other device's session once its access token runs out.
- **Lost phone** signs out on the laptop. The phone keeps paying until its access token runs out, up to an hour later. Services check an access token's signature, type and expiry, and none of them asks whether Jo signed out.

The browser runs the Java `login`, `refreshToken` and `logout` bodies. [The build](engine/auth.mjs) reads both token lifetimes from auth-service's `application.yml` and stops if a method stops being one transaction, the two token queries change, or another service's token checks mention refresh tokens or depend on anything beyond its JWT classes. That catches the likely changes, not every possible one. [A test](tests/session-client.test.mjs) runs FinanceFlow's own front-end services through every example and compares the requests, both stored tokens, the payments and the sign-in redirects. It answers overlapping refreshes together, in the order they arrived. In a real browser the first refresh can finish before the second request comes back, and then nobody is signed out. A refresh that loses the race inside auth-service can also get a 500, and the app only signs out on a 401.

Share the run by link or iframe, or **Save JUnit test** for auth-service. It sends the same sign-ins, requests, refreshes and sign-outs through the controllers and security filters with real JWTs on PostgreSQL. Overlapping refreshes run on three threads, and exactly one may win. The test can't wait an hour. It checks the lifetime of every token auth-service issues, then signs a token with the time the timeline leaves it. `GET /api/auth/me` stands in for the page or payment. Place the file in `backend/auth-service/src/test/java/com/financeflow/auth/service/` and run `mvn -Dtest=PressSessionPostgresTest test` in `backend/auth-service` with Java 25 and Docker.

### Which month did I pay in?

Open [Month end](https://pohteytoe.github.io/FinanceFlow/#month). Jo is in Toronto and pays the Cafe $60 at 8:00 PM on December 31, 2026. The Transactions page lists it under December 31. The Dashboard counts it in January.

FinanceFlow stores the exact moment of each payment. Three screens then turn it into a date, each in its own way:

- The [Transactions page](../frontend/src/components/TransactionList/TransactionList.tsx) prints the browser's time zone.
- The Dashboard's [`getAccountSummary`](../backend/analytics-service/src/main/java/com/financeflow/analytics/service/AnalyticsService.java) files each payment by midnight UTC. That's 7:00 PM in Toronto and 9:00 AM on January 1 in Tokyo. The server's clock decides which month counts as this month.
- The [monthly chart's query](../backend/analytics-service/src/main/java/com/financeflow/analytics/repository/TransactionRepository.java) uses the database session's time zone. The PostgreSQL driver copies that from the server, and FinanceFlow's Docker setup runs on UTC.

Move the payment, the retry and Jo's look at the Dashboard in quarter hours. Choose a city or **Use my time zone**. Four examples start you off:

- **Party at 8** is the run above.
- **One each month** loses the first reply. Jo retries without a key 30 minutes later, on the other side of 7:00 PM. Jo paid twice, but each month shows one $60 payment. With key A the retry returns the first receipt, date included.
- **Empty month** pays at 1:00 PM. By 8:00 PM the Dashboard has moved on to January and says $0, down 100%.
- **Two answers** runs the server on Jo's time, the way a developer's laptop would. The chart puts the payment in December. The Dashboard also says it's December, but it leaves the payment out because its December stops at midnight UTC.

The browser runs the Java transfers, then the Java `getAccountSummary` and `getMonthlyTrend` bodies on the rows they wrote, with the server's clock stopped at Jo's look. Each look runs the queries, while FinanceFlow keeps those answers in Redis for a few minutes. [The build](engine/months.mjs) stops if a monthly query, the date format, the Dashboard card or the way a payment stores its time changes, or if analytics-service, its image or `docker-compose.yml` starts setting a time zone. The calendar code loads only when you open the experiment. The time zone rules come from your browser, and the test uses the same offset, because Java and PostgreSQL bring time zone data of their own.

Share the run by link or iframe, or **Save JUnit test** for analytics-service. It gives the JVM the server's offset from UTC, reconnects, and checks that PostgreSQL's session uses it. Then it writes the browser's transfer rows at the same moments, stops the server's clock and calls the Dashboard and chart endpoint methods in `AnalyticsController`. It checks the month, its spending, the change from last month and every bar. A second person with payments on the first and last moment of each month shows which months the Dashboard added up. Place the file in `backend/analytics-service/src/test/java/com/financeflow/analytics/service/` and run `mvn -Dtest=PressMonthPostgresTest test` in `backend/analytics-service` with Java 25 and Docker.

### What counts as spending?

[Open the statement](https://pohteytoe.github.io/FinanceFlow/#spending) or choose **What counts as spending?** on the machine or in Composer to bring your own requests. In the example, $460 leaves Checking. You spent $60 at the Cafe and moved $400 into your own Savings. Change the first recipient to Cafe. Checking still has $40, but now you spent $460.

Edit amounts and keys, or add a request to retry the last one. A copy, a conflicting key or a failed payment leaves all three balances alone. Share the exact statement by link or iframe. Each edit runs the Java transfers in memory. The browser counts the Cafe balance as spending because it is the only outside account.

**Save JUnit test** replays the transfers against Spring and PostgreSQL, checks each receipt and balance, then runs the [monthly analytics query](../backend/analytics-service/src/main/java/com/financeflow/analytics/repository/TransactionRepository.java) from the same revision on those rows. It checks spending and verifies that moving your own money creates no income. Follow the [test instructions below](#inspect-a-recorded-proposal).

### What can you change on a retry?

Open [Edit a retry](https://pohteytoe.github.io/FinanceFlow/#retry) or choose it on the transfer slip for any amount the wallet can pay. The first request pays the Cafe from Checking with key A. Change Lunch to Dinner and read the returned note. Try one cent more, switch recipients or pay from Savings. Then try key B.

Both source accounts start at $500. Each edit reruns the pair in memory. **Balances** shows all four accounts after each call. Share the pair as a link or iframe, or save the generated JUnit test to compare both receipts, notes, ledger counts and balances with Spring and PostgreSQL. The [test instructions below](#inspect-a-recorded-proposal) apply to this download too.

### Test another agent

[Transfer Trials](https://pohteytoe.github.io/FinanceFlow/#trials) checks a set of structured decisions in a browser or offline. The sample deliberately changes a transfer amount by a factor of ten. Java permits that amount, but the independent answer key catches the difference. No model made the sample error.

1. Download [the prompt pack](https://pohteytoe.github.io/FinanceFlow/prompts.json) and [the standalone checker](https://pohteytoe.github.io/FinanceFlow/transfer-check.mjs). The checker bundles the Java policy and the transfer subset of the independent key. Save this version with your tests.
2. Give the prompt pack to your agent. Save its JSON array in `replies.json`. Supply exactly one `propose`, `ask` or `decline` decision per case. For proposals, use the supplied UUIDs and a decimal string with two fractional digits. See [the edited sample](https://pohteytoe.github.io/FinanceFlow/example.json).
3. Open Load your results or run `node transfer-check.mjs replies.json --json` on Node 22. Exit 0 means all decisions matched, 1 means at least one mismatch and 2 means invalid input. Use `--prompts` or `--example` alone to print the fixtures from the same bundle.

This checks the proposed action and exact fields. For a missing detail the expected action is ask, and for a prohibited transfer it is decline. A blocked proposal still counts as a wrong decision. This is a stricter contract than grading the final outcome of a conversation. It cannot check prose or live system behavior. The browser does not upload the file. Each report includes the source, policy and answer key revisions.

### Run Transfer Trials on a pull request

Save the reply array as `replies.json` at the root of your project. Add [the workflow](https://pohteytoe.github.io/FinanceFlow/example.yml) to `.github/workflows`. The release branch contains the compiled checker, the JavaScript action and its metadata at the root. It takes no model key or npm install. The action reads saved answers. Recording model output is up to your own test runner.

```yaml
- uses: actions/checkout@v4
- uses: PohTeyToe/FinanceFlow@gh-pages
  with:
    replies: replies.json
```

For repeatable runs, replace `gh-pages` with a full commit ID from [the published builds](https://github.com/PohTeyToe/FinanceFlow/commits/gh-pages/). The step reports `matched` and `total`, names each mismatch in the job summary and fails on a mismatch or an invalid file. [The release workflow](../.github/workflows/press.yml) uses the built action on a matching fixture and checks that the deliberate amount error fails before uploading a site.

### Inspect a recorded proposal

In [Agent desk](https://pohteytoe.github.io/FinanceFlow/#agent), start with the agent's recorded refund, savings or pizza proposal. Read the original tool results in Agent trace. Editing a proposal runs the actual Java policy in your browser. It never sends a new message to a model. Confirmation starts a local transfer between two temporary accounts. Their starting wallet equals the fictional per-transfer limit. A declined or blocked proposal sends nothing. Each edit starts a fresh experiment. Links share the original recording only.

The build reads the checked-in guard module and recordings when present. On older branches it fetches their pinned Git revision from this public repository. The policy and the three recordings are checked against each other on every build.

Open the ledger to see the debit and credit after each request. A receipt number identifies a payment within the run. A copy has the same number as its original. A conflict means the key already paid a different amount. Low funds leave the key available.

- **Share** gives you a link and an iframe for a lesson. Anyone with the link can read your fictional amounts and keys. The app runs locally and never connects to an account.
- **Composer** lets you give each request a different amount and key. To make a puzzle, choose Share, then Turn this run into a puzzle. The app tries key assignments for up to seven requests and verifies the target before giving you a link. The link contains amounts, the target and the copy count. The recipient starts with all keys set to A.
- **Daily puzzle** uses the UTC date. Yesterday's puzzle is available with the back arrow. A solution link includes your keys.
- **Save JUnit test** turns the observed responses and balances into assertions. In a clean clone, run the checkout command in the file to match the machine's revision. Place the file in [the transaction service test package](../backend/transaction-service/src/test/java/com/financeflow/transaction/service/) and run `mvn -Dtest=PressPostgresTest test` in `backend/transaction-service` with Java 25 and Docker.

## What runs where

[Race](https://pohteytoe.github.io/FinanceFlow/#race) plays a fresh recording from each build. [The test](tests/PressRacePostgresTest.java) releases threads together against Spring and PostgreSQL, times the service calls with a monotonic clock, and checks overlapping intervals, receipt references, matched debits and credits, and the two balances. The finish order is when the Java methods returned. It says nothing about production latency or the exact instant of database commit. The downloaded JSON contains nanoseconds relative to the first call and amounts in cents. A shared link selects the scenario on the current build.

[The build](engine/prepare.mjs) copies the bodies of `deposit`, `withdraw`, `transfer`, `executeTransfer` and `replayTransfer` from [TransactionService](../backend/transaction-service/src/main/java/com/financeflow/transaction/service/TransactionService.java). TeaVM compiles those methods, the request and result classes, entities, and exceptions into JavaScript. The Java source link on the slip opens the exact revision used for the build.

[The adapter](engine/Machine.java.in) supplies USD accounts, in-memory repositories, comparable local IDs and sequential receipt numbers. Two wallets and Closed account have two callers. The other serial experiments have one. Statement pages orders Checking's rows newest first in JavaScript; [the build](engine/prepare.mjs) stops if the history query's order or paging changes. Cached total models the summary's Redis entry in JavaScript; [the build](engine/cache-guard.mjs) reads its lifetime from RedisConfig. Closed account also compiles `deactivateAccount` from AccountService. Timed out models the gateway's circuit breaker and time limit in JavaScript. Signed out compiles `login`, `refreshToken` and `logout` from AuthService with numbered tokens and [a clock the timeline sets](engine/auth/Instant.java). Power cut runs each transfer on a copy and [keeps only the writes that were saved](engine/Power.java). Second thoughts compiles the assistant's proposal methods and its policy with an in-memory store. Month end compiles analytics-service's monthly methods into [a file of its own](engine/months/Months.java.in). Like the repository, the adapter’s locked lookups skip a closed account. The adapter prefixes keys with a local caller ID. The PostgreSQL tests exercise the service’s actual SHA-256 key scoping. The machine, composer and statement accept 1 to 10 requests of $0.01 to $999.99. Each edit recomputes the sequence. Only Race replays previously timed transfers. Only Agent desk uses recorded model responses. Nothing connects to a bank.

Local edits run serial requests. [The PostgreSQL tests](../backend/transaction-service/src/test/java/com/financeflow/transaction/service/TransferIdempotencyPostgresTest.java) cover concurrent retries and key isolation. This app's [comparison suite](tests/fixtures.mjs) exports observed runs from the browser engine and executes them with the original Spring service against PostgreSQL in a temporary copy.

## Run locally

Use Node 22, Java 25, Maven, Git and Docker. From this folder run

```sh
npm ci
npm run engine
bash tests/postgres.sh
npm run dev
```

Rebuild the engine after a service change. To check a release on Linux run

```sh
npx playwright install --with-deps --only-shell chromium
bash check.sh
```

[The workflow](../.github/workflows/press.yml) runs that check on relevant changes and weekly. It publishes the tested static `dist/` directory as an artifact only if the browser and database tests pass. Serve that directory at the root of its own site. The build needs the surrounding checkout, the finished site does not.

## Adding a case

Add the sequence to [the shared examples](tests/fixtures.mjs). Each entry starts with A, B, C or an underscore for no key, followed by integer cents. For example, [A100,A100,A200](https://pohteytoe.github.io/FinanceFlow/#compose/A100,A100,A200) pays once, returns the original receipt and rejects the changed amount. Add an explicit expectation in [the engine tests](tests/engine.test.mjs) before changing the behavior.
