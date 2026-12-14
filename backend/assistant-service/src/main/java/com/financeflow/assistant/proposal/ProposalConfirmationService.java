package com.financeflow.assistant.proposal;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.Set;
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
 * <p>Once the transfer call has been made, a proposal never goes back to
 * AWAITING_CONFIRMATION: without a clear answer from transaction-service it
 * becomes OUTCOME_UNKNOWN, and the only way out is a confirm retry that sends
 * the same transfer under the same Idempotency-Key.
 */
@Service
public class ProposalConfirmationService {

    private static final org.slf4j.Logger log = org.slf4j.LoggerFactory.getLogger(ProposalConfirmationService.class);

    static final String OUTCOME_UNKNOWN_MESSAGE = "transaction-service did not give a clear answer, so the result of "
            + "this transfer is unknown: the money may or may not have moved. Retry confirm to find out. The retry "
            + "sends the same transfer with the same Idempotency-Key, so it cannot be paid twice.";

    /**
     * Statuses transaction-service only returns after it has looked up the Idempotency-Key (or that the same
     * request would have got the first time), so on a retry they mean the first call did not commit. Anything else
     * on a retry, such as 401 for an expired token, says nothing about the first call.
     */
    private static final Set<Integer> REFUSED_AFTER_KEY_CHECK = Set.of(400, 409, 422);

    /** How far past the HTTP timeouts a CONFIRMING claim must be before it is taken as abandoned. */
    private static final Duration CLAIM_MARGIN = Duration.ofSeconds(30);

    public record Decision(@JsonIgnore HttpStatus status, UUID proposalId, Status proposalStatus, String message,
            List<GuardDecision> guardDecisions, Transaction transaction) {
    }

    private final ProposalStore store;
    private final TransferPolicyService policy;
    private final TransferClient transfers;
    private final TraceRecorder traces;
    private final Clock clock;
    private final Duration claimTimeout;

    public ProposalConfirmationService(ProposalStore store, TransferPolicyService policy, TransferClient transfers,
            TraceRecorder traces, Clock clock, AssistantProperties props) {
        this.store = store;
        this.policy = policy;
        this.transfers = transfers;
        this.traces = traces;
        this.clock = clock;
        this.claimTimeout = props.services().connectTimeout().plus(props.services().readTimeout()).plus(CLAIM_MARGIN);
    }

    public Decision confirm(AuthenticatedUser caller, UUID id) {
        Instant now = clock.instant();
        var found = load(caller, id, now);
        if (found.isEmpty()) {
            return new Decision(HttpStatus.NOT_FOUND, id, null, "Proposal not found.", List.of(), null);
        }
        Proposal p = found.get();
        if (p.status() == Status.OUTCOME_UNKNOWN) {
            // The policy passed when the person first confirmed, and transaction-service checks ownership, the
            // destination and funds itself. Re-running the policy here could only hide a transfer that committed.
            return store.claimRetry(id, caller.userId(), now) ? send(caller, p, List.of(), true)
                    : lostRace(caller, id, now);
        }
        Decision early = notDecidable(p, now);
        if (early != null) {
            return early;
        }
        if (!store.claim(id, caller.userId(), Status.CONFIRMING, now)) {
            return lostRace(caller, id, now);
        }

        TransferPolicy.Result recheck;
        try {
            recheck = policy.evaluate(caller,
                    new TransferPolicy.Request(p.fromAccountId(), p.toAccountId(), p.amount(), p.memo()), p.userMessage());
        } catch (RuntimeException e) {
            // Nothing was sent, so the proposal can safely go back to waiting.
            log.warn("Policy re-check for proposal {} failed; releasing it", id, e);
            store.release(id);
            return new Decision(HttpStatus.SERVICE_UNAVAILABLE, id, Status.AWAITING_CONFIRMATION,
                    "Could not re-check the transfer, so nothing was sent. Try confirming again.", List.of(), null);
        }
        if (!recheck.allowed()) {
            store.finish(id, Status.BLOCKED, null, reasons(recheck.blocks()), clock.instant());
            return record(p, "confirmed", new Decision(HttpStatus.UNPROCESSABLE_ENTITY, id, Status.BLOCKED,
                    "The transfer policy blocked this proposal when it was re-checked.", recheck.decisions(), null));
        }
        return send(caller, p, recheck.decisions(), false);
    }

