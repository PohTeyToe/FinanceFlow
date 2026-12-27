-- Run on existing databases as well as new ones. Successful keys stay on transactions.
-- Concurrent CREATE TABLE IF NOT EXISTS can still race on PostgreSQL's catalog entries.
BEGIN;
SELECT pg_advisory_xact_lock(71658, 1);
CREATE TABLE IF NOT EXISTS money_refusals (
    idempotency_key VARCHAR(64) PRIMARY KEY,
    transaction_type VARCHAR(20) NOT NULL,
    account_id UUID NOT NULL,
    recipient_account_id UUID,
    amount DECIMAL(15, 2) NOT NULL,
    category VARCHAR(50),
    description VARCHAR(500),
    status INTEGER NOT NULL,
    message VARCHAR(500) NOT NULL,
    refused_at TIMESTAMP WITH TIME ZONE NOT NULL
);
COMMIT;
