package com.financeflow.transaction.service;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

import com.financeflow.transaction.dto.DepositRequest;
import com.financeflow.transaction.dto.PagedResponse;
import com.financeflow.transaction.dto.TransactionDto;
import com.financeflow.transaction.model.Account;
import com.financeflow.transaction.model.AccountType;
import com.financeflow.transaction.repository.AccountRepository;
import com.financeflow.transaction.support.PostgresIntegrationTest;

/**
 * Listing must only ever return the caller's own transactions (#21).
 */
class TransactionListingPostgresTest extends PostgresIntegrationTest {

    @Autowired
    private TransactionService transactionService;

    @Autowired
    private AccountRepository accountRepository;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Test
    void userWithNoAccountsSeesNoTransactions() {
        UUID someoneElse = UUID.randomUUID();
        deposit(createAccount(someoneElse, true), someoneElse, "42.00");

        PagedResponse<TransactionDto> page = list(UUID.randomUUID(), null, null);

        assertThat(page.getContent()).isEmpty();
        assertThat(page.getTotalElements()).isZero();
    }

    @Test
    void userWhoseAccountsAreAllClosedSeesNoTransactions() {
        UUID someoneElse = UUID.randomUUID();
        deposit(createAccount(someoneElse, true), someoneElse, "42.00");
        UUID closedOut = UUID.randomUUID();
        createAccount(closedOut, false);

        assertThat(list(closedOut, null, null).getContent()).isEmpty();
    }

    @Test
    void endDateIncludesThatDayAndNothingAfterIt() {
        UUID user = UUID.randomUUID();
        Account account = createAccount(user, true);
        UUID onEndDay = deposit(account, user, "1.00").getId();
        UUID nextMidnight = deposit(account, user, "2.00").getId();
        jdbcTemplate.update("UPDATE transactions SET created_at = '2026-11-30T23:59:59Z' WHERE id = ?", onEndDay);
        jdbcTemplate.update("UPDATE transactions SET created_at = '2026-12-01T00:00:00Z' WHERE id = ?", nextMidnight);

        PagedResponse<TransactionDto> november = list(user, LocalDate.parse("2026-11-01"), LocalDate.parse("2026-11-30"));

        assertThat(november.getContent()).extracting(TransactionDto::getId).containsExactly(onEndDay);
    }

    private PagedResponse<TransactionDto> list(UUID userId, LocalDate start, LocalDate end) {
        return transactionService.listTransactions(null, userId, 0, 100, start, end, null, null);
    }

    private TransactionDto deposit(Account account, UUID userId, String amount) {
        return transactionService.deposit(DepositRequest.builder()
                .accountId(account.getId())
                .amount(new BigDecimal(amount))
                .build(), userId);
    }

    private Account createAccount(UUID userId, boolean active) {
        return accountRepository.save(Account.builder()
                .userId(userId)
                .accountNumber("L" + UUID.randomUUID().toString().substring(0, 18))
                .accountType(AccountType.CHECKING)
                .balance(BigDecimal.ZERO)
                .isActive(active)
                .build());
    }
}
