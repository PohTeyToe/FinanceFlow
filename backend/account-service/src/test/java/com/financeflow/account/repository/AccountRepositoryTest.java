package com.financeflow.account.repository;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.orm.jpa.DataJpaTest;
import org.springframework.boot.test.autoconfigure.orm.jpa.TestEntityManager;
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
    void lockingLookupFindsOnlyTheOwnersAccount() {
        UUID owner = UUID.randomUUID();
        UUID id = persistAccount(owner, new BigDecimal("0.00")).getId();

        assertThat(accountRepository.findByIdAndUserIdForUpdate(id, owner)).isPresent();
        assertThat(accountRepository.findByIdAndUserIdForUpdate(id, UUID.randomUUID())).isEmpty();
    }
}
