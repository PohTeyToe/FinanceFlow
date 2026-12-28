package com.financeflow.account.repository;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;
import org.springframework.boot.jpa.test.autoconfigure.TestEntityManager;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;

import com.financeflow.account.config.JpaAuditConfig;
import com.financeflow.account.model.Account;
import com.financeflow.account.model.AccountType;

/**
 * Runs the real queries and entity mapping against H2, not mocks.
 */
@DataJpaTest
@ActiveProfiles("test")
@Import(JpaAuditConfig.class)
class AccountRepositoryTest {

    @Autowired
    private AccountRepository accountRepository;

    @Autowired
    private TestEntityManager entityManager;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    private Account persistAccount(UUID userId, BigDecimal balance) {
        Account account = Account.builder()
                .userId(userId)
                .accountNumber("CHK-" + UUID.randomUUID().toString().substring(0, 8))
                .accountType(AccountType.CHECKING)
                .accountName("Everyday")
                .balance(balance)
                .build();
        Account saved = entityManager.persistAndFlush(account);
        entityManager.clear();
        return saved;
    }

    @Test
    void renamingAnAccountDoesNotOverwriteABalanceChangedSinceItWasRead() {
        UUID userId = UUID.randomUUID();
        UUID id = persistAccount(userId, new BigDecimal("100.00")).getId();

        // account-service reads the row (balance 100.00) ...
        Account account = accountRepository.findById(id).orElseThrow();

        // ... transaction-service moves money on the same row ...
        jdbcTemplate.update("UPDATE accounts SET balance = 150.00 WHERE id = ?", id);

        // ... and account-service saves a rename. Writing every column put 100.00 back.
        account.setAccountName("Renamed");
        accountRepository.saveAndFlush(account);
        entityManager.clear();

        BigDecimal balance = jdbcTemplate.queryForObject(
                "SELECT balance FROM accounts WHERE id = ?", BigDecimal.class, id);
        assertThat(balance).isEqualByComparingTo("150.00");
        assertThat(accountRepository.findById(id).orElseThrow().getAccountName()).isEqualTo("Renamed");
    }

    @Test
    void accountsKeepTheirOrderWhenABalanceChanges() {
        UUID owner = UUID.randomUUID();
        Instant opened = Instant.parse("2026-01-01T00:00:00Z");
        List<UUID> oldestFirst = new ArrayList<>();
        // Written newest first, so neither the order of writing nor the ids give the right answer by chance.
        for (int day = 5; day > 0; day--) {
            UUID id = persistAccount(owner, new BigDecimal("40.00")).getId();
            jdbcTemplate.update("UPDATE accounts SET created_at = ? WHERE id = ?",
                    Timestamp.from(opened.plusSeconds(day * 86_400L)), id);
            oldestFirst.add(0, id);
        }

        for (UUID paid : oldestFirst) {
            jdbcTemplate.update("UPDATE accounts SET balance = balance - 10 WHERE id = ?", paid);
            entityManager.clear();
            assertThat(accountRepository.findByUserIdAndIsActiveTrueOrderByCreatedAtAscIdAsc(owner))
                    .extracting(Account::getId).containsExactlyElementsOf(oldestFirst);
        }
    }

    @Test
    void lockingLookupFindsOnlyTheOwnersAccount() {
        UUID owner = UUID.randomUUID();
        UUID id = persistAccount(owner, new BigDecimal("0.00")).getId();

        assertThat(accountRepository.findByIdAndUserIdForUpdate(id, owner)).isPresent();
        assertThat(accountRepository.findByIdAndUserIdForUpdate(id, UUID.randomUUID())).isEmpty();
    }
}
