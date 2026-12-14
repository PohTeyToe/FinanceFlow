package com.financeflow.transaction.service;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

import com.financeflow.transaction.dto.TransferRequest;
import com.financeflow.transaction.model.Account;
import com.financeflow.transaction.model.AccountType;
import com.financeflow.transaction.repository.AccountRepository;
import com.financeflow.transaction.repository.TransactionRepository;
import com.financeflow.transaction.support.PostgresIntegrationTest;

/**
 * Issue #9: transfers A->B and B->A running at the same time must not deadlock.
 */
class TransferLockOrderPostgresTest extends PostgresIntegrationTest {

    private static final int TRANSFERS = 200;
    private static final int THREADS = 16;
    private static final BigDecimal START_BALANCE = new BigDecimal("1000000.00");

    @Autowired
    private TransactionService transactionService;

    @Autowired
    private AccountRepository accountRepository;

    @Autowired
    private TransactionRepository transactionRepository;

    @Test
    void crossingTransfersAllSucceedAndConserveMoney() throws Exception {
        UUID alice = UUID.randomUUID();
        UUID bob = UUID.randomUUID();
        Account a = createAccount(alice);
        Account b = createAccount(bob);

        ExecutorService pool = Executors.newFixedThreadPool(THREADS);
        CountDownLatch start = new CountDownLatch(1);
        List<Throwable> failures = Collections.synchronizedList(new ArrayList<>());
        List<Future<?>> futures = new ArrayList<>();

        for (int i = 0; i < TRANSFERS; i++) {
            boolean aToB = i % 2 == 0;
            TransferRequest request = TransferRequest.builder()
                    .fromAccountId(aToB ? a.getId() : b.getId())
                    .toAccountId(aToB ? b.getId() : a.getId())
                    .amount(new BigDecimal("1.00"))
                    .build();
            UUID caller = aToB ? alice : bob;
            futures.add(pool.submit(() -> {
                start.await();
                try {
                    transactionService.transfer(request, caller, null);
                } catch (Exception e) {
                    failures.add(e);
                }
                return null;
            }));
        }

        start.countDown();
        for (Future<?> f : futures) {
            f.get();
        }
        pool.shutdown();

        failures.stream().limit(3).forEach(e -> System.out.println("transfer failed: " + e));
        assertThat(failures)
                .as("%d of %d crossing transfers failed", failures.size(), TRANSFERS)
                .isEmpty();

        BigDecimal balanceA = accountRepository.findById(a.getId()).orElseThrow().getBalance();
        BigDecimal balanceB = accountRepository.findById(b.getId()).orElseThrow().getBalance();
        assertThat(balanceA.add(balanceB)).isEqualByComparingTo(START_BALANCE.add(START_BALANCE));
        // Half went each way, so both balances are back where they started.
        assertThat(balanceA).isEqualByComparingTo(START_BALANCE);
        assertThat(balanceB).isEqualByComparingTo(START_BALANCE);
        // One TRANSFER_OUT and one TRANSFER_IN row per transfer.
        assertThat(transactionRepository.countByAccountId(a.getId()) + transactionRepository.countByAccountId(b.getId()))
                .isEqualTo(2L * TRANSFERS);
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
