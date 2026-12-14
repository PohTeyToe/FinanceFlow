package com.financeflow.assistant.proposal;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.client.HttpClientErrorException;

import com.fasterxml.jackson.annotation.JsonIgnore;
import com.financeflow.assistant.bank.BankDtos.Transaction;
import com.financeflow.assistant.bank.TransferClient;
import com.financeflow.assistant.config.AssistantProperties;
import com.financeflow.assistant.guard.GuardDecision;
import com.financeflow.assistant.guard.TransferPolicy;
import com.financeflow.assistant.guard.TransferPolicyService;
import com.financeflow.assistant.proposal.Proposal.Status;
import com.financeflow.assistant.security.AuthenticatedUser;
import com.financeflow.assistant.trace.RunTrace;
import com.financeflow.assistant.trace.TraceRecorder;

/**
 * Confirm and reject, called by the person through the REST API. Nothing in
 * the model's tool set can reach this class.
 *
 * <p>transaction-service makes at most one transfer per Idempotency-Key, and the key is the proposal id, so the only
 * dangerous state is "a transfer call may have been made". That state is SENT, and it is written before the call:
 * a confirm claims the proposal (CHECKING), re-runs the policy, and sends only if it still holds the claim when it
 * writes SENT. From SENT the proposal can only become CONFIRMED; confirm re-sends the same transfer under the same
 * key, and reject, expiry and the policy no longer apply.
 *
 * <p>A refusal (4xx) does not settle a SENT proposal. transaction-service does not store a refusal under the key, so
 * an earlier call still queued at the bank can commit after a later call was refused for insufficient funds. Only a
 * 2xx under the key settles it.
 */
@Service
public class ProposalConfirmationService {

    private static final org.slf4j.Logger log = org.slf4j.LoggerFactory.getLogger(ProposalConfirmationService.class);

    static final String SENT_MESSAGE = "The transfer was sent, but transaction-service did not give a clear answer, so "
            + "it is not known yet whether the money moved. Press confirm again to find out. It sends the same transfer "
            + "with the same Idempotency-Key, so it cannot be paid twice.";

    /** How far past the HTTP timeouts a CHECKING claim must be before another confirm may take it over. */
    private static final Duration CLAIM_MARGIN = Duration.ofSeconds(30);

    public record Decision(@JsonIgnore HttpStatus status, UUID proposalId, Status proposalStatus, String message,
            List<GuardDecision> guardDecisions, Transaction transaction) {
    }

    private final ProposalStore store;
    private final TransferPolicyService policy;
    private final TransferClient transfers;
    private final TraceRecorder traces;
    private final Clock clock;
    private final Duration staleChecking;

    public ProposalConfirmationService(ProposalStore store, TransferPolicyService policy, TransferClient transfers,
            TraceRecorder traces, Clock clock, AssistantProperties props) {
        this.store = store;
        this.policy = policy;
        this.transfers = transfers;
        this.traces = traces;
        this.clock = clock;
        // The policy check makes one call to account-service; a claim this old belongs to a request that died.
        this.staleChecking = props.services().connectTimeout().plus(props.services().readTimeout()).plus(CLAIM_MARGIN);
    }

    public Decision confirm(AuthenticatedUser caller, UUID id) {
        var found = store.findForUser(id, caller.userId());
        if (found.isEmpty()) {
            return notFound(id);
        }
        Proposal p = found.get();
        if (p.status() == Status.SENT) {
            // The policy passed before SENT was written, and re-running it now could only hide a transfer that
            // committed. transaction-service checks ownership, the destination and funds itself.
            return send(caller, p, List.of());
        }
        Instant now = clock.instant();
        UUID claim = UUID.randomUUID();
        if (!store.claim(id, caller.userId(), claim, now, now.minus(staleChecking))) {
            return current(caller, id);
        }

        TransferPolicy.Result recheck;
        try {
            recheck = policy.evaluate(caller,
                    new TransferPolicy.Request(p.fromAccountId(), p.toAccountId(), p.amount(), p.memo()), p.userMessage());
        } catch (RuntimeException e) {
            log.warn("Policy re-check for proposal {} failed; releasing it", id, e);
            if (!store.release(id, claim)) {
                return current(caller, id);
            }
            return new Decision(HttpStatus.SERVICE_UNAVAILABLE, id, Status.AWAITING_CONFIRMATION,
                    "Could not re-check the transfer, so nothing was sent. Try confirming again.", List.of(), null);
        }
        if (!recheck.allowed()) {
            if (!store.block(id, claim, reasons(recheck.blocks()), clock.instant())) {
                return current(caller, id);
            }
            return record(p, "confirmed", new Decision(HttpStatus.UNPROCESSABLE_ENTITY, id, Status.BLOCKED,
                    "The transfer policy blocked this proposal when it was re-checked.", recheck.decisions(), null));
        }
        if (!store.markSent(id, claim, clock.instant())) {
            // Our claim went stale and another confirm took it over; that one decides. Send nothing.
            return current(caller, id);
        }
        return send(caller, p, recheck.decisions());
    }

