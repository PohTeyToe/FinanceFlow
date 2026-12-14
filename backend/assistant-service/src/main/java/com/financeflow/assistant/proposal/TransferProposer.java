package com.financeflow.assistant.proposal;

import java.time.Clock;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;

import org.springframework.stereotype.Service;

import com.financeflow.assistant.bank.AccountDirectory;
import com.financeflow.assistant.bank.AccountRecord;
import com.financeflow.assistant.config.AssistantProperties;
import com.financeflow.assistant.guard.TransferPolicy;
import com.financeflow.assistant.guard.TransferPolicyService;
import com.financeflow.assistant.proposal.Proposal.Status;
import com.financeflow.assistant.security.AuthenticatedUser;

/**
 * What the proposeTransfer tool calls. Runs the policy and, if every rule
 * allows it, stores a proposal. It cannot confirm or execute anything.
 */
@Service
public class TransferProposer {

    public record Outcome(TransferPolicy.Result policy, Proposal proposal) {
    }

    private final TransferPolicyService policy;
    private final AccountDirectory directory;
    private final ProposalStore store;
    private final AssistantProperties props;
    private final Clock clock;

    public TransferProposer(TransferPolicyService policy, AccountDirectory directory, ProposalStore store,
            AssistantProperties props, Clock clock) {
        this.policy = policy;
        this.directory = directory;
        this.store = store;
        this.props = props;
        this.clock = clock;
    }

    /**
     * Turns what the model passed (an account id or an account number) into an
     * account id. Resolving a number says nothing about whether money may go
     * there; the policy still decides.
     */
    public Optional<UUID> resolveAccount(String ref) {
        if (ref == null || ref.isBlank()) {
            return Optional.empty();
        }
        String r = ref.trim();
        if (UUID_FORM.matcher(r).matches()) {
            return Optional.of(UUID.fromString(r));
        }
        return directory.findByNumber(r).map(AccountRecord::id);
    }

    private static final java.util.regex.Pattern UUID_FORM = java.util.regex.Pattern
            .compile("[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}");

    public Outcome propose(AuthenticatedUser caller, TransferPolicy.Request request, String userMessage, UUID traceId) {
        TransferPolicy.Result result = policy.evaluate(caller, request, userMessage);
        if (!result.allowed()) {
            return new Outcome(result, null);
        }
        Instant now = clock.instant();
        Proposal p = new Proposal(UUID.randomUUID(), caller.userId(), request.fromAccountId(), request.toAccountId(),
                request.amount(), blankToNull(request.memo()), Status.AWAITING_CONFIRMATION, userMessage, traceId,
                null, null, now, now.plus(props.transfer().proposalTtl()), null);
        store.insert(p);
        return new Outcome(result, p);
    }

    private static String blankToNull(String s) {
        return s == null || s.isBlank() ? null : (s.length() > 500 ? s.substring(0, 500) : s);
    }
}
