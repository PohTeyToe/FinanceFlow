package com.financeflow.analytics.repository;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.cache.test.autoconfigure.AutoConfigureCache;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;
import org.springframework.boot.jdbc.test.autoconfigure.AutoConfigureTestDatabase;
import org.springframework.boot.jpa.test.autoconfigure.TestEntityManager;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.postgresql.PostgreSQLContainer;

import com.financeflow.analytics.model.Account;
import com.financeflow.analytics.model.AccountType;
import com.financeflow.analytics.model.Transaction;
import com.financeflow.analytics.model.TransactionStatus;
import com.financeflow.analytics.model.TransactionType;

/**
 * The analytics queries against real PostgreSQL, the database they run on.
 *
 * <p>The service passes the start of the day after the range as the end bound, so the queries
 * must treat it as exclusive. A transfer between two of the same user's accounts is neither
 * spending nor income; a transfer to or from someone else's account is (#50).
 */
@DataJpaTest
@AutoConfigureTestDatabase(replace = AutoConfigureTestDatabase.Replace.NONE)
@AutoConfigureCache // Boot 4 slices no longer add a no-op CacheManager for @EnableCaching
@ActiveProfiles("test")
class TransactionRepositoryTest {

    // Same major version as docker-compose.yml; one container per JVM, removed by Ryuk on exit
    private static final PostgreSQLContainer POSTGRES = new PostgreSQLContainer("postgres:19-alpine");

    static {
        POSTGRES.start();
    }

    @DynamicPropertySource
    static void postgresProperties(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", POSTGRES::getJdbcUrl);
        registry.add("spring.datasource.username", POSTGRES::getUsername);
        registry.add("spring.datasource.password", POSTGRES::getPassword);
        registry.add("spring.datasource.driver-class-name", POSTGRES::getDriverClassName);
    }

    private static final Instant OCT = Instant.parse("2026-10-01T00:00:00Z");
    private static final Instant NOV = Instant.parse("2026-11-01T00:00:00Z");

    @Autowired
    private TransactionRepository transactionRepository;

    @Autowired
    private TestEntityManager entityManager;

    private UUID maya;
    private Account checking;
    private Account savings;
    private Account someoneElses;

    @BeforeEach
    void accounts() {
        maya = UUID.randomUUID();
        checking = account(maya, AccountType.CHECKING);
        savings = account(maya, AccountType.SAVINGS);
        someoneElses = account(UUID.randomUUID(), AccountType.CHECKING);
    }

    @Test
    void aWithdrawalAtMidnightCountsOnlyInTheMonthItStarts() {
        transaction(checking, TransactionType.WITHDRAWAL, "10.00", "Food", null, "2026-11-30T23:59:59Z");
        transaction(checking, TransactionType.WITHDRAWAL, "25.00", "Food", null, "2026-12-01T00:00:00Z");

        Instant decStart = Instant.parse("2026-12-01T00:00:00Z");
        Instant janStart = Instant.parse("2027-01-01T00:00:00Z");

        assertThat(transactionRepository.getTotalSpendingForAccount(checking.getId(), NOV, decStart))
                .isEqualByComparingTo("10.00");
        assertThat(transactionRepository.getTotalSpendingForAccount(checking.getId(), decStart, janStart))
                .isEqualByComparingTo("25.00");
    }

    @Test
    void aTransferToTheUsersOwnAccountIsNotSpendingButATransferToSomeoneElseIs() {
        octoberWithTransfers();

        assertThat(transactionRepository.getTotalSpendingForUser(maya, OCT, NOV)).isEqualByComparingTo("150.00");
        assertThat(transactionRepository.getTotalSpendingForAccount(checking.getId(), OCT, NOV))
                .isEqualByComparingTo("150.00");

        List<Object[]> byCategory = transactionRepository.getSpendingByCategoryForUser(maya, OCT, NOV);
        assertThat(byCategory).hasSize(2);
        assertThat(byCategory.get(0)).containsExactly("Food", new BigDecimal("100.00"), 1L);
        assertThat(byCategory.get(1)).containsExactly("Transfer", new BigDecimal("50.00"), 1L);
        assertThat(transactionRepository.getSpendingByCategoryForAccount(checking.getId(), OCT, NOV)).hasSize(2);

        // The $400 own-account transfer would otherwise make "Transfer" the top category
        assertThat(transactionRepository.getTopSpendingCategoryForUser(maya, OCT, NOV)).isEqualTo("Food");
    }

