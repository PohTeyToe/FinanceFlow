package com.financeflow.assistant.bank;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

import org.springframework.core.ParameterizedTypeReference;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.util.UriBuilder;

import com.financeflow.assistant.bank.BankDtos.AccountSummary;
import com.financeflow.assistant.bank.BankDtos.MonthlyTrend;
import com.financeflow.assistant.bank.BankDtos.SpendingByCategory;
import com.financeflow.assistant.bank.BankDtos.Transaction;
import com.financeflow.assistant.bank.BankDtos.TransactionPage;
import com.financeflow.assistant.bank.BankDtos.TransactionQuery;
import com.financeflow.assistant.config.AssistantProperties;

/**
 * GET-only access to account, transaction and analytics services. Every call
 * carries the caller's own bearer token, so those services decide what the
 * caller may see. This class has no way to move money.
 */
@Component
public class BankReadClient {

    private static final ParameterizedTypeReference<List<AccountSummary>> ACCOUNT_LIST = new ParameterizedTypeReference<>() {
    };

    private final RestClient accounts;
    private final RestClient transactions;
    private final RestClient analytics;

    public BankReadClient(RestClient.Builder builder, AssistantProperties props) {
        this.accounts = builder.clone().baseUrl(props.services().accountUrl()).build();
        this.transactions = builder.clone().baseUrl(props.services().transactionUrl()).build();
        this.analytics = builder.clone().baseUrl(props.services().analyticsUrl()).build();
    }

    public List<AccountSummary> listAccounts(String token) {
        return accounts.get().uri("/api/accounts").headers(h -> h.setBearerAuth(token))
                .retrieve().body(ACCOUNT_LIST);
    }

    public TransactionPage listTransactions(String token, TransactionQuery q) {
        return transactions.get().uri(u -> {
            UriBuilder b = u.path("/api/transactions");
            queryParam(b, "accountId", q.accountId());
            queryParam(b, "startDate", q.startDate());
            queryParam(b, "endDate", q.endDate());
            queryParam(b, "type", q.type());
            queryParam(b, "category", q.category());
            queryParam(b, "page", q.page());
            queryParam(b, "size", q.size());
            return b.build();
        }).headers(h -> h.setBearerAuth(token)).retrieve().body(TransactionPage.class);
    }

    public Transaction getTransaction(String token, UUID id) {
        return transactions.get().uri("/api/transactions/{id}", id).headers(h -> h.setBearerAuth(token))
                .retrieve().body(Transaction.class);
    }

    public SpendingByCategory spendingByCategory(String token, UUID accountId, LocalDate start, LocalDate end) {
        return analytics.get().uri(u -> {
            UriBuilder b = u.path("/api/analytics/spending-by-category");
            queryParam(b, "accountId", accountId);
            queryParam(b, "startDate", start);
            queryParam(b, "endDate", end);
            return b.build();
        }).headers(h -> h.setBearerAuth(token)).retrieve().body(SpendingByCategory.class);
    }

    public MonthlyTrend monthlyTrend(String token, UUID accountId, int months) {
        return analytics.get().uri(u -> {
            UriBuilder b = u.path("/api/analytics/monthly-trend").queryParam("months", months);
            queryParam(b, "accountId", accountId);
            return b.build();
        }).headers(h -> h.setBearerAuth(token)).retrieve().body(MonthlyTrend.class);
    }

    private static void queryParam(UriBuilder b, String name, Object value) {
        if (value != null && !value.toString().isBlank()) {
            b.queryParam(name, value);
        }
    }
}
