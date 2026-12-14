package com.financeflow.analytics.repository;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.cache.test.autoconfigure.AutoConfigureCache;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;
import org.springframework.boot.jpa.test.autoconfigure.TestEntityManager;
import org.springframework.test.context.ActiveProfiles;

import com.financeflow.analytics.model.Transaction;
import com.financeflow.analytics.model.TransactionStatus;
import com.financeflow.analytics.model.TransactionType;

/**
 * Real JPQL against H2. The service passes the start of the day after the range as the
 * end bound, so the queries must treat it as exclusive.
 */
@DataJpaTest
@AutoConfigureCache // Boot 4 slices no longer add a no-op CacheManager for @EnableCaching
@ActiveProfiles("test")
class TransactionRepositoryTest {

    @Autowired
    private TransactionRepository transactionRepository;

    @Autowired
    private TestEntityManager entityManager;

    @Test
    void aWithdrawalAtMidnightCountsOnlyInTheMonthItStarts() {
        UUID accountId = UUID.randomUUID();
        withdrawal(accountId, "10.00", "2026-11-30T23:59:59Z");
        withdrawal(accountId, "25.00", "2026-12-01T00:00:00Z");

        Instant novStart = Instant.parse("2026-11-01T00:00:00Z");
        Instant decStart = Instant.parse("2026-12-01T00:00:00Z");
        Instant janStart = Instant.parse("2027-01-01T00:00:00Z");

        assertThat(transactionRepository.getTotalSpendingForAccount(accountId, novStart, decStart))
                .isEqualByComparingTo("10.00");
        assertThat(transactionRepository.getTotalSpendingForAccount(accountId, decStart, janStart))
                .isEqualByComparingTo("25.00");
    }

    private void withdrawal(UUID accountId, String amount, String at) {
        // Read-only entity in this service: ids come from transaction-service, so set one here
        entityManager.persistAndFlush(Transaction.builder()
                .id(UUID.randomUUID())
                .accountId(accountId)
                .transactionType(TransactionType.WITHDRAWAL)
                .amount(new BigDecimal(amount))
                .balanceAfter(BigDecimal.ZERO)
                .currency("USD")
                .category("Food")
                .referenceNumber("TXN-" + UUID.randomUUID().toString().substring(0, 20))
                .status(TransactionStatus.COMPLETED)
                .createdAt(Instant.parse(at))
                .build());
    }
}
