package com.financeflow.transaction.model;

import java.math.BigDecimal;
import java.util.Objects;
import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Embeddable;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;

/** The original request, including the optional details recorded on the receipt. */
@Embeddable
public record MoneyMove(
        @Enumerated(EnumType.STRING) @Column(length = 20) TransactionType transactionType,
        UUID accountId,
        UUID recipientAccountId,
        @Column(precision = 15, scale = 2) BigDecimal amount,
        @Column(length = 50) String category,
        @Column(length = 500) String description
) {
    public MoneyMove {
        amount = amount.setScale(2);
    }

    /** A retry can have a different note or category. Only the money movement identifies it. */
    public boolean sameMovement(MoneyMove other) {
        return transactionType == other.transactionType
                && accountId.equals(other.accountId)
                && Objects.equals(recipientAccountId, other.recipientAccountId)
                && amount.compareTo(other.amount) == 0;
    }

    public static MoneyMove from(Transaction receipt) {
        return new MoneyMove(receipt.getTransactionType(), receipt.getAccountId(), receipt.getRecipientAccountId(),
                receipt.getAmount(), receipt.getCategory(), receipt.getDescription());
    }
}
