# Changelog

## [Unreleased] - 2026-12

### Added
- The Retry Machine now replays real Spring calls against PostgreSQL and pairs overlapping transfer requests with their receipts (#37).
- The Retry Machine can now take a recorded assistant proposal through the Java policy, a person's decision and a retry in a fictional wallet (#36).
- PostgreSQL (Testcontainers) tests for concurrent transfers and idempotency keys; they run in `mvn test` and need Docker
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
