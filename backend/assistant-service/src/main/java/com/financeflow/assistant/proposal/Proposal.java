package com.financeflow.assistant.proposal;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.UUID;

public record Proposal(UUID id, UUID userId, UUID fromAccountId, UUID toAccountId, BigDecimal amount, String memo,
        Status status, String userMessage, UUID traceId, UUID transactionId, String failureReason,
        Instant createdAt, Instant expiresAt, Instant decidedAt) {

    public enum Status {
        /** Stored and waiting for the person. The only status confirm or reject accepts. */
        AWAITING_CONFIRMATION,
        /** Claimed by a confirm call that is running the transfer right now. */
        CONFIRMING,
        CONFIRMED,
        REJECTED,
        EXPIRED,
        /** The policy blocked it when it was re-run at confirm time. */
        BLOCKED,
        /** transaction-service refused the transfer. */
        FAILED
    }
}
