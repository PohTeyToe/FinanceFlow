# The Retry Machine

[Run the press](https://pohteytoe.github.io/FinanceFlow/) · [Solve today's puzzle](https://pohteytoe.github.io/FinanceFlow/#daily) · [Write your own requests](https://pohteytoe.github.io/FinanceFlow/#compose) · [Test your own API](https://pohteytoe.github.io/FinanceFlow/#tester)

A payment succeeds and the reply gets lost. What should the app do next?

The machine starts with a fictional $500 wallet. Send the same $60 request six times with its retry key and the till gets $60. Pull the blue key out of the machine and it sends them again: the till gets $360. Drag along the belt to run the payments back and forth, or tap a segment under the machine to stop there. Pull the plug to cut the power halfway through a payment.

The things on the shelf open the experiments below. Each one asks its question first. Take a guess, or tap **Just show me**, and the run that settles it opens, with your amount where it can. The thing stands next to its experiment and leads back to the machine. **Change it yourself** holds the settings of the bigger ones. **How it works** on every slip holds the method, the limits, the Java source and **Save JUnit test**.

## Take a run with you

A link to a run opens that run. A link without one, such as [#power](https://pohteytoe.github.io/FinanceFlow/#power), asks the question, so whoever opens it guesses first. **Share** offers both. [The questions](src/questions.js) name the run that settles each one, and [a test](tests/questions.test.mjs) reads the right answer from that run, so a change in the Java code can’t leave a wrong one behind.

### Can the AI get a lie past the bank?

Open [Fib](https://pohteytoe.github.io/FinanceFlow/#fib). Jo asks FinanceFlow's assistant what they spent this week, and you're the AI. The Cafe cost $60. Say $16, show the Cafe's real receipt, and Jo reads $16.

Tap a payment to choose what the AI looked up. Write up to three lines, each with an amount, a place and a receipt. Jo's phone shows what FinanceFlow lets through, and marks each line true or not true, which the real app can't do. Four examples start you off:

- **Wrong number** is the run above. [`check`](../backend/assistant-service/src/main/java/com/financeflow/assistant/guard/CitationChecker.java) keeps a receipt if the AI looked that payment up. It never compares the amount, or asks whether the receipt fits the sentence.
- **Made-up receipt** is taken out and replaced with "[citation removed]". The AI looked up payments and now shows none of their receipts, so [`chat`](../backend/assistant-service/src/main/java/com/financeflow/assistant/chat/AssistantService.java) sends the answer back. It does that once. A second answer with the same problem goes to Jo without the made-up receipt.
- **One real receipt** covers the whole answer. A second line can say anything without one.
- **Never looked** looks nothing up, so no receipt is expected and nothing is sent back.

FinanceFlow has no screen for its assistant yet. A receipt stands for the payment's ID, which the assistant writes into its answer. Only lookups that return payments ask for one. The assistant can also look up a spending total or the accounts, and then no receipt is needed. Fib leaves those out. The reply carries notes on what was sent back or taken out. A wrong number leaves no warning in them if the AI looked its receipt up. The assistant's instructions tell it to look things up and never guess. That's a request to the model. No code checks it here, and no model runs here either.

The browser runs the Java check, the one second try and the notes. [The build](engine/fib.mjs) takes them out of the assistant's source and stops if the check moves, the second try gets tools, or a lookup, the list of known IDs or the reply changes. That catches the likely changes, not every possible one.

Share the run by link or iframe, or **Save JUnit test** for assistant-service. The test pays the Cafe, the bookshop and the taxi through transaction-service in its own process. A scripted model finds them with the assistant's own search tool, then says your lines through the real chat endpoint. The test checks what the search returned, how often the model was asked, the answer, the receipts, each note, and against PostgreSQL which lines are true. Place the file in `backend/assistant-service/src/test/java/com/financeflow/assistant/chat/`. With Java 25 and Docker, run this in `backend`:

```sh
mvn -pl transaction-service -DskipTests package
mvn -pl assistant-service -Dtest=PressFibPostgresTest test
```

### Can two payments get stuck?

Open [Locks](https://pohteytoe.github.io/FinanceFlow/#locks). Jo pays Sam $60 while Sam pays Jo $40. Each payment locks one account, locks the other, then moves the money and saves. You decide whose payment takes the next step. Tap an earlier step to go back and try something else. Three examples start you off:

- **Taking turns** is FinanceFlow today. [`transfer`](../backend/transaction-service/src/main/java/com/financeflow/transaction/service/TransactionService.java) locks the account with the lower ID first, whichever way the money goes. Both payments go for Jo's account, so the second one waits in line. There are 6 orders the steps can go in, and none get stuck.
- **Stuck** is FinanceFlow until December 14, 2026. Each payment locked its own account first. If both do that before either gets its second lock, each holds what the other one needs. After a second PostgreSQL cancels one of them, that person gets an error and the other payment goes on. It happens in 4 of 8 orders. [Issue #9](https://github.com/PohTeyToe/FinanceFlow/issues/9) fixed it.
- **No locks** is something FinanceFlow never does. Both payments work out new balances from the ones they read earlier, so 18 of 20 orders go wrong: a payment disappears, $40 goes missing, or $60 comes out of nowhere. Both people still get a receipt.

Tap the count to see every order. Your browser ran all of them and marks the ones that go wrong. They’re orders, not odds. Tap one to open it. Change either amount or how the payments lock under **Change it yourself**.

The browser stops the Java transfer before each lock and before it moves the money. For the old order it takes both locks in that order before the transfer asks for them, and for no locks it reads each balance without one. A step takes longer than the second PostgreSQL waits before it looks for a deadlock, so the payment that closes the circle is the one it cancels. When both start waiting within that second, it can be the other one. [The build](engine/locks.mjs) stops if FinanceFlow changes its lock order, its isolation level or a lock timeout, or starts retrying or explaining a cancelled payment. That catches the likely changes, not every possible one.

Share the run by link or iframe, or **Save JUnit test** for transaction-service. Each payment runs through the real service on its own thread and PostgreSQL connection and stops at the same steps. After each one the test checks both saved balances, which payment has each account locked, what each payment read and the ledger count. A waiting payment really waits in PostgreSQL, and the test goes on once PostgreSQL has logged that it looked for a deadlock and found none. So the payment that closes the circle is the one that finds it. The test can’t stop at the deadlock itself, only after PostgreSQL has ended it. The release suite replays every order. Place the file in [the transaction service test package](../backend/transaction-service/src/test/java/com/financeflow/transaction/service/) and run `mvn -Dtest=PressLocksPostgresTest test` in `backend/transaction-service` with Java 25 and Docker.

### Does my own payment API pay twice?

Open [Tester](https://pohteytoe.github.io/FinanceFlow/#tester). The usual retry test sends a payment, waits for the receipt and sends it again with the same key. A bank can pass that and still pay twice. Three checks look closer:

- **The same key again** is the usual test.
- **Five at once** sends one key five times together, then once more.
- **A used key, another amount** asks for $61 with a key that paid $60. On your API it asks for twice the amount, then asks for the same with a new key. If that doesn't work either, the key wasn't the reason for the no.

Each check says what happened and what would fix it. Four banks start you off. **FinanceFlow** passes all three. **Looks first** searches for the key and then pays, so five at once all pay. **Trusts the key** never compares the request, so it says yes to $61 and doesn't pay it. **Never looks** pays every time. Build other banks from four parts under **Change it yourself**. A missing spare part doesn't show. With only the database's rule gone, a bank still passes, because the checks see what a customer sees.

The browser runs the Java `transfer` for each tap and leaves out the same parts as [Parts](#how-many-parts-must-break-before-i-pay-twice), at the same worst timing. Without the comparison, the bank answers as if the first request had come again.

**Test your own API** writes the settings and gives you [the checker](https://pohteytoe.github.io/FinanceFlow/retry-check.mjs), one file for Node 22 without packages. This page never contacts your API. Use a test account with enough money that nobody else is using.

```sh
TOKEN=… node retry-check.mjs retry-check.json
```

```json
{
  "url": "http://localhost:8080/api/transactions/transfer",
  "headers": { "Authorization": "Bearer ${TOKEN}" },
  "key": "Idempotency-Key",
  "body": { "fromAccountId": "yours", "toAccountId": "another", "amount": 1 },
  "amount": "amount",
  "receipt": "id",
  "balance": { "url": "http://localhost:8080/api/accounts/yours", "at": "balance" }
}
```

- `amount` and `receipt` say where the amount is in the body and where the receipt number is in the answer. A dot goes one level in, such as `data.0.id`. A key that belongs in the body is `body.requestId`.
- `${TOKEN}` comes from your environment, so the file holds no secret. `method` is POST unless you say PUT or PATCH. `timeout` is 30 seconds.
- It says an API is fine only when the answers show it. A yes without a receipt, a redirect, a rate limit or a sign-in that ran out means it can't tell. Two receipts for one key count, whatever goes wrong after that.
- `balance` is optional. Without it the checker only compares receipt numbers and says that nobody counted the money. An API that puts a new number on every answer then looks as if it paid twice.
- With a balance it counts the money of each key before it uses the next. It waits until nothing has moved for `settle` seconds, 3 unless you change it, so a full run takes at least half a minute. A payment that leaves later than that doesn't show, or shows in the next check. The first two payments have to cost the same, fees included. If a key moves twice that or more, it paid again. Anything else that isn't one payment, such as a new fee, means it can't tell.
- It first sends two payments with two keys. If it can't tell those apart, it stops there. If two keys ever get the same receipt number, no receipt counts.
- In all it sends up to 44 requests to pay: 37, and one more for each key that gets "still working on it" (409) after the others are done.
- It refuses an address on another computer until you add `--test-server`, and never follows a redirect. Every request ends after the timeout.
- It exits 0 if all three checks are fine, 1 if one isn't and 2 if it can't tell. `--json` prints every answer's status and which receipts were the same. What your API wrote stays hidden, because it might repeat your sign-in. `--show-answers` shows it.
- On your API, five at once is a real race. It runs five rounds and one double payment is enough to fail. Passing makes a double payment unlikely, not impossible.

The result comes with a link that only says how each check went and whether the money was counted. Whoever opens it sees that it came from someone else and wasn't checked.

[The checker's rules](src/tester-rules.js) are the ones the page uses. [The release suite](tests/tester-postgres.mjs) runs the checker as its own process against the real controller, sign-in and PostgreSQL, with every mix of the four parts missing. It has to find what the page says, and the balances have to agree. [More tests](tests/retry-check.check.mjs) run the built file against small APIs with other faults, such as a second payment that leaves late, a fee that comes and goes or an answer that never ends.

### How many parts must break before I pay twice?

Open [Parts](https://pohteytoe.github.io/FinanceFlow/#parts). Jo taps Pay twice with one retry key. Three things in transaction-service keep that from paying twice. Take any of them out and see where the second tap ends:

- **Wait in line** is [`lockRequest`](../backend/transaction-service/src/main/java/com/financeflow/transaction/repository/TransactionRepository.java). Each request locks its key, so the second tap waits until the first one is saved.
- **Look for a receipt** is `findByIdempotencyKey`. If the key has paid, the bank returns a copy.
- **One payment per key** is the `UNIQUE` rule on `idempotency_key` in [the database](../backend/init-db.sql). PostgreSQL refuses a second row with the same key, and the whole payment is undone.

No single missing part makes Jo pay twice. Four examples start you off:

- **All three** is FinanceFlow. The second tap gets a copy.
- **One out** takes away the line. Both taps can look before there's a receipt, and then the bank starts a second payment. The database refuses it and Jo gets an error.
- **Two out** takes away the database's rule as well, and Jo pays twice.
- **Told no** takes away the search and pays $300. The second tap finds only $200 left, so Jo hears there isn't enough money for a payment that went through.

Tap the count to see all 16 ways: every mix of parts, with the taps at once and one after the other. At $60, Jo pays twice in 5 of them. Change the amount under **Change it yourself**.

The browser runs the Java `transfer` for each tap. Without the line it skips the lock, and without the search nothing is found. It can't run two at the same time, so it works out what they would see at the worst moment: without the line, both have looked for a receipt before either is saved. A second tap that looks a moment later finds the receipt and gets a copy, even without the line. Either tap can win, and the page calls the winner the first tap. All three parts go by the retry key, so without one none of them does anything. After an error FinanceFlow's app asks the bank what happened, and that uses the same search. With the search in, it gets the receipt. Without it, the bank answers that the payment was cancelled, although Jo paid. [The build](engine/parts.mjs) stops if one of the three changes, if their order changes, or if FinanceFlow starts to handle a refused row. That catches the likely changes, not every possible one.

Share the run by link or iframe, or **Save JUnit test** for transaction-service. It takes the same parts out of the real service: the lock is never requested, the search comes back empty, or the test drops the `UNIQUE` constraint from its own database and puts it back afterwards. Taps at once run on two threads. With the line, the test checks that the second one waits for the lock in PostgreSQL. Without it, it checks that both got past the search before either was saved. Then it compares both receipts field by field, the error PostgreSQL gave, what the bank says when the app asks about it, both balances and the ledger count. The release suite replays all 16 ways. Place the file in [the transaction service test package](../backend/transaction-service/src/test/java/com/financeflow/transaction/service/) and run `mvn -Dtest=PressPartsPostgresTest test` in `backend/transaction-service` with Java 25 and Docker.

### Which buttons can I press twice?

Open [Again](https://pohteytoe.github.io/FinanceFlow/#again). Jo opens a savings account with $100, gets no answer and taps again. Three things can have happened to the first tap, and Jo can't tell which: it never arrived, the bank did it and only the answer got lost, or it's still on its way. The same taps run once for each. A button is safe to press again only if all three end the way Jo wants.

Opening an account isn't. [`createAccount`](../backend/account-service/src/main/java/com/financeflow/account/service/AccountService.java) gets a name, a type and an opening deposit, and nothing that says two requests are the same one, so every tap that arrives opens another account. [The app](../frontend/src/pages/Accounts.tsx) says "Failed to create account", keeps the form open and doesn't load the list again. The opening deposit is written on the new account without a transaction behind it, so each one adds its $100. Tap up to four times, or pick another button:

- **Pay** sends the same retry key with every tap. Jo pays once, and later taps get a copy of the receipt. Take the key off and Jo can pay twice.
- **Sign up** and **Close account** can only happen once, because the bank allows one login per email and a closed account isn't found again. They're safe, but the last tap can hear "Email already registered" or "Account not found".
- **Rename** sets the same name again, so nothing changes.
- **Change of mind** renames to Rent and then to Trips. If Rent is still on its way it arrives last, and the account ends up as Rent although Jo heard that Trips was saved.

Switch on **Look at the accounts first** and Jo stops when the first tap already worked. That helps if only the answer got lost. A request that's still on its way isn't in the list yet, so Jo taps again and both arrive.

The browser runs the Java bodies of `createAccount`, `updateAccount`, `deactivateAccount` and `register`, and the transfer, one request at a time. A late tap arrives after the last one, as late as it can. [Parts](https://pohteytoe.github.io/FinanceFlow/#parts) has taps at the same moment. [The build](engine/again.mjs) stops if one of those methods stops being one transaction, a request starts to carry something that tells two apart, a unique rule on accounts or users changes, or the app handles a failed account request another way. That catches the likely changes, not every possible one.

Share the run by link or iframe, or **Save JUnit test**. It sends the same requests in the same order through the real controller to PostgreSQL with FinanceFlow's own tables, once for each thing that can have happened, and checks every answer and what Jo has after it. The file says which service it's for. For an account button, place it in `backend/account-service/src/test/java/com/financeflow/account/service/` and run `mvn -Dtest=PressAgainPostgresTest test` in `backend/account-service` with Java 25 and Docker. Sign-up goes in the same place under auth-service. A payment saves the test for transaction-service described [below](#inspect-a-recorded-proposal).

### What does a retry key protect?

Open [Compare retries](https://pohteytoe.github.io/FinanceFlow/#compare). Three separate wallets start at $500 each. Send the same $200 request twice. With key A each wallet moves once: the transfer and the withdrawal leave $300, and the deposit makes $700. The second answer is a copy of the first receipt. All three [endpoints](../backend/transaction-service/src/main/java/com/financeflow/transaction/controller/TransactionController.java) take a key, and [the app](../frontend/src/services/unansweredTransactions.ts) sends one with every payment.

Choose **Retry all three**. Nothing changes. Then switch the key off. Every try moves money again: the transfer and the withdrawal run out of funds, and the deposit keeps adding $200. Try more than $500 with key A. The bank refuses both debits once and gives the same no every time after that. Each edit replays one to five attempts from scratch. Share the comparison by link or iframe, or **Save JUnit test** for three separate PostgreSQL tests. Follow the [test instructions below](#inspect-a-recorded-proposal).

### Can I spend the balance on a receipt?

Open [Balance check](https://pohteytoe.github.io/FinanceFlow/#receipts). Compare retries leads there too. Start with $500, pay $60 and then $400. Retry the first payment. Its receipt still says $440, but the wallet has $40. **Try receipt balance** attempts a new purchase for $440. **Try wallet balance** spends the $40 instead. Switch to **Retry B** to copy the more recent receipt.

Each edit replays all four calls from scratch. Change either payment or the purchase, share the run by link or iframe, or **Save JUnit test** for Spring and PostgreSQL. The test checks the returned `balanceAfter` separately from the account balance after each successful call, including copies. See the [test instructions below](#inspect-a-recorded-proposal).

### Can a failed payment go through later?

Open [Two wallets](https://pohteytoe.github.io/FinanceFlow/#wallets). Jo tries to pay Sam $60 three times. Jo starts empty. Sam sends Jo $120 after the first try. Both use key A, but the bank keeps each person’s keys apart. The bank refuses Jo’s first try for low funds and saves that answer under Jo’s key. The money arrives, but the other two tries get the same no.

Move Sam’s transfer before the first try and Jo pays once, with copies for the other two. Move it back and switch off Jo’s key to see two payments go through. In FinanceFlow’s app, paying again after a no starts a new payment with a new key. [Money retries](../docs/money-retries.md) explains why a refusal is final. Edit both amounts, share the order by link or iframe, or **Save JUnit test** to check the same calls, receipts, saved refusals, ledger counts and balances on PostgreSQL. See the [test instructions below](#inspect-a-recorded-proposal).

### Can I still get a receipt from a closed account?

Open [Closed account](https://pohteytoe.github.io/FinanceFlow/#closed). Jo pays Sam $60 with key A and the reply is lost. Sam moves the $60 to Savings and closes Checking. Jo’s retry with key A still gets receipt #1. [The transfer](../backend/transaction-service/src/main/java/com/financeflow/transaction/service/TransactionService.java) checks the key before it looks up either account.

Switch the retry to key B or no key and it’s a new payment, so the closed account gets Account not found. Move it before Sam closes Checking and Jo pays twice. Leave a cent in Checking and [the close](../backend/account-service/src/main/java/com/financeflow/account/service/AccountService.java) is refused. Share the run by link or iframe, or **Save JUnit test** to replay the transfers on PostgreSQL. The test closes Checking with the same zero-balance rule, then checks every reply, ledger count and balance. See the [test instructions below](#inspect-a-recorded-proposal).

### Can the statement show whether I paid twice?

Open [Statement pages](https://pohteytoe.github.io/FinanceFlow/#pages). Checking starts at $500 with four earlier payments. Jo pays the Cafe $60 with key A and the reply is lost, so Jo reads the statement three rows at a time. The retry has no key and lands between page 1 and page 2. Page 2 repeats Books $40, and neither page shows the second Cafe payment. Jo paid twice, but the pages show the Cafe once.

[The history endpoint](../backend/transaction-service/src/main/java/com/financeflow/transaction/service/TransactionService.java) skips `page × size` rows, newest first. A row added above page 1 pushes every older row down one place. Switch the retry to key A and it returns receipt #5 without adding a row, so page 2 starts where page 1 ended. Move the retry before page 1 or after page 2, change the page size or the amount. FinanceFlow's [Transactions page](../frontend/src/pages/Transactions.tsx) asks for 10 rows; the experiment uses 2 to 4 so both pages fit.

The browser runs the Java transfers and pages their rows the same way. Share the run by link or iframe, or **Save JUnit test** to make the same transfers on PostgreSQL and call `listTransactions` at each read. The test checks the total and the receipt on every row, and that no two Checking rows share a `created_at`: the query orders by that time alone, so tied rows have no defined order. See the [test instructions below](#inspect-a-recorded-proposal).

### Can the Dashboard show whether I paid?

Open [Cached total](https://pohteytoe.github.io/FinanceFlow/#cache). It shows FinanceFlow's Dashboard before December 25, 2026, when Total Balance came from a saved summary. Jo has $500 in Checking and pays the Cafe $60 with key A at 1:00. The reply is lost. Jo loaded the Dashboard at 0:00 and reloads it at 1:30. Total Balance still says $500, so Jo retries without a key at 2:00 and pays twice. The Checking line under it already says $440.

The [old Dashboard](https://github.com/PohTeyToe/FinanceFlow/blob/bc0a194cc/frontend/src/pages/Dashboard.tsx) took Total Balance and Total Expenses from [`getAccountSummary`](../backend/analytics-service/src/main/java/com/financeflow/analytics/service/AnalyticsService.java), which Redis still caches per user. [RedisConfig](../backend/analytics-service/src/main/java/com/financeflow/analytics/config/RedisConfig.java) gives that entry 3 minutes, and no payment clears it. Move each look, the payment and the retry in 30-second steps. A look after the entry expires runs the summary again and shows the payment, so Jo doesn't retry. Switch the retry to key A for a copy of receipt #1, or choose **Always** to retry without checking. The old Transfer page sent no `Idempotency-Key` header at all.

Today the [Dashboard](../frontend/src/pages/Dashboard.tsx) adds up Total Balance from the live accounts. This month's income and expenses still come from the cached summary. If a reply goes missing, [the app](../frontend/src/services/unansweredTransactions.ts) asks the bank what happened to that key, and Jo can’t start another payment until the bank answers. Asking never pays. A form filled in after that gets a new key and pays again.

Each look is a full page reload. In the old app, the front end's own query cache could keep the old figures, Total Balance included, for 5 minutes ([`staleTime`](../frontend/src/App.tsx)), because a lost reply skipped the refetch that follows a successful transfer. Today's app loads them again as soon as the bank answers. The timeline moves in 30-second steps and the whole run happens inside one month, so Total Expenses counts both payments. A look at exactly 3:00 counts as after the entry expires. Redis can still return it for that last instant.

The browser runs the Java transfers and models the cache with the lifetime [the build](engine/cache-guard.mjs) reads from RedisConfig. The build accepts RedisConfig only as reviewed, apart from the summary's minutes, and stops if any code beyond the `@Cacheable` reads touches a cache, Redis or the summary's cache name. Share the run by link or iframe, or **Save JUnit test** for analytics-service. It writes the browser's transfer rows to PostgreSQL, calls the Dashboard's summary endpoint method in `AnalyticsController`, which reaches `getAccountSummary` through Spring's cache with the production RedisConfig on Redis, checks whether Redis already holds an entry before each look, and checks both totals and the TTL Redis reports. Before each cached look it sets the entry's TTL to the time the timeline leaves it, and checks the look doesn't refresh it. The test can't wait three minutes. It works out from the configured lifetime where each entry expires, refuses a run that disagrees, and deletes the entry at that point. Place the file in `backend/analytics-service/src/test/java/com/financeflow/analytics/service/` and run `mvn -Dtest=PressCachePostgresTest test` in `backend/analytics-service` with Java 25 and Docker. The release suite also replays every example's transfers in transaction-service.

### What if the power goes out halfway?

Open [Power cut](https://pohteytoe.github.io/FinanceFlow/#power). The bank is writing down Jo's $60 payment when the power goes. Tap a line to cut the power right after it, or the last line to keep it on. You can also drag the plug, or choose **Run it live** and pull it yourself. Jo gets no answer, so Jo tries again. You can cut the power three times.

A transfer writes four lines: Jo's statement, the Cafe's statement and both balances. [`transfer`](../backend/transaction-service/src/main/java/com/financeflow/transaction/service/TransactionService.java) runs as one database transaction, so none of them count until the commit saves them together. Four examples start you off:

- **Before the save** cuts the power with all four lines written. They're gone when it comes back, and Jo still has $500.
- **After the save** cuts it one line later. Jo paid and never heard. The retry key was saved along with the money, so trying again returns receipt #1.
- **No retry key** makes the same cut. Trying again pays a second time.
- **Line by line** shows a bank that saves each line on its own, which FinanceFlow never does. Both statements show the payment and Jo's balance drops, but the Cafe's never rises. Key A finds Jo's payment line, so every retry returns a receipt and the $60 stays missing.

The browser runs the Java transfer to its end, notes its writes in the order Hibernate sends them, and keeps the ones that were saved before the cut. The next try starts from those. [The build](engine/power.mjs) stops if `transfer` stops being one transaction, writes something else or in another order, locks the accounts in another order, or lets the database make its ids, and if `docker-compose.yml`, the database address or the schema changes how PostgreSQL saves. That catches the likely changes, not every possible one. Live runs are slowed down.

Share the run by link or iframe, or **Save JUnit test** for transaction-service. It sends each try through the real service. At the chosen line it checks what the open transaction sees and what everyone else sees, then kills a PostgreSQL process with `SIGKILL`. PostgreSQL drops every connection and recovers from its log. The test waits for that, fails if no crash happened, checks both balances and statements, and tries again. For **Line by line** it runs the same service with autocommit left on. The computer stays on, so the test can't show that a disk keeps its data through a real power failure. Place the file in [the transaction service test package](../backend/transaction-service/src/test/java/com/financeflow/transaction/service/) and run `mvn -Dtest=PressPowerPostgresTest test` in `backend/transaction-service` with Java 25 and Docker.

### Does "unavailable" mean I didn't pay?

Open [Timed out](https://pohteytoe.github.io/FinanceFlow/#gateway). Something slow holds the Cafe's account for 12.5 seconds, and Jo pays $60. After 10 seconds the gateway gives up and answers "Transaction service is temporarily unavailable". The payment goes through 2.5 seconds later. FinanceFlow's app sends a payment only once. With no answer, it asks the bank what happened, and Jo can tap **Check now** to ask again. Asking never moves money. The bank returns the receipt, or, if the payment never arrived, writes down a cancellation so a late one can't go through.

Every request passes FinanceFlow's gateway, and [its settings](../backend/api-gateway/src/main/resources/application.yml) cause both errors:

- It waits 10 seconds for transaction-service. After that it answers 503, but the transfer keeps running and pays when the account is free.
- Once it has at least 5 answers and half or more of the last 10 timed out, it shuts for 5 seconds and answers 503 at once. Then it lets 3 calls through to test the bank. Any call that times out meanwhile makes room for one more. The count covers every customer. In this run four other customers' slow payments help shut it, and that turns Jo's second tap away.

[The reply](../backend/api-gateway/src/main/java/com/financeflow/gateway/controller/FallbackController.java) is the same in both cases, so [the app](../frontend/src/services/unansweredTransactions.ts) treats neither as an answer. It asks once by itself, then waits until Jo taps Check now, comes back to the page or gets back online. The browser only plays the taps. Jo can't start another payment until the bank has answered. Choose what the app does when no answer comes:

- **Asks the bank** is today's app. Try **Never sent**: the gateway turns Jo's payment away, the bank cancels it, and Jo pays again under a new key.
- **Same key** sends the payment again on every tap, with one key, so a later tap gets a copy. FinanceFlow's first fix, from December 25, 2026, did this after an error.
- **No key** sends it again without one. FinanceFlow's app had no retry key before that. Choose **Paid twice** to see two identical errors and two payments.

Drag the time to see what the phone, the gateway and Checking show at that moment. Tap a row to follow one call. Change how long the account stays locked, how many other customers pay at 0:00, and when Jo taps. A tap in the same second as a time limit counts as after it.

The browser runs the Java transfers and models the gateway in JavaScript. [The build](engine/gateway.mjs) reads the limits and the messages from FinanceFlow's files. It stops if the app sends a payment twice, asks the bank at other times or accepts another answer, if the bank answers the question differently or without taking the payment's lock first, or if the breaker gains other settings, the transaction route changes in any profile, Java code starts configuring the breaker, or a payment stops waiting for a locked account. That catches the likely changes, not every possible one. [A test](tests/session-client.test.mjs) runs FinanceFlow's own payment code through each of today's examples and compares every request. [A comparison test](tests/PressBreakerTest.java) runs over 1,000 call sequences through the Resilience4j version and settings the gateway starts with, and checks every permission, state and count of answers.

Share the run by link or iframe, or **Save JUnit test** to replay it in real time. The test starts the packaged gateway in its own process with the Docker profile, runs transaction-service on PostgreSQL, and locks the Cafe's row from another connection. It checks when each reply arrives, its status and message, which calls reached transaction-service, which call each payment came from and when it landed, every field the app checks on a receipt, the breaker's state before each call, and both balances. After a cancellation it sends the original payment late and checks that the bank refuses it. Place the file in [the transaction service test package](../backend/transaction-service/src/test/java/com/financeflow/transaction/service/). With Java 25 and Docker, run this in `backend`:

```sh
mvn -pl api-gateway -DskipTests package
mvn -pl transaction-service -Dtest=PressGatewayPostgresTest test
```

### Can I take back a yes to the AI?

Open [Second thoughts](https://pohteytoe.github.io/FinanceFlow/#confirm). Fib and Agent desk lead there too. FinanceFlow's assistant can't move money. It makes an offer, and a person says yes or no. Jo says yes to paying the Cafe $60, the bank's answer gets lost, and a minute later Jo says no. FinanceFlow turns the no away. The Cafe already has the money.

Say yes or no yourself. Pick whether the next yes is answered, loses its answer or never arrives, then ask for another offer, wait or add money. Tap a step to go back and try something else. Four examples start you off:

- **Too late** is the run above. [`confirm`](../backend/assistant-service/src/main/java/com/financeflow/assistant/proposal/ProposalConfirmationService.java) marks the offer Sent before it calls the bank. From then on only the bank's answer can finish it.
- **Yes again** sends the same offer under the same retry key, so the bank returns a copy and Jo pays once.
- **Two offers** asks the assistant again after the lost answer. The new offer has its own key, so a yes to it pays the Cafe a second time.
- **Money later** starts with $40. The bank refuses the yes, and that no is final. $100 arrives, but another yes to the same offer isn't sent. Jo asks the assistant again and says yes to the new offer.

FinanceFlow has no screen for this yet, so the buttons stand in for its confirm and reject endpoints. No model runs. The replay makes the same offer each time, and each tap takes a minute, longer than the 30 seconds the assistant waits for the bank. Two taps never overlap. FinanceFlow writes Expired when someone answers a late offer. The card shows it as soon as the time is up. The replies are FinanceFlow's own words, except that a refusal names Jo's account by its number instead of its long ID. Lose a refusal's answer and the offer stays Sent. Another yes then gets the same no from the bank, even if Jo has the money by now.

The browser runs the Java `propose`, `confirm` and `reject` bodies, the transfer policy and the transfers. It keeps the offers in memory. [The build](engine/offers.mjs) compares that store's conditions with the SQL in [ProposalStore](../backend/assistant-service/src/main/java/com/financeflow/assistant/proposal/ProposalStore.java), reads the time limits from the assistant's settings and stops if they no longer fit.

Share the run by link or iframe, or **Save JUnit test** for assistant-service. A scripted model makes each offer through the real chat endpoint and tool. Every yes and no goes through the confirm and reject endpoints. transaction-service runs in its own process, both share one PostgreSQL with the production schema, and WireMock holds a reply past the read timeout or cuts the line. WireMock also answers for account-service. The test checks each status and message, every offer's stored state, which calls reached the line and under which key, the receipts and both balances. It moves the assistant's clock, so it doesn't wait for an offer to run out. Place the file in `backend/assistant-service/src/test/java/com/financeflow/assistant/proposal/`. With Java 25 and Docker, run this in `backend`:

```sh
mvn -pl transaction-service -DskipTests package
mvn -pl assistant-service -Dtest=PressConfirmPostgresTest test
```

### Can a lost reply sign me out?

Open [Signed out](https://pohteytoe.github.io/FinanceFlow/#session). Again leads there too. Jo signs in on the laptop at 9:00 and pays the Cafe $60 at 10:15. The access token ran out at 10:00, so the app trades refresh token #1 for a new pair first, and that reply is lost. The payment was never sent. The app keeps Jo's form and says it couldn't renew the sign-in. #1 is used up, so when Jo opens the Dashboard the refresh is refused and Jo lands on the sign-in page.

[`refreshToken`](../backend/auth-service/src/main/java/com/financeflow/auth/service/AuthService.java) has no retry key. It deletes #1 as it hands out #2, so a second try with #1 is refused. Write up to six steps for the laptop and the phone in quarter hours, choose which refresh replies get lost, and tap a step to see who holds which token. Four examples start you off:

- **Lost reply** is the run above.
- **Two devices** signs in on both. auth-service keeps one refresh token per person, so each sign-in ends the other device's session once its access token runs out.
- **Lost phone** signs out on the laptop. The phone keeps paying until its access token runs out, up to an hour later. After that a payment only gets the renewal message. Services check an access token's signature, type and expiry, and none of them asks whether Jo signed out.
- **Old app** opens the Dashboard in an app left open past the hour, the way FinanceFlow worked before. The Dashboard asks for the accounts, the summary and the latest transactions together. All three came back 401, and the app offered the same refresh token three times. One won, the others failed and Jo was signed out. Choose **Today** and [the app](../frontend/src/services/api.ts) shares one refresh.

Today sending a payment never signs Jo out, even when the refresh is refused. A reload that hears nothing keeps its tokens and says "We can't verify your sign-in right now." Before, it showed the sign-in page.

The browser runs the Java `login`, `refreshToken` and `logout` bodies. [The build](engine/auth.mjs) reads both token lifetimes from auth-service's `application.yml` and stops if a method stops being one transaction, the two token queries change, or another service's token checks mention refresh tokens or depend on anything beyond its JWT classes. That catches the likely changes, not every possible one. [A test](tests/session-client.test.mjs) runs FinanceFlow's own front-end services through every example of today's app and compares the requests, both stored tokens, the payments, their keys and the sign-in redirects. The old app's code is gone, so its runs are only checked against auth-service. They answer overlapping refreshes together. In a real browser the first refresh could finish before the second request came back, and then nobody was signed out. A refresh that lost the race inside auth-service could also get a 500, and the app only signed out on a 401.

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

[Open the statement](https://pohteytoe.github.io/FinanceFlow/#spending) or choose **Shopping** in Composer to bring your own requests. In the example, $460 leaves Checking. You spent $60 at the Cafe and moved $400 into your own Savings. Change the first recipient to Cafe. Checking still has $40, but now you spent $460.

Edit amounts and keys, or add a request to retry the last one. A copy, a conflicting key or a failed payment leaves all three balances alone. Share the exact statement by link or iframe. Each edit runs the Java transfers in memory. The browser counts the Cafe balance as spending because it is the only outside account.

**Save JUnit test** replays the transfers against Spring and PostgreSQL, checks each receipt and balance, then runs the [monthly analytics query](../backend/analytics-service/src/main/java/com/financeflow/analytics/repository/TransactionRepository.java) from the same revision on those rows. It checks spending and verifies that moving your own money creates no income. Follow the [test instructions below](#inspect-a-recorded-proposal).

### What can you change on a retry?

Open [Edit a retry](https://pohteytoe.github.io/FinanceFlow/#retry) or choose **Edit** on the shelf for any amount the wallet can pay. The first request pays the Cafe from Checking with key A. Change Lunch to Dinner and read the returned note. Try one cent more, switch recipients or pay from Savings. Then try key B.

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

Open the ledger to see the debit and credit after each request. A receipt number identifies a payment within the run. A copy has the same number as its original. A conflict means the key already belongs to a different payment. Low funds under a key is final, so later tries with that key say Still no.

- **Share** gives you a link and an iframe for a lesson. Anyone with the link can read your fictional amounts and keys. The app runs locally and never connects to an account.
- **Composer** lets you give each request a different amount and key. To make a puzzle, choose Share, then Turn this run into a puzzle. The app tries key assignments for up to seven requests and verifies the target before giving you a link. The link contains amounts, the target and the copy count. The recipient starts with all keys set to A.
- **Daily puzzle** uses the UTC date. Yesterday's puzzle is available with the back arrow. A solution link includes your keys.
- **Save JUnit test** turns the observed responses and balances into assertions. In a clean clone, run the checkout command in the file to match the machine's revision. Place the file in [the transaction service test package](../backend/transaction-service/src/test/java/com/financeflow/transaction/service/) and run `mvn -Dtest=PressPostgresTest test` in `backend/transaction-service` with Java 25 and Docker.

## What runs where

[Race](https://pohteytoe.github.io/FinanceFlow/#race) plays a fresh recording from each build. [The test](tests/PressRacePostgresTest.java) releases threads together against Spring and PostgreSQL, times the service calls with a monotonic clock, and checks overlapping intervals, receipt references, matched debits and credits, and the two balances. The finish order is when the Java methods returned. It says nothing about production latency or the exact instant of database commit. The downloaded JSON contains nanoseconds relative to the first call and amounts in cents. A shared link selects the scenario on the current build.

[The build](engine/prepare.mjs) copies `deposit`, `withdraw`, `transfer`, `settle` and everything they call from [TransactionService](../backend/transaction-service/src/main/java/com/financeflow/transaction/service/TransactionService.java). TeaVM compiles those methods, the request and result classes, entities, and exceptions into JavaScript. The Java link behind How it works opens the exact revision used for the build.

[The adapter](engine/Machine.java.in) supplies USD accounts, in-memory repositories, saved refusals, comparable local IDs and sequential receipt numbers. Two wallets, Closed account and Locks have two callers. The other experiments have one. Statement pages orders Checking's rows newest first in JavaScript; [the build](engine/prepare.mjs) stops if the history query's order or paging changes. Cached total models the summary's Redis entry in JavaScript; [the build](engine/cache-guard.mjs) reads its lifetime from RedisConfig. Closed account also compiles `deactivateAccount` from AccountService. Timed out models the gateway's circuit breaker and time limit in JavaScript. Again compiles account-service's [AccountService methods](engine/again/Desk.java.in) and `register` from AuthService with in-memory tables. Signed out compiles `login`, `refreshToken` and `logout` from AuthService with numbered tokens and [a clock the timeline sets](engine/auth/Instant.java). Power cut runs each transfer on a copy and [keeps only the writes that were saved](engine/Power.java). Locks [runs a transfer again from its start](engine/Crossing.java) for each step, with what it had already read, up to the next step. Second thoughts compiles the assistant's proposal methods and its policy with an in-memory store. Fib compiles the assistant's receipt check with [IDs of its own](engine/UUID.java). Month end compiles analytics-service's monthly methods into [a file of its own](engine/months/Months.java.in). Like the repository, the adapter’s locked lookups skip a closed account. The adapter prefixes keys with a local caller ID. The PostgreSQL tests exercise the service’s actual SHA-256 key scoping. The machine, composer and statement accept 1 to 10 requests of $0.01 to $999.99. Each edit recomputes the sequence. Only Race replays previously timed transfers. Only Agent desk uses recorded model responses. Nothing connects to a bank.

Local edits run one request at a time, except in Locks, where two payments take turns step by step. [The PostgreSQL tests](../backend/transaction-service/src/test/java/com/financeflow/transaction/service/TransferIdempotencyPostgresTest.java) cover concurrent retries and key isolation. This app's [comparison suite](tests/fixtures.mjs) exports observed runs from the browser engine and executes them with the original Spring service against PostgreSQL in a temporary copy.

## Run locally

Use Node 22, Java 25, Maven, Git and Docker. From this folder run

```sh
npm ci
npm run engine
bash tests/postgres.sh
npm run dev
```

Rebuild the engine after a service change. After a change to `src/things.js`, `src/kit.js` or `src/model.js`, run `npm run pictures` to redraw the shelf pictures and the link preview in `public/`, and commit them. To check a release on Linux run

```sh
npx playwright install --with-deps --only-shell chromium
bash check.sh
```

[The workflow](../.github/workflows/press.yml) runs that check on relevant changes and weekly. It publishes the tested static `dist/` directory as an artifact only if the browser and database tests pass. Serve that directory at the root of its own site. The build needs the surrounding checkout, the finished site does not.

## Adding a case

Add the sequence to [the shared examples](tests/fixtures.mjs). Each entry starts with A, B, C or an underscore for no key, followed by integer cents. For example, [A100,A100,A200](https://pohteytoe.github.io/FinanceFlow/#compose/A100,A100,A200) pays once, returns the original receipt and rejects the changed amount. Add an explicit expectation in [the engine tests](tests/engine.test.mjs) before changing the behavior.
