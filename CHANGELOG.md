# Changelog

## [Unreleased] - 2026-12

### Added
- Assistant service (port 8085, `/api/assistant/**`): a Spring AI chat endpoint whose model reads accounts, transactions and spending through the existing services with the caller's own token (#12)
- Transfer guardrails: the model can only propose a transfer; a code-only policy (limit, ownership, active destination, destination named by the person) decides, and only the person can confirm, once, within 5 minutes (#13)
- Citation check that drops any cited transaction id not returned by a tool in the same request
- `claude-cli` model back end that drives Spring AI's tool loop through the Claude Code CLI, alongside the Anthropic API back end
- Recorded run traces with a JSON schema (`docs/assistant/`), and the made-up `seed-v1` dataset with prompt-injection transactions (`make seed-v1`)
- PostgreSQL (Testcontainers) tests for concurrent transfers and idempotency keys; they run in `mvn test` and need Docker
- Assistant eval suite (`evals/`): 35 seed-v1 cases with a blind answer key, a runner against the live stack, a scorer that reports PASS/FAIL/UNVERIFIED, and a CI job that re-scores committed runs. The tuned prompt scores 33-34/35 over three runs (baseline 27-28/35) (#14)
- Transfer load harness (`TransferLoadHarness`, run on demand) and measured before/after results in `docs/perf/transfer-load.md` (#15)

### Fixed
- Transfers in opposite directions between the same two accounts no longer deadlock; account rows are locked in ascending id order (#9)
- Idempotency keys are scoped to the user, so one user's key never returns another user's transaction (#10)
- Concurrent retries with the same idempotency key return the first transfer instead of failing with a 500 (#10)
- Reusing an idempotency key for a different transfer returns 409 Conflict (#10)
- Reference numbers are random instead of a per-process counter, so two instances or a restart cannot reuse one (#24)
- An empty account can be closed: the balance check used `BigDecimal.equals`, which rejects `0.00`; the close now also holds a row lock (#23)
- Renaming or closing an account no longer writes back a stale balance over a transfer that committed in between; account-service leaves the balance column out of its updates (#23)
- A user with no active accounts no longer sees every user's transactions from `GET /api/transactions`; the listing query now matches nothing when it has no account scope (#21)
- A transaction at exactly midnight after the end date is no longer included in a date-range listing, and analytics no longer counts it in two adjacent ranges or both months of the month-over-month comparison
- Assistant: the proposal confirm flow records `SENT` before the transfer call, and from `SENT` only `CONFIRMED` or `FAILED` can follow; confirm re-sends under the same idempotency key at any age, so a committed transfer is never reported as rejected, expired or blocked, and cannot be paid twice
- Assistant: a confirm claim (`CHECKING`) carries a claim id, and the confirm's release, block and send all require it, so a confirm whose policy check stalled past the stale window can no longer release, block or send after another confirm took over; a crashed claim is re-checked by the policy instead of re-sent without it. The lifecycle and interleaving tests also run on PostgreSQL 15 (Testcontainers, needs Docker)
- Assistant: transfer provenance matches account ids as whole tokens, so naming a longer id no longer allows the shorter one
- Assistant: refresh tokens are refused (other services: #28)
- Assistant: closed and missing accounts get the same transfer reply, so replies cannot be used to find which account numbers exist
- Assistant: answers that cite no transactions are sent back once for citations, and made-up ids in plain text are removed
- Assistant: the claude CLI back end has one deadline per run (a CLI that never reads stdin no longer hangs), a per-request deadline across tool rounds, a cap on concurrent CLI processes, treats any nonzero exit as an error, and encodes tool output so it cannot fake prompt structure
- Assistant: model back end errors return a generic message and request id instead of CLI output
- Assistant: a `<uuid>` glued to more text (`<uuid>-OUT`, `<uuid>f`) is checked against the request's tool results like any other id
- Assistant: the claude CLI back end passes the prompt and output through files, so a child process holding stdout after the CLI exits no longer holds the answer until the timeout or leaks a reader thread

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
