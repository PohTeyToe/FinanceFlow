.PHONY: build test run docker-up docker-down clean seed-v1

build:
	cd backend && mvn clean package -DskipTests

test:
	cd backend && mvn test

# The services share one signing key: JWT_SECRET if it is set, or a new one for this run.
run: export JWT_SECRET := $(or $(JWT_SECRET),$(shell openssl rand -base64 48))
run:
	docker-compose up -d postgres
	cd backend/auth-service && mvn spring-boot:run &
	cd backend/account-service && mvn spring-boot:run &
	cd backend/transaction-service && mvn spring-boot:run &
	cd backend/analytics-service && mvn spring-boot:run &
	cd backend/api-gateway && mvn spring-boot:run &
	cd frontend && npm run dev

docker-up:
	docker-compose up -d --build

docker-down:
	docker-compose down -v

clean:
	cd backend && mvn clean
	cd frontend && rm -rf node_modules dist

# Load the assistant's made-up seed-v1 dataset into the running compose Postgres.
seed-v1:
	docker compose exec -T postgres psql -q -v ON_ERROR_STOP=1 -U financeflow -d financeflow < backend/assistant-service/src/main/resources/seed/seed-v1.sql
	docker compose exec -T redis redis-cli FLUSHALL
