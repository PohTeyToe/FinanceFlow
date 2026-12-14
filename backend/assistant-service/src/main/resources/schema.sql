-- Transfer proposals made by the assistant. A proposal never moves money; a
-- person confirms it through POST /api/assistant/proposals/{id}/confirm.
CREATE TABLE IF NOT EXISTS transfer_proposals (
    id UUID PRIMARY KEY,
    user_id UUID NOT NULL,
    from_account_id UUID NOT NULL,
    to_account_id UUID NOT NULL,
    amount DECIMAL(15, 2) NOT NULL,
    memo VARCHAR(500),
    status VARCHAR(32) NOT NULL,
    -- The person's own message from the request that made the proposal, so
    -- confirm can re-run the provenance rule against the same text.
    user_message TEXT NOT NULL,
    trace_id UUID,
    transaction_id UUID,
    failure_reason VARCHAR(500),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    decided_at TIMESTAMP WITH TIME ZONE
);

CREATE INDEX IF NOT EXISTS idx_transfer_proposals_user ON transfer_proposals (user_id);
