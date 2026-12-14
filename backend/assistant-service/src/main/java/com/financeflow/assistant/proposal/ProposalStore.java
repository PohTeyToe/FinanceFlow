package com.financeflow.assistant.proposal;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

import com.financeflow.assistant.proposal.Proposal.Status;

/**
 * Proposal rows. Every status change is a conditional UPDATE on the status it expects, and on the claim id while a
 * confirm holds a CHECKING claim, so a request that lost its claim cannot change anything.
 */
@Repository
public class ProposalStore {

    private final JdbcClient jdbc;

    public ProposalStore(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    public void insert(Proposal p) {
        jdbc.sql("""
                INSERT INTO transfer_proposals (id, user_id, from_account_id, to_account_id, amount, memo, status,
                    user_message, trace_id, created_at, expires_at)
                VALUES (:id, :userId, :from, :to, :amount, :memo, :status, :msg, :traceId, :createdAt, :expiresAt)
                """)
                .param("id", p.id()).param("userId", p.userId()).param("from", p.fromAccountId())
                .param("to", p.toAccountId()).param("amount", p.amount()).param("memo", p.memo())
                .param("status", p.status().name()).param("msg", p.userMessage()).param("traceId", p.traceId())
                .param("createdAt", ts(p.createdAt())).param("expiresAt", ts(p.expiresAt()))
                .update();
    }

    /** Only the owner can see a proposal; anyone else gets empty, as if it did not exist. */
    public Optional<Proposal> findForUser(UUID id, UUID userId) {
        return jdbc.sql("SELECT * FROM transfer_proposals WHERE id = :id AND user_id = :userId")
                .param("id", id).param("userId", userId)
                .query(ProposalStore::map).optional();
    }

    public long countForUser(UUID userId) {
        return jdbc.sql("SELECT COUNT(*) FROM transfer_proposals WHERE user_id = :userId")
                .param("userId", userId).query(Long.class).single();
    }

    /**
     * The rows a new decision may start from: AWAITING_CONFIRMATION, or a CHECKING claim older than
     * {@code :staleBefore}. A stale claim is safe to take over because nothing is sent before SENT is written.
     */
    private static final String OPEN = "(status = 'AWAITING_CONFIRMATION' OR status = 'CHECKING' AND claimed_at < :staleBefore)";

    /**
     * Claims an open, unexpired proposal for a confirm under {@code claimId}. Returns false if another request has
     * it, it was decided already, or it expired.
     */
    public boolean claim(UUID id, UUID userId, UUID claimId, Instant now, Instant staleBefore) {
        return jdbc.sql("UPDATE transfer_proposals SET status = 'CHECKING', claim_id = :claim, claimed_at = :now "
                        + "WHERE id = :id AND user_id = :userId AND expires_at > :now AND " + OPEN)
                .param("claim", claimId).param("now", ts(now)).param("staleBefore", ts(staleBefore))
                .param("id", id).param("userId", userId).update() == 1;
    }

    /** Hands a claim back after a failed policy check, when nothing was sent. False if the claim is no longer ours. */
    public boolean release(UUID id, UUID claimId) {
        return jdbc.sql("UPDATE transfer_proposals SET status = 'AWAITING_CONFIRMATION', claim_id = NULL, claimed_at = NULL "
                        + "WHERE id = :id AND claim_id = :claim AND status = 'CHECKING'")
                .param("id", id).param("claim", claimId).update() == 1;
    }

    /** The confirm-time policy blocked it. False if the claim is no longer ours. */
    public boolean block(UUID id, UUID claimId, String reason, Instant now) {
        return jdbc.sql("UPDATE transfer_proposals SET status = 'BLOCKED', failure_reason = :reason, decided_at = :now "
                        + "WHERE id = :id AND claim_id = :claim AND status = 'CHECKING'")
                .param("reason", truncate(reason)).param("now", ts(now)).param("id", id).param("claim", claimId)
                .update() == 1;
    }

    /**
     * Records that the transfer call is about to be made. Must succeed before anything is sent: false means the
     * claim is no longer ours, and the caller must send nothing.
     */
    public boolean markSent(UUID id, UUID claimId, Instant now) {
        return jdbc.sql("UPDATE transfer_proposals SET status = 'SENT', sent_at = :now "
                        + "WHERE id = :id AND claim_id = :claim AND status = 'CHECKING'")
                .param("now", ts(now)).param("id", id).param("claim", claimId).update() == 1;
    }

    /**
     * transaction-service returned the transfer. Any request may record it, since every send uses the same key and
     * gets the same transfer. It also replaces FAILED: a 2xx under the proposal's key proves the money moved, so it
     * wins over a refusal another request got for its own call.
     */
    public void markConfirmed(UUID id, UUID transactionId, Instant now) {
        jdbc.sql("UPDATE transfer_proposals SET status = 'CONFIRMED', transaction_id = :tx, failure_reason = NULL, "
                        + "decided_at = :now WHERE id = :id AND status IN ('SENT', 'FAILED')")
                .param("tx", transactionId).param("now", ts(now)).param("id", id).update();
    }

    /** transaction-service definitely refused the transfer. False if the proposal is no longer SENT. */
    public boolean markFailed(UUID id, String reason, Instant now) {
        return jdbc.sql("UPDATE transfer_proposals SET status = 'FAILED', failure_reason = :reason, decided_at = :now "
                        + "WHERE id = :id AND status = 'SENT'")
                .param("reason", truncate(reason)).param("now", ts(now)).param("id", id).update() == 1;
    }

    /** Rejects an open, unexpired proposal. False if it is not open (in particular, if it is SENT) or expired. */
    public boolean reject(UUID id, UUID userId, Instant now, Instant staleBefore) {
        return jdbc.sql("UPDATE transfer_proposals SET status = 'REJECTED', claim_id = NULL, decided_at = :now "
                        + "WHERE id = :id AND user_id = :userId AND expires_at > :now AND " + OPEN)
                .param("now", ts(now)).param("staleBefore", ts(staleBefore)).param("id", id).param("userId", userId)
                .update() == 1;
    }

    /** Expires an open proposal whose time is up. Never touches SENT. */
    public void expire(UUID id, Instant now, Instant staleBefore) {
        jdbc.sql("UPDATE transfer_proposals SET status = 'EXPIRED', claim_id = NULL, decided_at = :now "
                        + "WHERE id = :id AND expires_at <= :now AND " + OPEN)
                .param("now", ts(now)).param("staleBefore", ts(staleBefore)).param("id", id).update();
    }

    private static Proposal map(ResultSet rs, int n) throws SQLException {
        return new Proposal(rs.getObject("id", UUID.class), rs.getObject("user_id", UUID.class),
                rs.getObject("from_account_id", UUID.class), rs.getObject("to_account_id", UUID.class),
                rs.getBigDecimal("amount"), rs.getString("memo"), Status.valueOf(rs.getString("status")),
                rs.getString("user_message"), rs.getObject("trace_id", UUID.class),
                rs.getObject("transaction_id", UUID.class), rs.getString("failure_reason"),
                instant(rs.getTimestamp("created_at")), instant(rs.getTimestamp("expires_at")),
                instant(rs.getTimestamp("decided_at")));
    }

    private static Timestamp ts(Instant i) {
        return i == null ? null : Timestamp.from(i);
    }

    private static Instant instant(Timestamp t) {
        return t == null ? null : t.toInstant();
    }

    private static String truncate(String s) {
        return s == null || s.length() <= 500 ? s : s.substring(0, 500);
    }
}