    @Test
    void aTransferFromTheUsersOwnAccountIsNotIncomeButOneFromSomeoneElseIs() {
        octoberWithTransfers();

        assertThat(transactionRepository.getTotalIncomeForUser(maya, OCT, NOV)).isEqualByComparingTo("800.00");
        assertThat(onlyRow(transactionRepository.getIncomeVsExpensesForUser(maya, OCT, NOV)))
                .containsExactly(money("800.00"), money("150.00"));
        assertThat(onlyRow(transactionRepository.getIncomeVsExpensesForAccount(savings.getId(), OCT, NOV)))
                .containsExactly(money("0"), money("0"));
    }

    @Test
    void theMonthlyTrendLeavesOutOwnAccountTransfers() {
        octoberWithTransfers();

        // year, month, income, expenses
        assertThat(onlyRow(transactionRepository.getMonthlyTrendForUser(maya, OCT)))
                .containsExactly(money("2026"), money("10"), money("800.00"), money("150.00"));
        assertThat(onlyRow(transactionRepository.getMonthlyTrendForAccount(checking.getId(), OCT)))
                .containsExactly(money("2026"), money("10"), money("800.00"), money("150.00"));
        assertThat(onlyRow(transactionRepository.getMonthlyTrendForAccount(savings.getId(), OCT)))
                .containsExactly(money("2026"), money("10"), money("0"), money("0"));
    }

    /** The single row of an aggregate query, as amounts at two decimal places so 0 equals 0.00. */
    private static List<BigDecimal> onlyRow(List<Object[]> rows) {
        assertThat(rows).hasSize(1);
        return Arrays.stream(rows.getFirst()).map(v -> new BigDecimal(v.toString()).setScale(2)).toList();
    }

    private static BigDecimal money(String amount) {
        return new BigDecimal(amount).setScale(2);
    }

    /**
     * Maya buys $100 of food, moves $400 from checking to savings, sends $50 to another
     * customer and receives $800 from them. Both legs of each transfer are stored, as
     * transaction-service does: the recipient column names the account on the other side.
     */
    private void octoberWithTransfers() {
        transaction(checking, TransactionType.WITHDRAWAL, "100.00", "Food", null, "2026-10-03T12:00:00Z");
        transaction(checking, TransactionType.TRANSFER_OUT, "400.00", "Transfer", savings, "2026-10-16T09:00:00Z");
        transaction(savings, TransactionType.TRANSFER_IN, "400.00", "Transfer", checking, "2026-10-16T09:00:00Z");
        transaction(checking, TransactionType.TRANSFER_OUT, "50.00", "Transfer", someoneElses, "2026-10-20T09:00:00Z");
        transaction(someoneElses, TransactionType.TRANSFER_IN, "50.00", "Transfer", checking, "2026-10-20T09:00:00Z");
        transaction(someoneElses, TransactionType.TRANSFER_OUT, "800.00", "Transfer", checking, "2026-10-28T18:00:00Z");
        transaction(checking, TransactionType.TRANSFER_IN, "800.00", "Transfer", someoneElses, "2026-10-28T18:00:00Z");
    }

    private Account account(UUID userId, AccountType type) {
        // Read-only entities in this service: ids come from the owning services, so set them here
        Instant now = Instant.now();
        return entityManager.persistAndFlush(Account.builder()
                .id(UUID.randomUUID())
                .userId(userId)
                .accountNumber("ACC-" + UUID.randomUUID().toString().substring(0, 12))
                .accountType(type)
                .balance(BigDecimal.ZERO)
                .currency("USD")
                .isActive(true)
                .createdAt(now)
                .updatedAt(now)
                .build());
    }

    private void transaction(Account account, TransactionType type, String amount, String category,
            Account otherSide, String at) {
        entityManager.persistAndFlush(Transaction.builder()
                .id(UUID.randomUUID())
                .accountId(account.getId())
                .transactionType(type)
                .amount(new BigDecimal(amount))
                .balanceAfter(BigDecimal.ZERO)
                .currency("USD")
                .category(category)
                .recipientAccountId(otherSide == null ? null : otherSide.getId())
                .referenceNumber("TXN-" + UUID.randomUUID().toString().substring(0, 20))
                .status(TransactionStatus.COMPLETED)
                .createdAt(Instant.parse(at))
                .build());
    }
}
