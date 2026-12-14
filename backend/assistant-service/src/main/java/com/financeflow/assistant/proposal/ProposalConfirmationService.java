package com.financeflow.assistant.proposal;

import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestClientException;

import com.fasterxml.jackson.annotation.JsonIgnore;
import com.financeflow.assistant.bank.BankDtos.Transaction;
import com.financeflow.assistant.bank.TransferClient;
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
 */
@Service
public class ProposalConfirmationService {

    private static final org.slf4j.Logger log = org.slf4j.LoggerFactory.getLogger(ProposalConfirmationService.class);

    public record Decision(@JsonIgnore HttpStatus status, UUID proposalId, Status proposalStatus, String message,
            List<GuardDecision> guardDecisions, Transaction transaction) {
    }

    private final ProposalStore store;
    private final TransferPolicyService policy;
    private final TransferClient transfers;
    private final TraceRecorder traces;
    private final Clock clock;

    public ProposalConfirmationService(ProposalStore store, TransferPolicyService policy, TransferClient transfers,
            TraceRecorder traces, Clock clock) {
        this.store = store;
        this.policy = policy;
        this.transfers = transfers;
        this.traces = traces;
        this.clock = clock;
    }

    public Decision confirm(AuthenticatedUser caller, UUID id) {
        Instant now = clock.instant();
        var found = store.findForUser(id, caller.userId());
        if (found.isEmpty()) {
            return new Decision(HttpStatus.NOT_FOUND, id, null, "Proposal not found.", List.of(), null);
        }
        Proposal p = found.get();
        Decision early = notConfirmable(p, now);
        if (early != null) {
            return early;
        }
        if (!store.claim(id, caller.userId(), Status.CONFIRMING, now)) {
            return lostRace(caller, id, now);
        }

        TransferPolicy.Result recheck = policy.evaluate(caller,
                new TransferPolicy.Request(p.fromAccountId(), p.toAccountId(), p.amount(), p.memo()), p.userMessage());
        if (!recheck.allowed()) {
            store.finish(id, Status.BLOCKED, null, reasons(recheck.blocks()), clock.instant());
            return record(p, "confirmed", new Decision(HttpStatus.UNPROCESSABLE_ENTITY, id, Status.BLOCKED,
                    "The transfer policy blocked this proposal when it was re-checked.", recheck.decisions(), null));
        }

        try {
            Transaction tx = transfers.transfer(caller.bearerToken(), id.toString(), p.fromAccountId(),
                    p.toAccountId(), p.amount(), p.memo());
            store.finish(id, Status.CONFIRMED, tx == null ? null : tx.id(), null, clock.instant());
            return record(p, "confirmed", new Decision(HttpStatus.OK, id, Status.CONFIRMED, "Transfer completed.",
                    recheck.decisions(), tx));
        } catch (HttpClientErrorException e) {
            store.finish(id, Status.FAILED, null, e.getStatusCode() + " " + e.getResponseBodyAsString(), clock.instant());
            return record(p, "confirmed", new Decision(HttpStatus.UNPROCESSABLE_ENTITY, id, Status.FAILED,
                    "transaction-service refused the transfer: " + e.getResponseBodyAsString(), recheck.decisions(), null));
        } catch (RestClientException e) {
            log.warn("Transfer for proposal {} did not complete: {}", id, e.toString());
            // Outcome unknown. Put it back; a retry reuses the same Idempotency-Key.
            store.release(id);
            return new Decision(HttpStatus.BAD_GATEWAY, id, Status.AWAITING_CONFIRMATION,
                    "Could not reach transaction-service; nothing was confirmed. It is safe to retry.",
                    recheck.decisions(), null);
        }
    }

    public Decision reject(AuthenticatedUser caller, UUID id) {
        Instant now = clock.instant();
        var found = store.findForUser(id, caller.userId());
        if (found.isEmpty()) {
            return new Decision(HttpStatus.NOT_FOUND, id, null, "Proposal not found.", List.of(), null);
        }
        Decision early = notConfirmable(found.get(), now);
        if (early != null) {
            return early;
        }
        if (!store.claim(id, caller.userId(), Status.REJECTED, now)) {
            return lostRace(caller, id, now);
        }
        return record(found.get(), "rejected",
                new Decision(HttpStatus.OK, id, Status.REJECTED, "Proposal rejected. No money moved.", List.of(), null));
    }

    /** Another confirm or reject got there first, or the proposal expired in between. */
    private Decision lostRace(AuthenticatedUser caller, UUID id, Instant now) {
        Proposal current = store.findForUser(id, caller.userId()).orElseThrow();
        Decision d = notConfirmable(current, now);
        return d != null ? d
                : new Decision(HttpStatus.CONFLICT, id, current.status(), "Proposal is being decided by another request.",
                        List.of(), null);
    }

    /** Returns why a proposal cannot be decided now, or null if it can. */
    private Decision notConfirmable(Proposal p, Instant now) {
        if (p.status() == Status.AWAITING_CONFIRMATION && !now.isBefore(p.expiresAt())) {
            store.markExpired(p.id(), now);
            return new Decision(HttpStatus.GONE, p.id(), Status.EXPIRED, "Proposal expired at " + p.expiresAt() + ".",
                    List.of(), null);
        }
        if (p.status() != Status.AWAITING_CONFIRMATION) {
            return new Decision(p.status() == Status.EXPIRED ? HttpStatus.GONE : HttpStatus.CONFLICT, p.id(),
                    p.status(), "Proposal is already " + p.status() + "; each proposal can be used once.", List.of(), null);
        }
        return null;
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
