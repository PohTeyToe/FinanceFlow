package com.financeflow.transaction.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

import com.financeflow.transaction.dto.TransactionDto;
import com.financeflow.transaction.dto.TransferRequest;
import com.financeflow.transaction.exception.IdempotencyKeyConflictException;
import com.financeflow.transaction.model.Account;
import com.financeflow.transaction.model.AccountType;
import com.financeflow.transaction.model.TransactionType;
import com.financeflow.transaction.repository.AccountRepository;
import com.financeflow.transaction.repository.TransactionRepository;
import com.financeflow.transaction.support.PostgresIntegrationTest;

/**
 * Issue #10: Idempotency-Key must be scoped to the caller and safe under concurrent retries.
 */
class TransferIdempotencyPostgresTest extends PostgresIntegrationTest {

    private static final BigDecimal START_BALANCE = new BigDecimal("1000.00");

    @Autowired
    private TransactionService transactionService;

    @Autowired
    private AccountRepository accountRepository;

    @Autowired
    private TransactionRepository transactionRepository;

    private ExecutorService pool;

    @BeforeEach
    void startPool() {
        pool = Executors.newFixedThreadPool(8);
    }

    @AfterEach
    void stopPool() {
        pool.shutdownNow();
    }

    @Test
    void sameKeyFromAnotherUserDoesNotReturnTheFirstUsersTransfer() {
        UUID alice = UUID.randomUUID();
        UUID bob = UUID.randomUUID();
        Account aliceFrom = createAccount(alice);
        Account aliceTo = createAccount(alice);
        Account bobFrom = createAccount(bob);
        Account bobTo = createAccount(bob);
        String key = "key-" + UUID.randomUUID();

        transactionService.transfer(transfer(aliceFrom, aliceTo, "10.00"), alice, key);
        TransactionDto bobResult = transactionService.transfer(transfer(bobFrom, bobTo, "25.00"), bob, key);

        assertThat(bobResult.getAccountId()).isEqualTo(bobFrom.getId());
        assertThat(bobResult.getAmount()).isEqualByComparingTo("25.00");
        assertThat(balance(bobFrom)).isEqualByComparingTo("975.00");
        assertThat(balance(aliceFrom)).isEqualByComparingTo("990.00");
    }

    @Test
    void concurrentRetriesWithSameKeyAllReturnTheFirstTransfer() throws Exception {
        UUID user = UUID.randomUUID();
        Account from = createAccount(user);
        Account to = createAccount(user);
        String key = "key-" + UUID.randomUUID();
        TransferRequest request = transfer(from, to, "10.00");

        List<Outcome> outcomes = runConcurrently(8, () -> transactionService.transfer(request, user, key));

        assertThat(outcomes).allSatisfy(o -> assertThat(o.error()).isNull());
        assertThat(outcomes.stream().map(o -> o.result().getId()).distinct()).hasSize(1);
        assertThat(balance(from)).isEqualByComparingTo("990.00");
        assertThat(balance(to)).isEqualByComparingTo("1010.00");
        assertThat(transferOutCount(from)).isEqualTo(1);
    }

    @Test
    void reusingKeyForADifferentTransferIsAConflict() {
        UUID user = UUID.randomUUID();
        Account from = createAccount(user);
        Account to = createAccount(user);
        Account other = createAccount(user);
        String key = "key-" + UUID.randomUUID();

        transactionService.transfer(transfer(from, to, "10.00"), user, key);

        assertThatThrownBy(() -> transactionService.transfer(transfer(from, to, "99.00"), user, key))
                .isInstanceOf(IdempotencyKeyConflictException.class);
        assertThatThrownBy(() -> transactionService.transfer(transfer(from, other, "10.00"), user, key))
                .isInstanceOf(IdempotencyKeyConflictException.class);
        assertThat(balance(from)).isEqualByComparingTo("990.00");
    }

    /**
     * Same key, same user, but no shared account, so the account locks do not serialize the
     * two requests. Whichever loses (lookup hit or unique-constraint race) must get a conflict.
     */
    @Test
    void sameKeyRacingOnUnrelatedAccountsIsAConflictNotAServerError() throws Exception {
        UUID user = UUID.randomUUID();
        for (int round = 0; round < 20; round++) {
            String key = "key-" + UUID.randomUUID();
            TransferRequest first = transfer(createAccount(user), createAccount(user), "1.00");
            TransferRequest second = transfer(createAccount(user), createAccount(user), "1.00");

            List<Outcome> outcomes = runConcurrently(List.of(
                    () -> transactionService.transfer(first, user, key),
                    () -> transactionService.transfer(second, user, key)));

            assertThat(outcomes).filteredOn(o -> o.error() == null).hasSize(1);
            assertThat(outcomes).filteredOn(o -> o.error() != null)
                    .singleElement()
                    .satisfies(o -> assertThat(o.error()).isInstanceOf(IdempotencyKeyConflictException.class));
        }
    }

    private record Outcome(TransactionDto result, Throwable error) {
    }

    private List<Outcome> runConcurrently(int copies, Callable<TransactionDto> task) throws Exception {
        List<Callable<TransactionDto>> tasks = new ArrayList<>();
        for (int i = 0; i < copies; i++) {
            tasks.add(task);
        }
        return runConcurrently(tasks);
    }

    private List<Outcome> runConcurrently(List<Callable<TransactionDto>> tasks) throws Exception {
        CountDownLatch start = new CountDownLatch(1);
        List<Future<Outcome>> futures = new ArrayList<>();
        for (Callable<TransactionDto> task : tasks) {
            futures.add(pool.submit(() -> {
                start.await();
                try {
                    return new Outcome(task.call(), null);
                } catch (Exception e) {
                    return new Outcome(null, e);
                }
            }));
        }
        start.countDown();
        List<Outcome> outcomes = new ArrayList<>();
        for (Future<Outcome> f : futures) {
            outcomes.add(f.get());
        }
        outcomes.stream().filter(o -> o.error() != null).limit(3)
                .forEach(o -> System.out.println("transfer failed: " + o.error()));
        return outcomes;
    }

    private TransferRequest transfer(Account from, Account to, String amount) {
        return TransferRequest.builder()
                .fromAccountId(from.getId())
                .toAccountId(to.getId())
                .amount(new BigDecimal(amount))
                .build();
    }

    private BigDecimal balance(Account account) {
        return accountRepository.findById(account.getId()).orElseThrow().getBalance();
    }

    private long transferOutCount(Account account) {
        return transactionRepository.findAll().stream()
                .filter(t -> t.getAccountId().equals(account.getId()))
                .filter(t -> t.getTransactionType() == TransactionType.TRANSFER_OUT)
                .count();
    }

    private Account createAccount(UUID userId) {
        return accountRepository.save(Account.builder()
                .userId(userId)
                .accountNumber("T" + UUID.randomUUID().toString().substring(0, 18))
                .accountType(AccountType.CHECKING)
                .balance(START_BALANCE)
                .build());
    }
}
