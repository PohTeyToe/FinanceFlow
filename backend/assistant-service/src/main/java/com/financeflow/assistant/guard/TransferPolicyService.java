package com.financeflow.assistant.guard;

import java.util.List;

import org.springframework.stereotype.Service;

import com.financeflow.assistant.bank.AccountDirectory;
import com.financeflow.assistant.bank.AccountRecord;
import com.financeflow.assistant.bank.BankDtos.AccountSummary;
import com.financeflow.assistant.bank.BankReadClient;
import com.financeflow.assistant.config.AssistantProperties;
import com.financeflow.assistant.security.AuthenticatedUser;

/**
 * Gathers the facts {@link TransferPolicy} needs, using the caller's own token. If a fact cannot be gathered
 * (account-service or the database is down) it throws rather than deciding: that is an outage, not a policy
 * decision, and callers must treat it as "nothing was checked".
 */
@Service
public class TransferPolicyService {

    private static final org.slf4j.Logger log = org.slf4j.LoggerFactory.getLogger(TransferPolicyService.class);

    private final BankReadClient bank;
    private final AccountDirectory directory;
    private final AssistantProperties props;

    public TransferPolicyService(BankReadClient bank, AccountDirectory directory, AssistantProperties props) {
        this.bank = bank;
        this.directory = directory;
        this.props = props;
    }

    public TransferPolicy.Result evaluate(AuthenticatedUser caller, TransferPolicy.Request request, String userMessage) {
        List<AccountSummary> callerAccounts = bank.listAccounts(caller.bearerToken());
        var destination = request.toAccountId() == null ? java.util.Optional.<AccountRecord>empty()
                : directory.find(request.toAccountId());
        if (destination.isEmpty() || !destination.get().active()) {
            // The caller only sees "not found or not open"; keep the precise cause here.
            log.info("Transfer policy for user {}: destination {} {}", caller.userId(), request.toAccountId(),
                    request.toAccountId() == null ? "did not resolve to an account"
                            : destination.isEmpty() ? "does not exist" : "is closed");
        }
        return TransferPolicy.evaluate(new TransferPolicy.Inputs(request, callerAccounts == null ? List.of() : callerAccounts,
                destination, userMessage, props.transfer().perTransferLimit()));
    }
}
