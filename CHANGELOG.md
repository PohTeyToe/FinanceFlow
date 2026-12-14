# Changelog

## [Unreleased] - 2026-12

### Added
- The Retry Machine now replays real Spring calls against PostgreSQL and pairs overlapping transfer requests with their receipts (#37).
- The Retry Machine can now take a recorded assistant proposal through the Java policy, a person's decision and a retry in a fictional wallet (#36).
- PostgreSQL (Testcontainers) tests for concurrent transfers and idempotency keys; they run in `mvn test` and need Docker
- Transfer load harness (`TransferLoadHarness`, run on demand) and measured before/after results in `docs/perf/transfer-load.md` (#15)

### Changed
- Java 17 → 25 (LTS) and Spring Boot 3.2 → 4.2 (Spring Framework 7.1, Spring Security 7.2, Hibernate 7.4, Jackson 3), Spring Cloud 2023.0 → 2026.0 (Gateway 5.1) (#11)
- springdoc 2.3 → 3.3, jjwt 0.12.3 → 0.13.0, MapStruct 1.5.5 → 1.6.3, Lombok 1.18.30 → 1.18.48, JaCoCo 0.8.11 → 0.8.16
- Gateway routes, CORS and default filters moved to `spring.cloud.gateway.server.webflux.*`
- Docker images build and run on Eclipse Temurin 25
- The transaction-service Postgres tests use Testcontainers 2.0 and the same `postgres:19-alpine` image as docker-compose
- docker-compose: PostgreSQL 15 → 19, Redis 7 → 8. The Postgres volume now mounts at `/var/lib/postgresql`; recreate local data with `docker compose down -v`
- CI runs on JDK 25 and Node 24 with current action versions, and `mvn verify` runs the tests and the coverage check in one step

### Fixed
- Transfers in opposite directions between the same two accounts no longer deadlock; account rows are locked in ascending id order (#9)
- Idempotency keys are scoped to the user, so one user's key never returns another user's transaction (#10)
- Concurrent retries with the same idempotency key return the first transfer instead of failing with a 500 (#10)
- Reusing an idempotency key for a different transfer returns 409 Conflict (#10)
- Reference numbers are random instead of a per-process counter, so two instances or a restart cannot reuse one (#24)
- A refresh token no longer works as an access token: auth-service stamps `type=access` on access tokens and the gateway and every service reject any other type with 401. Untyped tokens from before the deploy pass until #44 (#28)
- An empty account can be closed: the balance check used `BigDecimal.equals`, which rejects `0.00`; the close now also holds a row lock (#23)
- Renaming or closing an account no longer writes back a stale balance over a transfer that committed in between; account-service leaves the balance column out of its updates (#23)
- A user with no active accounts no longer sees every user's transactions from `GET /api/transactions`; the listing query now matches nothing when it has no account scope (#21)
- A transaction at exactly midnight after the end date is no longer included in a date-range listing, and analytics no longer counts it in two adjacent ranges or both months of the month-over-month comparison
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
