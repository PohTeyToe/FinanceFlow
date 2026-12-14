package com.financeflow.assistant.bank;

import java.math.BigDecimal;
import java.util.Map;
import java.util.UUID;

import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

import com.financeflow.assistant.bank.BankDtos.Transaction;
import com.financeflow.assistant.config.AssistantProperties;

/**
 * The only code in this service that can move money. It is used by
 * {@code ProposalConfirmationService} when a person confirms a proposal, and
 * by nothing the model can reach.
 */
@Component
public class TransferClient {

    private final RestClient transactions;

    public TransferClient(RestClient.Builder builder, AssistantProperties props) {
        this.transactions = builder.clone().baseUrl(props.services().transactionUrl()).build();
    }

    public Transaction transfer(String token, String idempotencyKey, UUID from, UUID to, BigDecimal amount,
            String memo) {
        var body = new java.util.LinkedHashMap<String, Object>();
        body.put("fromAccountId", from);
        body.put("toAccountId", to);
        body.put("amount", amount);
        if (memo != null && !memo.isBlank()) {
            body.put("description", memo);
        }
        return transactions.post().uri("/api/transactions/transfer")
                .headers(h -> {
                    h.setBearerAuth(token);
                    h.set("Idempotency-Key", idempotencyKey);
                })
                .body(Map.copyOf(body))
                .retrieve().body(Transaction.class);
    }
}