    /** Makes the transfer call for a proposal this request has claimed (status CONFIRMING). */
    private Decision send(AuthenticatedUser caller, Proposal p, List<GuardDecision> decisions, boolean retry) {
        UUID id = p.id();
        try {
            Transaction tx = transfers.transfer(caller.bearerToken(), id.toString(), p.fromAccountId(),
                    p.toAccountId(), p.amount(), p.memo());
            store.finish(id, Status.CONFIRMED, tx == null ? null : tx.id(), null, clock.instant());
            return record(p, "confirmed", new Decision(HttpStatus.OK, id, Status.CONFIRMED, "Transfer completed.",
                    decisions, tx));
        } catch (HttpClientErrorException e) {
            if (retry && !REFUSED_AFTER_KEY_CHECK.contains(e.getStatusCode().value())) {
                return outcomeUnknown(p, e, decisions);
            }
            store.finish(id, Status.FAILED, null, e.getStatusCode() + " " + e.getResponseBodyAsString(), clock.instant());
            return record(p, "confirmed", new Decision(HttpStatus.UNPROCESSABLE_ENTITY, id, Status.FAILED,
                    "transaction-service refused the transfer: " + e.getResponseBodyAsString(), decisions, null));
        } catch (RuntimeException e) {
            // Timeout, connection reset, 5xx or an unreadable reply: the transfer may have committed.
            return outcomeUnknown(p, e, decisions);
        }
    }

    private Decision outcomeUnknown(Proposal p, RuntimeException e, List<GuardDecision> decisions) {
        log.warn("Transfer for proposal {} has an unknown outcome: {}", p.id(), e.toString());
        store.markOutcomeUnknown(p.id(), clock.instant());
        return record(p, "confirmed", new Decision(HttpStatus.BAD_GATEWAY, p.id(), Status.OUTCOME_UNKNOWN,
                OUTCOME_UNKNOWN_MESSAGE, decisions, null));
    }

    public Decision reject(AuthenticatedUser caller, UUID id) {
        Instant now = clock.instant();
        var found = load(caller, id, now);
        if (found.isEmpty()) {
            return new Decision(HttpStatus.NOT_FOUND, id, null, "Proposal not found.", List.of(), null);
        }
        Decision early = notDecidable(found.get(), now);
        if (early != null) {
            return early;
        }
        if (!store.claim(id, caller.userId(), Status.REJECTED, now)) {
            return lostRace(caller, id, now);
        }
        return record(found.get(), "rejected",
                new Decision(HttpStatus.OK, id, Status.REJECTED, "Proposal rejected. No money moved.", List.of(), null));
    }

    /** The caller's proposal, with a claim abandoned by a crashed confirm turned into OUTCOME_UNKNOWN first. */
    private Optional<Proposal> load(AuthenticatedUser caller, UUID id, Instant now) {
        var found = store.findForUser(id, caller.userId());
        if (found.isPresent() && found.get().status() == Status.CONFIRMING) {
            store.markStaleClaimOutcomeUnknown(id, now.minus(claimTimeout));
            return store.findForUser(id, caller.userId());
        }
        return found;
    }

    /** Another request got there first, or the proposal expired in between. */
    private Decision lostRace(AuthenticatedUser caller, UUID id, Instant now) {
        Proposal current = load(caller, id, now).orElseThrow();
        Decision d = notDecidable(current, now);
        return d != null ? d
                : new Decision(HttpStatus.CONFLICT, id, current.status(), "Proposal is being decided by another request.",
                        List.of(), null);
    }

    /** Returns why a proposal cannot be confirmed or rejected as a new decision now, or null if it can. */
    private Decision notDecidable(Proposal p, Instant now) {
        return switch (p.status()) {
            case AWAITING_CONFIRMATION -> {
                if (now.isBefore(p.expiresAt())) {
                    yield null;
                }
                store.markExpired(p.id(), now);
                yield new Decision(HttpStatus.GONE, p.id(), Status.EXPIRED, "Proposal expired at " + p.expiresAt() + ".",
                        List.of(), null);
            }
            case OUTCOME_UNKNOWN -> new Decision(HttpStatus.CONFLICT, p.id(), p.status(), OUTCOME_UNKNOWN_MESSAGE,
                    List.of(), null);
            case CONFIRMING -> new Decision(HttpStatus.CONFLICT, p.id(), p.status(),
                    "Proposal is being confirmed by another request.", List.of(), null);
            case EXPIRED -> new Decision(HttpStatus.GONE, p.id(), p.status(),
                    "Proposal is already EXPIRED; each proposal can be used once.", List.of(), null);
            default -> new Decision(HttpStatus.CONFLICT, p.id(), p.status(),
                    "Proposal is already " + p.status() + "; each proposal can be used once.", List.of(), null);
        };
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