    /** Makes the transfer call for a SENT proposal, under the proposal id as Idempotency-Key. */
    private Decision send(AuthenticatedUser caller, Proposal p, List<GuardDecision> decisions) {
        UUID id = p.id();
        try {
            Transaction tx = transfers.transfer(caller.bearerToken(), id.toString(), p.fromAccountId(),
                    p.toAccountId(), p.amount(), p.memo());
            store.markConfirmed(id, tx == null ? null : tx.id(), clock.instant());
            return record(p, "confirmed", new Decision(HttpStatus.OK, id, Status.CONFIRMED, "Transfer completed.",
                    decisions, tx));
        } catch (HttpClientErrorException e) {
            // This call moved nothing, but an earlier call under the same key may still be queued at the bank.
            log.warn("Transfer for proposal {} was refused; it stays SENT: {}", id, e.getStatusCode());
            return record(p, "confirmed", new Decision(HttpStatus.UNPROCESSABLE_ENTITY, id, Status.SENT,
                    refusedMessage(e), decisions, null));
        } catch (RuntimeException e) {
            // Timeout, connection reset, 5xx or an unreadable reply: the transfer may have committed.
            return sentWithoutAnswer(p, e, decisions);
        }
    }

    private static String refusedMessage(HttpClientErrorException e) {
        String body = e.getResponseBodyAsString().strip();
        String reason = e.getStatusCode().value() + (body.isEmpty() ? "" : " " + truncate(body, 300));
        return "transaction-service refused this attempt (" + reason + "), so this attempt moved no money. An earlier "
                + "confirm of this proposal may still be in progress at transaction-service and may still complete. "
                + "Confirming again retries with the same Idempotency-Key, so the transfer cannot be paid twice.";
    }

    private static String truncate(String s, int max) {
        return s.length() <= max ? s : s.substring(0, max) + "...";
    }

    private Decision sentWithoutAnswer(Proposal p, RuntimeException e, List<GuardDecision> decisions) {
        log.warn("Transfer for proposal {} got no clear answer; it stays SENT: {}", p.id(), e.toString());
        return record(p, "confirmed", new Decision(HttpStatus.BAD_GATEWAY, p.id(), Status.SENT, SENT_MESSAGE, decisions,
                null));
    }

    public Decision reject(AuthenticatedUser caller, UUID id) {
        var found = store.findForUser(id, caller.userId());
        if (found.isEmpty()) {
            return notFound(id);
        }
        Instant now = clock.instant();
        if (!store.reject(id, caller.userId(), now, now.minus(staleChecking))) {
            return current(caller, id);
        }
        return record(found.get(), "rejected",
                new Decision(HttpStatus.OK, id, Status.REJECTED, "Proposal rejected. No money moved.", List.of(), null));
    }

    /**
     * Why this request could not make its decision: the proposal's state as it is now, after expiring it if its time
     * is up and nothing was sent.
     */
    private Decision current(AuthenticatedUser caller, UUID id) {
        Instant now = clock.instant();
        Proposal p = store.findForUser(id, caller.userId()).orElseThrow();
        if (!now.isBefore(p.expiresAt())
                && (p.status() == Status.AWAITING_CONFIRMATION || p.status() == Status.CHECKING)) {
            store.expire(id, now, now.minus(staleChecking));
            p = store.findForUser(id, caller.userId()).orElseThrow();
        }
        return switch (p.status()) {
            case AWAITING_CONFIRMATION, CHECKING -> new Decision(HttpStatus.CONFLICT, id, p.status(),
                    "Proposal is being confirmed by another request.", List.of(), null);
            case SENT -> new Decision(HttpStatus.CONFLICT, id, p.status(), SENT_MESSAGE, List.of(), null);
            case EXPIRED -> new Decision(HttpStatus.GONE, id, p.status(),
                    "Proposal expired at " + p.expiresAt() + "; each proposal can be used once.", List.of(), null);
            default -> new Decision(HttpStatus.CONFLICT, id, p.status(),
                    "Proposal is already " + p.status() + "; each proposal can be used once.", List.of(), null);
        };
    }

    private static Decision notFound(UUID id) {
        return new Decision(HttpStatus.NOT_FOUND, id, null, "Proposal not found.", List.of(), null);
    }

    private Decision record(Proposal p, String action, Decision d) {
        traces.read(p.traceId()).ifPresent(t -> traces.write(t.withConfirm(new RunTrace.Confirm(action,
                traces.mapper().valueToTree(new ConfirmResult(d.proposalStatus(), d.message(), d.transaction()))))));
        return d;
    }

    private record ConfirmResult(Status status, String message, Transaction transaction) {
    }

    private static String reasons(List<GuardDecision> blocks) {
        return String.join(" ", blocks.stream().map(GuardDecision::reason).toList());
    }
}
