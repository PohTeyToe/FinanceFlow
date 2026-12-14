# FinanceFlow

Spring Boot banking backend (five services behind a gateway, PostgreSQL, Redis) with a React front end. The December 2026 relaunch adds an AI assistant that reads a user's data through read-only tools and can only propose transfers; Java code decides, a person confirms. Public repo.

## Services
- api-gateway (8080): Spring Cloud Gateway, JWT check, circuit breakers
- auth-service (8081): JWT access tokens, refresh token rotation
- account-service (8082): accounts; never writes the balance column after insert (transaction-service owns balances)
- transaction-service (8083): deposits, withdrawals, transfers. Transfers lock both account rows in id order; idempotency keys are scoped per user
- analytics-service (8084): spending analytics, Redis cache
- assistant-service (8085): Spring AI assistant. Read-only tools; transfers only as proposals a person confirms (Java 25, own parent POM; see docs/assistant/README.md)
- `press/`: The Retry Machine, a separate front end maintained by its own scheduled agent. Leave it, its workflow and its worktree alone.

## Run and test
- `docker compose up --build`, then http://localhost:3000 (seed login in README)
- `cd backend && mvn test`. Postgres tests use Testcontainers and need Docker.

## Rules for changes
- Money code: a change that touches locking, idempotency or balances comes with a test on real Postgres that fails on the old code.
- Queries scoped to a user's accounts fail closed when the scope is empty.
- Date ranges use an inclusive start and an exclusive end.
- If you edit `TransferPolicy.java` or the records it takes, rebuild `backend/assistant-guard-web/dist` (`mvn package` in that module) and commit it; CI fails on drift.
- One issue per piece of work, small PRs that close it, a CHANGELOG line per PR, real commit dates only. Commit as `159722339+PohTeyToe@users.noreply.github.com`.
- All data in tests, seeds and recorded runs is made up. Keep personal details, career notes and anything about employers or recruiters out of this repo.
- Numbers in the README come from a command or file named next to them.
