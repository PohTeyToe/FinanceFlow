package com.financeflow.transaction.dto;

import java.math.BigDecimal;
import java.util.UUID;

import com.fasterxml.jackson.annotation.JsonAlias;
import com.financeflow.transaction.model.MoneyMove;
import com.financeflow.transaction.model.TransactionType;

import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.NotNull;

/** The original action and its money fields. No note or category is needed to look it up. */
public record SettlementRequest(
        @NotNull String action,
        @NotNull @JsonAlias("fromAccountId") UUID accountId,
        UUID toAccountId,
        @NotNull @DecimalMin("0.01") @DecimalMax("1000000.00") @Digits(integer = 7, fraction = 2) BigDecimal amount
) {
    public MoneyMove movement() {
        TransactionType type = switch (action) {
            case "deposit" -> TransactionType.DEPOSIT;
            case "withdraw" -> TransactionType.WITHDRAWAL;
            case "transfer" -> TransactionType.TRANSFER_OUT;
            default -> throw new IllegalArgumentException("Unknown action");
        };
        if ((type == TransactionType.TRANSFER_OUT) != (toAccountId != null)) {
            throw new IllegalArgumentException("Only transfers require a destination account");
        }
        return new MoneyMove(type, accountId, toAccountId, amount, null, null);
    }
}
