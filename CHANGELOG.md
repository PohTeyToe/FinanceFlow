# Changelog

## Unreleased

- The three payments on the bank app's first page are now a dinner, a taxi and the rent, each with its own amount and its own sky, and the third one waits in fog out on the water. The AI's note arrives on the $12 refund it came with. The headline says why the bank agrees or not, and the last words of each round stay for two seconds. On phones that scene leaves the harbour in view, and the form for another amount shows whole account names. A payment that isn't sent because another one came first says just that, and the balances are read again whenever any payment has ended (#112). The bank lists a person's accounts oldest first. Before, a payment could swap them.

- The bank app opens on the question a hanging payment raises: did the money go? A tug carries $40 across the harbour, and nobody on your side knows until the reply is home. However often you press Send, it is one payment with one key, in the sample and with a real gateway. A second scene asks what happens if an AI sends it and lets the bank's own `TransferPolicy` decide about a $900 payment from a note. The 90 days of balances moved behind **All accounts** and the piers. A second tab that settles the same payment again no longer clears the receipt in the first one. A form that was open while another payment ended never pays, a press is written down before anything is sent, and a missing answer is never called “no money moved” (#109).

- The harbour plays 90 days of balances once. The standalone demo can now show a late $40 reply and both account balances in one click (#107).

- The bank app now charts 90 days of balances in the harbour, follows payments across a lost reply, and has a separate standalone demo with made-up accounts (#99). financeflow-landing.vercel.app serves that demo instead of redirecting to the guard demo (`docs/landing-redirect.md`).

- Deposits, withdrawals and transfers keep the first receipt or refusal for each person and key without expiry. After a missing reply, the app checks with the bank across pages, sign-ins and tabs. Offline, the app checks on reconnect without sending money. A check that arrives first cancels the late payment (#97).
- The app retries an expired sign-in once with the same payment key. It keeps the form if renewal fails and shows the amount while an answer is missing. Signing out still works after renewal. It withdraws a payment that still waits for another tab as soon as sign-out starts. A recorded bank refusal ends an assistant proposal and explains why no money moved (#97).
- Signing up twice with the same email, even at once or with different capitalization, reports that it’s already registered. Names and phone numbers containing a null character get a normal validation error (#96, #97).

## [2.0.0] - 2026-12-14

### Added
- A Claude Code hook that says when an edit leaves the committed browser build of the transfer rules out of date, and deny rules for `.env` files (#93)
- [FinanceFlow transfer demo](guard-demo/README.md) with seven recorded assistant conversations and an interactive check that runs the bank's Java transfer policy in the browser (#16)
- The Transfer Trials checker now runs as a reusable GitHub Action on saved replies. The workflow tests both a matching submission and a changed amount (#43).
- Transfer Trials compares another agent's decisions with the independent transfer answer key and the Java policy in a browser or offline with Node (#40).
- The Retry Machine now replays real Spring calls against PostgreSQL and pairs overlapping transfer requests with their receipts (#37).
- The Retry Machine can now take a recorded assistant proposal through the Java policy, a person's decision and a retry in a fictional wallet (#36).
- Assistant service (port 8085, `/api/assistant/**`): a Spring AI chat endpoint whose model reads accounts, transactions and spending through the existing services with the caller's own token (#12)
- Transfer guardrails: the model can only propose a transfer; a code-only policy (limit, ownership, active destination, destination named by the person) decides, and only the person can confirm, once, within 5 minutes (#13)
- Citation check that drops any cited transaction id not returned by a tool in the same request
- `claude-cli` model back end that drives Spring AI's tool loop through the Claude Code CLI, alongside the Anthropic API back end
- Recorded run traces with a JSON schema (`docs/assistant/`), and the made-up `seed-v1` dataset with prompt-injection transactions (`make seed-v1`)
- PostgreSQL (Testcontainers) tests for concurrent transfers and idempotency keys; they run in `mvn test` and need Docker
- `backend/assistant-guard-web`: the service's `TransferPolicy` compiled to JavaScript with TeaVM 0.17.1 (`dist/`, package `@financeflow/transfer-guard`, `evaluate(inputs)`), so a browser runs the same rules; CI rebuilds it, checks the committed copy, and runs the Java test cases and every recorded transfer against it (#16)
- Assistant eval suite (`evals/`): 35 seed-v1 cases with a blind answer key, a runner against the live stack, a scorer that reports PASS/FAIL/UNVERIFIED and counts transfer attempts the guard blocked apart from clean refusals, and a CI job that re-scores committed runs. The tuned prompt scores 33 to 34/35 over three runs (baseline 27 to 28/35), or 31/35 on each run with the three scorer rules loosened after reading answers turned off (`score.py --strict`) (#14)
- Transfer load harness (`TransferLoadHarness`, run on demand) and measured before/after results in `docs/perf/transfer-load.md` (#15)

### Changed
- README says who found the bugs in the money code: AI agents, during the work and in review (#93)
- financeflow-landing.vercel.app now sends every visitor to the guard demo, because the React app's hosted services no longer start and nobody could sign in. How to undo it: `docs/landing-redirect.md` (#80)
- README reports the assistant eval scores, the tuning rounds and the scorer changes
- README covers the merged assistant service and TeaVM guard, counts 248 test methods, and links the Retry Machine's GitHub Pages build
- Java 17 → 25 (LTS) and Spring Boot 3.2 → 4.2 (Spring Framework 7.1, Spring Security 7.2, Hibernate 7.4, Jackson 3), Spring Cloud 2023.0 → 2026.0 (Gateway 5.1) (#11)
- springdoc 2.3 → 3.3, jjwt 0.12.3 → 0.13.0, MapStruct 1.5.5 → 1.6.3, Lombok 1.18.30 → 1.18.48, JaCoCo 0.8.11 → 0.8.16
- Gateway routes, CORS and default filters moved to `spring.cloud.gateway.server.webflux.*`
- Docker images build and run on Eclipse Temurin 25
- The transaction-service Postgres tests use Testcontainers 2.0 and the same `postgres:19-alpine` image as docker-compose
- docker-compose: PostgreSQL 15 → 19, Redis 7 → 8. The Postgres volume now mounts at `/var/lib/postgresql`; recreate local data with `docker compose down -v`
- CI runs on JDK 25 and Node 24 with current action versions, and `mvn verify` runs the tests and the coverage check in one step
- assistant-service is a normal `financeflow-parent` module: it builds and tests in the main backend CI job and its Docker image builds like the other services'

### Security
- No service has a default signing key any more. `docker compose up --build` makes a private one on the first start and keeps it, and a service without a key does not start (#82)
- docker-compose publishes every port on 127.0.0.1 only (#82)
- The signing key and the database password are no longer passed in the `claude-cli` process's environment. It still runs as the same user as the service (#82)
- The two signing keys this repository once published are refused, by docker compose and by every service at startup (#82)
- Every service refuses a token with no `type`. The allowance for tokens issued before the #28 fix is over (#44)

### Fixed
- An amount such as `1e999999999` no longer runs the assistant out of memory. The transfer policy and the tool refuse it at once, and account-service refuses an opening deposit over 1,000,000 (#82)
- Assistant failures answer 502 or 504 as documented, and a bad request 400. They used to come back as 401 (#82)
- Two sign-ins by one person in the same second no longer fail with a 500: their refresh tokens were identical (#82)
- Registration refuses an email over 120 bytes with a 400. Long ones used to fail with a 500, because the refresh token did not fit its column (#82)
- The auth service no longer shows database errors to callers, and a request or amount that can't be read gets a 400 (#82)
- A tool name the model made up gets a 502 with a request id (#82)
- React app: transfers work again. The app read fields the API doesn't send and turned UUID account ids into numbers. Deposits and incoming transfers show as money in, filters work, charts run oldest to newest, and the Analytics cards add up the same months the charts show (#81)
- React app: every transfer carries an `Idempotency-Key`, and sending the same form again keeps it, so a transfer whose answer got lost isn't made twice (#81)
- React app: a wrong password, a server that is down and one that never answers each get their own message, and no page scrolls sideways at 390 px (#81)
- README: port 8085 is needed too, and Swagger UI needs an access token. CONTRIBUTING links to the setup steps again (#81)
- Analytics no longer counts a transfer between two of the same user's accounts as spending or income; a transfer to or from another user's account still counts. On seed-v1, Maya's October spending is $2,792.84, not $3,192.84 (#50)
- Analytics income vs expenses returns its totals instead of failing with a 500 on every call (#52)
- `claude-cli` back end: the model no longer calls the bank tools as Claude Code tools ("No such tool available") and then says its tools are broken. The CLI prompt now says its only tool is StructuredOutput and that bank tools go in `tool_calls` (#51)
- Transfers in opposite directions between the same two accounts no longer deadlock; account rows are locked in ascending id order (#9)
- Idempotency keys are scoped to the user, so one user's key never returns another user's transaction (#10)
- Concurrent retries with the same idempotency key return the first transfer instead of failing with a 500 (#10)
- Reusing an idempotency key for a different transfer returns 409 Conflict (#10)
- Reference numbers are random instead of a per-process counter, so two instances or a restart cannot reuse one (#24)
- Analytics Redis cache entries may only name the cached DTOs, ArrayList, `Stream.toList()` lists and BigDecimal in their type hint, and an unreadable entry is evicted and treated as a miss; a test against real Redis checks every cached endpoint round-trips, guarding the `spending-by-category` 500 that Jackson 3 fixed (#20)
- A refresh token no longer works as an access token: auth-service stamps `type=access` on access tokens and the gateway and every service reject any other type with 401. Untyped tokens from before the deploy pass until #44 (#28)
- An empty account can be closed: the balance check used `BigDecimal.equals`, which rejects `0.00`; the close now also holds a row lock (#23)
- Renaming or closing an account no longer writes back a stale balance over a transfer that committed in between; account-service leaves the balance column out of its updates (#23)
- A user with no active accounts no longer sees every user's transactions from `GET /api/transactions`; the listing query now matches nothing when it has no account scope (#21)
- A transaction at exactly midnight after the end date is no longer included in a date-range listing, and analytics no longer counts it in two adjacent ranges or both months of the month-over-month comparison
- Assistant: the proposal confirm flow records `SENT` before the transfer call, and from `SENT` only `CONFIRMED` can follow; confirm re-sends under the same idempotency key at any age, so a committed transfer is never reported as rejected, expired or blocked, and cannot be paid twice
- Assistant: a refusal from transaction-service (any 4xx) leaves a `SENT` proposal `SENT` and says this attempt moved no money but an earlier one may still complete. transaction-service does not store a refusal under the idempotency key, so a first call queued past our timeout could commit after a second call was refused for funds, so a refusal cannot settle the proposal
- Assistant: a confirm claim (`CHECKING`) carries a claim id, and the confirm's release, block and send all require it, so a confirm whose policy check stalled past the stale window can no longer release, block or send after another confirm took over; a crashed claim is re-checked by the policy instead of re-sent without it. The lifecycle and interleaving tests also run on PostgreSQL 19 (Testcontainers, needs Docker)
- Assistant: transfer provenance matches account ids as whole tokens, so naming a longer id no longer allows the shorter one
- Assistant: refresh tokens are refused (other services: #28)
- Assistant: closed and missing accounts get the same transfer reply, so replies cannot be used to find which account numbers exist
- Assistant: answers that cite no transactions are sent back once for citations, and made-up ids in plain text are removed
- Assistant: the claude CLI back end has one deadline per run (a CLI that never reads stdin no longer hangs), a per-request deadline across tool rounds, a cap on concurrent CLI processes, treats any nonzero exit as an error, and encodes tool output so it cannot fake prompt structure
- Assistant: model back end errors return a generic message and request id instead of CLI output
- Assistant: a `<uuid>` glued to more text (`<uuid>-OUT`, `<uuid>f`) is checked against the request's tool results like any other id
- Assistant: the claude CLI back end passes the prompt and output through files, so a child process holding stdout after the CLI exits no longer holds the answer until the timeout or leaks a reader thread
- The JaCoCo coverage check now fails the build when a module drops below 70% line coverage. api-gateway, at 41%, has a floor of 40%

### Removed
- Codecov upload step (no token was configured)

## [Unreleased] - 2026-03

### Added
- Redis caching layer for analytics queries with TTL-based invalidation
- Swagger/OpenAPI documentation for all service endpoints
- Terraform modules for AWS infrastructure (VPC, ECS, RDS, ALB)
- ECS Fargate task definitions and service configurations
- Kubernetes deployment manifests with HPA and Ingress
- Architecture decisions documentation in README
- Known issues and roadmap section
- Makefile for common development commands
- Environment variable example file
- Input validation constraints on transaction DTOs
- Claude Code project configuration

### Changed
- Strengthened test assertions in transaction service tests
- Improved local development setup documentation
- Cleaned up documentation and code comments

### Fixed
- CORS configuration now allows localhost:5173 for frontend development
