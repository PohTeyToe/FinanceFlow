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
 * Proposal rows. Every status change is a conditional UPDATE on the current
 * status, so two confirm calls racing each other cannot both win.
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
     * Moves an unexpired AWAITING_CONFIRMATION proposal to {@code to}. Returns
     * false if the proposal was not in that state, which is how single use is
     * enforced.
     */
    public boolean claim(UUID id, UUID userId, Status to, Instant now) {
        return jdbc.sql("""
                UPDATE transfer_proposals SET status = :to, decided_at = :now
                WHERE id = :id AND user_id = :userId AND status = 'AWAITING_CONFIRMATION' AND expires_at > :now
                """)
                .param("to", to.name()).param("now", ts(now)).param("id", id).param("userId", userId)
                .update() == 1;
    }

    public void markExpired(UUID id, Instant now) {
        jdbc.sql("""
                UPDATE transfer_proposals SET status = 'EXPIRED', decided_at = :now
                WHERE id = :id AND status = 'AWAITING_CONFIRMATION' AND expires_at <= :now
                """).param("now", ts(now)).param("id", id).update();
    }

    /** Finishes a CONFIRMING proposal. */
    public void finish(UUID id, Status status, UUID transactionId, String failureReason, Instant now) {
        jdbc.sql("""
                UPDATE transfer_proposals SET status = :status, transaction_id = :tx, failure_reason = :reason,
                    decided_at = :now
                WHERE id = :id AND status = 'CONFIRMING'
                """)
                .param("status", status.name()).param("tx", transactionId).param("reason", truncate(failureReason))
                .param("now", ts(now)).param("id", id).update();
    }

    /**
     * Puts a CONFIRMING proposal back to AWAITING_CONFIRMATION. Only for a failure before the transfer call was made,
     * when nothing can have moved.
     */
    public void release(UUID id) {
        jdbc.sql("UPDATE transfer_proposals SET status = 'AWAITING_CONFIRMATION', decided_at = NULL "
                + "WHERE id = :id AND status = 'CONFIRMING'").param("id", id).update();
    }

    /** Records that the transfer call for a CONFIRMING proposal got no clear answer. */
    public void markOutcomeUnknown(UUID id, Instant now) {
        jdbc.sql("UPDATE transfer_proposals SET status = 'OUTCOME_UNKNOWN', decided_at = :now "
                + "WHERE id = :id AND status = 'CONFIRMING'").param("now", ts(now)).param("id", id).update();
    }

    /**
     * A CONFIRMING claim made before {@code claimedBefore} belongs to a confirm call that died without recording an
     * outcome (no call can still be waiting on the transfer by then), so its outcome is unknown.
     */
    public void markStaleClaimOutcomeUnknown(UUID id, Instant claimedBefore) {
        jdbc.sql("UPDATE transfer_proposals SET status = 'OUTCOME_UNKNOWN' "
                + "WHERE id = :id AND status = 'CONFIRMING' AND decided_at <= :before")
                .param("id", id).param("before", ts(claimedBefore)).update();
    }

    /** Claims an OUTCOME_UNKNOWN proposal for a confirm retry. Expiry does not apply. */
    public boolean claimRetry(UUID id, UUID userId, Instant now) {
        return jdbc.sql("""
                UPDATE transfer_proposals SET status = 'CONFIRMING', decided_at = :now
                WHERE id = :id AND user_id = :userId AND status = 'OUTCOME_UNKNOWN'
                """)
                .param("now", ts(now)).param("id", id).param("userId", userId)
                .update() == 1;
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
