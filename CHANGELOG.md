# Changelog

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
