# When a deposit, withdrawal or transfer gets no answer

For one signed-in person and one nonblank `Idempotency-Key`, the first receipt or
refusal is final, with **no expiry**, even across restarts. Checking a key returns
that decision or, if the original never arrived, records a cancellation so that
a late request cannot move money.

## In the app

Before sending money, the browser saves the person, key, action, account IDs and
amount. A slow answer keeps the request visible on every signed-in page. If the
reply goes missing, the app checks the key with the bank. A receipt confirms that
the money moved. A recorded refusal confirms that it did not. The app refreshes
balances on a decision, immediately in a visible tab or when a hidden tab returns.
A balance change alone cannot answer the question.

If the gateway refuses the original request with a 401, the bank never saw it.
The app renews the sign-in and retries once with the same key and body. If renewal
fails, it keeps the form in this tab for another try. A 401 while **checking** a
missing answer says nothing about the original. The saved key stays open.

If the bank is unreachable, the app keeps the request and checks again when the
connection or tab returns, on reload, or when the same person signs back in.
If sign-in verification is temporarily unavailable on reload, the app keeps the
page address and shows any open amount for this session while hiding balances.
**Check now** asks for the decision. It never sends money. New payments wait for
the open one to be settled. Tabs share a lock for sending and checking. A decision
invalidates forms prepared before it, including a click queued in another tab.
Signing out withdraws a payment that still waits for another tab, as long as
it was confirmed in the same tab.

The saved request stays in this browser until the bank answers. Other devices
and browsers, or a browser whose data was cleared, do not have that key. Check
the account history before starting a new payment there. Signing out hides the
person’s data and notices across tabs while keeping any unresolved request for
their next sign-in. If part of the saved data is unreadable, the app preserves
the raw text separately, checks any usable requests and asks the person to check
recent transactions before proceeding. If the browser cannot save the request,
the app sends nothing.

## API

Choose a fresh key for each new action and keep it with the request. Send it
in the `Idempotency-Key` header on `POST /api/transactions/deposit`, `/withdraw`
or `/transfer`. A missing or blank key on these endpoints starts a new action
on every call for compatibility with older clients.

The key covers all three actions. Repeating a valid request with the same key,
action, account, destination and amount returns the original receipt or refusal.
The amount 5 matches 5.00. Editing the note or category leaves the original
details unchanged. A different action, account, destination or amount returns
409 and moves no money. Other people can use the same key independently.

To resolve an uncertain outcome, send the original key and money fields to
`POST /api/transactions/settle`. The key is required. For example, after a
withdrawal with key `lunch-42`, send the following request.

```http
POST /api/transactions/settle
Authorization: Bearer <access token>
Idempotency-Key: lunch-42
Content-Type: application/json

{"action":"withdraw","accountId":"11111111-1111-1111-1111-111111111111","amount":12.50}
```

Use `deposit`, `withdraw` or `transfer` as the action. For a transfer include
`toAccountId` and use either `fromAccountId` or `accountId` for the source.

- A 201 returns the original receipt, including the balance at the time of payment.
- A 400 or 404 with `"outcome":"REFUSED"` returns the recorded refusal. If the
  check got there first, the bank records “Cancelled before it was made” (400).
  A later original receives the same refusal. Checking twice is safe.
- Authentication and field validation happen before the bank accepts a key.
  An unmarked error, a failed sign-in refresh or a timeout cannot establish what
  happened. Recover access if necessary and repeat the check with the same key.

## How the bank remembers

Every keyed action and check takes the same PostgreSQL transaction lock on the
person’s key before looking up the decision. A check waits for an in-flight
transaction to commit or roll back. The service locks account rows in ID order.
The deposit, withdrawal or outgoing transfer row carries the key. The receipt,
balances and both transfer entries commit together. Existing transfer keys work.

A refusal goes into `money_refusals` with its original status, message and time.
It never appears on a statement. The table grows by one row per distinct
refused or cancelled key. Replays add nothing. The gateway rate limit covers
authentication only. There is currently no rate limit on the transaction route.
There is no safe age for deleting rows while keys are honoured indefinitely.
Remove them only when the corresponding identity can never submit or retry
a request again, for example when resetting the entire demo database.

## Deploying the transaction service

Use the [Recreate deployment](../k8s/transaction-service/deployment.yaml), or on
ECS the [stop-first limits](../terraform/modules/ecs/main.tf), and
allow a short outage. Drain and stop every old instance before accepting
requests on new ones. Old instances ignore deposit and withdrawal keys, so
a mixed rollout could cancel a request on one instance after another instance
already moved the money. Upgrade clients after the service.

By default each instance runs [the schema](../backend/transaction-service/src/main/resources/schema.sql)
at startup. A transaction lock serializes concurrent initializers on PostgreSQL.
If the application role lacks CREATE on the schema, have the owner apply that
script first and grant the service SELECT and INSERT on `money_refusals` in
addition to its existing ledger and account permissions. Set
`SPRING_SQL_INIT_MODE=never` on every transaction service instance to skip the
script. PostgreSQL checks CREATE permission even when the table already exists.
Keep schema validation enabled.

## Browser checks

The [payment browser job](../.github/workflows/payments.yml) runs on pull requests.
It applies the schema as its owner and starts the transaction service with
initialization disabled and a database role that cannot create tables.

Run [the payment scenarios](../scripts/payments.spec.cjs) with Playwright Test
and Chromium against a fresh, disposable stack at `http://localhost:3000`.
Set `JWT_EXPIRATION=25000` on the disposable auth service to include the
expiry cases. The suite creates fictional users and accounts, drops replies
after the bank commits, and checks receipts, balances and ledger entries through
the gateway.
From a directory containing a copy of the script and `@playwright/test`, run
`npx playwright test payments.spec.cjs --workers=1`. Screenshots go in `pictures/`.
