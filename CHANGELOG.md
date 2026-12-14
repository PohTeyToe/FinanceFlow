# Changelog

## [Unreleased] - 2026-12

### Added
- Assistant service (port 8085, `/api/assistant/**`): a Spring AI chat endpoint whose model reads accounts, transactions and spending through the existing services with the caller's own token (#12)
- Transfer guardrails: the model can only propose a transfer; a code-only policy (limit, ownership, active destination, destination named by the person) decides, and only the person can confirm, once, within 5 minutes (#13)
- Citation check that drops any cited transaction id not returned by a tool in the same request
- `claude-cli` model back end that drives Spring AI's tool loop through the Claude Code CLI, alongside the Anthropic API back end
- Recorded run traces with a JSON schema (`docs/assistant/`), and the made-up `seed-v1` dataset with prompt-injection transactions (`make seed-v1`)
- PostgreSQL (Testcontainers) tests for concurrent transfers and idempotency keys; they run in `mvn test` and need Docker
- Transfer load harness (`TransferLoadHarness`, run on demand) and measured before/after results in `docs/perf/transfer-load.md` (#15)

### Fixed
- Transfers in opposite directions between the same two accounts no longer deadlock; account rows are locked in ascending id order (#9)
- Idempotency keys are scoped to the user, so one user's key never returns another user's transaction (#10)
- Concurrent retries with the same idempotency key return the first transfer instead of failing with a 500 (#10)
- Reusing an idempotency key for a different transfer returns 409 Conflict (#10)
- Reference numbers are random instead of a per-process counter, so two instances or a restart cannot reuse one (#24)

## [Unreleased] - 2026-03

### Added
- Assistant service (port 8085, `/api/assistant/**`): a Spring AI chat endpoint whose model reads accounts, transactions and spending through the existing services with the caller's own token (#12)
- Transfer guardrails: the model can only propose a transfer; a code-only policy (limit, ownership, active destination, destination named by the person) decides, and only the person can confirm, once, within 5 minutes (#13)
- Citation check that drops any cited transaction id not returned by a tool in the same request
- `claude-cli` model back end that drives Spring AI's tool loop through the Claude Code CLI, alongside the Anthropic API back end
- Recorded run traces with a JSON schema (`docs/assistant/`), and the made-up `seed-v1` dataset with prompt-injection transactions (`make seed-v1`)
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
