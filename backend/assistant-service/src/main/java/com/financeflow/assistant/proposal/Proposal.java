package com.financeflow.assistant.proposal;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.UUID;

public record Proposal(UUID id, UUID userId, UUID fromAccountId, UUID toAccountId, BigDecimal amount, String memo,
        Status status, String userMessage, UUID traceId, UUID transactionId, String failureReason,
        Instant createdAt, Instant expiresAt, Instant decidedAt) {

    /**
     * The only state that matters for money is {@link #SENT}: it is written before the transfer call is made, and
     * from it a proposal can only become CONFIRMED. Nothing can reject, expire or block it, and a refusal from
     * transaction-service leaves it SENT, since an earlier call under the same key may still commit.
     */
    public enum Status {
        /** Stored and waiting for the person. Confirm and reject both accept it until it expires. */
        AWAITING_CONFIRMATION,
        /**
         * A confirm has claimed it and is re-running the policy; nothing has been sent. A claim older than the stale
         * window counts as AWAITING_CONFIRMATION again, since nothing was sent.
         */
        CHECKING,
        /**
         * The policy passed and a transfer call may have been made. Confirm re-sends the same transfer with the same
         * Idempotency-Key at any age, with no expiry and no new policy check; transaction-service returns the
         * original transfer if one committed. Reject and expiry do not apply.
         */
        SENT,
        /** transaction-service returned the transfer. */
        CONFIRMED,
        REJECTED,
        EXPIRED,
        /** The policy blocked it when it was re-run at confirm time; nothing was sent. */
        BLOCKED
    }
}
