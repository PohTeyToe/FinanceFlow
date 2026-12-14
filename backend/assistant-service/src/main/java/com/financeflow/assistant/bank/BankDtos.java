package com.financeflow.assistant.bank;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;

/** The JSON shapes the existing services return, trimmed to what the assistant uses. */
public final class BankDtos {

    private BankDtos() {
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record AccountSummary(UUID id, String accountNumber, String accountType, String accountName,
            BigDecimal balance) {
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Transaction(UUID id, UUID accountId, String transactionType, BigDecimal amount,
            BigDecimal balanceAfter, String currency, String category, String description,
            UUID recipientAccountId, String referenceNumber, String status, Instant createdAt) {
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record TransactionPage(List<Transaction> content, int page, int size, long totalElements,
            int totalPages) {
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record CategorySpending(String category, BigDecimal amount, BigDecimal percentage,
            Long transactionCount) {
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record SpendingByCategory(LocalDate startDate, LocalDate endDate, BigDecimal totalSpending,
            List<CategorySpending> categories) {
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record MonthlyData(String month, BigDecimal income, BigDecimal expenses, BigDecimal netSavings) {
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record MonthlyTrend(Integer numberOfMonths, List<MonthlyData> months) {
    }

    /** Filters for GET /api/transactions; null means "not set". */
    public record TransactionQuery(UUID accountId, LocalDate startDate, LocalDate endDate, String type,
            String category, Integer page, Integer size) {
    }
}
