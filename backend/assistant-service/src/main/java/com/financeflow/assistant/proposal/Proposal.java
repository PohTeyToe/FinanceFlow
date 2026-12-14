package com.financeflow.assistant.proposal;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.UUID;

public record Proposal(UUID id, UUID userId, UUID fromAccountId, UUID toAccountId, BigDecimal amount, String memo,
        Status status, String userMessage, UUID traceId, UUID transactionId, String failureReason,
        Instant createdAt, Instant expiresAt, Instant decidedAt) {

    public enum Status {
        /** Stored and waiting for the person. Confirm and reject both accept it until it expires. */
        AWAITING_CONFIRMATION,
        /** Claimed by a confirm call that is checking the policy or running the transfer right now. */
        CONFIRMING,
        /**
         * The transfer call got no clear answer (timeout, connection reset, 5xx), so it may have committed. Only a
         * confirm retry is accepted, with no expiry: it sends the same transfer with the same Idempotency-Key, and
         * transaction-service returns the original transfer if the first call committed.
         */
        OUTCOME_UNKNOWN,
        CONFIRMED,
        REJECTED,
        EXPIRED,
        /** The policy blocked it when it was re-run at confirm time. */
        BLOCKED,
        /** transaction-service refused the transfer. */
        FAILED
    }
}
