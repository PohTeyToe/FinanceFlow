package com.financeflow.transaction.service;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Random;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicInteger;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

import com.financeflow.transaction.dto.TransferRequest;
import com.financeflow.transaction.model.Account;
import com.financeflow.transaction.model.AccountType;
import com.financeflow.transaction.repository.AccountRepository;
import com.financeflow.transaction.support.PostgresIntegrationTest;

/**
 * Load harness for concurrent transfers (issue #15). Not a regular test: the class name does not
 * match Surefire's default includes, so plain {@code mvn test} skips it. Run it explicitly:
 *
 * <pre>
 * cd backend
 * mvn -B -q -pl transaction-service test -Dtest=TransferLoadHarness \
 *     -Dload.transfers=2000 -Dload.threads=16 -Dload.accounts=4 -Dload.seed=42
 * </pre>
 *
 * Every transfer moves 1.00 between two of the accounts, in a random direction, so many run in
 * opposite directions at the same time. Results go to stdout on a line starting "LOAD RESULT".
 * See docs/perf/transfer-load.md.
 */
@Tag("load")
class TransferLoadHarness extends PostgresIntegrationTest {

    private static final BigDecimal START_BALANCE = new BigDecimal("1000000.00");
    private static final String DEADLOCK_SQLSTATE = "40P01";

    private final int transfers = Integer.getInteger("load.transfers", 2000);
    private final int threads = Integer.getInteger("load.threads", 16);
    private final int accountCount = Integer.getInteger("load.accounts", 4);
    private final long seed = Long.getLong("load.seed", 42L);
    private final int warmup = Integer.getInteger("load.warmup", 200);

    @Autowired
    private TransactionService transactionService;

    @Autowired
    private AccountRepository accountRepository;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Test
    void run() throws Exception {
        // Warm up JIT, connection pool and Hibernate on two other accounts, one direction only.
        UUID warmupUser = UUID.randomUUID();
        Account warmFrom = createAccount(warmupUser);
        Account warmTo = createAccount(warmupUser);
        List<Planned> warmupPlan = new ArrayList<>();
        for (int i = 0; i < warmup; i++) {
            warmupPlan.add(planned(warmFrom, warmTo));
        }
        runTransfers(warmupPlan);

        List<Account> accounts = new ArrayList<>();
        for (int i = 0; i < accountCount; i++) {
            accounts.add(createAccount(UUID.randomUUID()));
        }
        Random random = new Random(seed);
        List<Planned> plan = new ArrayList<>();
        for (int i = 0; i < transfers; i++) {
            int from = random.nextInt(accountCount);
            int to = (from + 1 + random.nextInt(accountCount - 1)) % accountCount;
            plan.add(planned(accounts.get(from), accounts.get(to)));
        }

        Result result = runTransfers(plan);

        BigDecimal total = BigDecimal.ZERO;
        for (Account account : accounts) {
            total = total.add(accountRepository.findById(account.getId()).orElseThrow().getBalance());
        }
        BigDecimal expected = START_BALANCE.multiply(BigDecimal.valueOf(accountCount));
        boolean conserved = total.compareTo(expected) == 0;

        List<Long> latencies = new ArrayList<>(result.successLatenciesNanos);
        Collections.sort(latencies);
        String postgres = jdbcTemplate.queryForObject("SHOW server_version", String.class);
        System.out.printf(
                "LOAD RESULT postgres=%s transfers=%d threads=%d accounts=%d seed=%d | attempted=%d succeeded=%d"
                        + " failed=%d deadlocks=%d otherFailures=%d | wall=%.2fs throughput=%.1f succeeded/s"
                        + " | p50=%.1fms p95=%.1fms max=%.1fms (successful transfers) | moneyConserved=%s%n",
                postgres, transfers, threads, accountCount, seed,
                transfers, result.succeeded.get(), result.deadlocks.get() + result.otherFailures.get(),
                result.deadlocks.get(), result.otherFailures.get(),
                result.wallNanos / 1e9, result.succeeded.get() / (result.wallNanos / 1e9),
                percentileMillis(latencies, 50), percentileMillis(latencies, 95), percentileMillis(latencies, 100),
                conserved);
        result.firstOtherFailure.forEach(e -> System.out.println("LOAD first non-deadlock failure: " + e));

        assertThat(conserved).as("money conserved").isTrue();
    }

    private record Planned(TransferRequest request, UUID caller) {
    }

    private static Planned planned(Account from, Account to) {
        return new Planned(TransferRequest.builder()
                .fromAccountId(from.getId())
                .toAccountId(to.getId())
                .amount(new BigDecimal("1.00"))
                .build(), from.getUserId());
    }

    private Result runTransfers(List<Planned> plan) throws Exception {
        Result result = new Result();
        ExecutorService pool = Executors.newFixedThreadPool(threads);
        CountDownLatch start = new CountDownLatch(1);
        List<Future<?>> futures = new ArrayList<>();
        for (Planned planned : plan) {
            futures.add(pool.submit(() -> {
                start.await();
                long began = System.nanoTime();
                try {
                    transactionService.transfer(planned.request(), planned.caller(), null);
                    result.succeeded.incrementAndGet();
                    result.successLatenciesNanos.add(System.nanoTime() - began);
                } catch (Exception e) {
                    if (isDeadlock(e)) {
                        result.deadlocks.incrementAndGet();
                    } else {
                        result.otherFailures.incrementAndGet();
                        synchronized (result.firstOtherFailure) {
                            if (result.firstOtherFailure.isEmpty()) {
                                result.firstOtherFailure.add(e);
                            }
                        }
                    }
                }
                return null;
            }));
        }
        long began = System.nanoTime();
        start.countDown();
        for (Future<?> future : futures) {
            future.get();
        }
        result.wallNanos = System.nanoTime() - began;
        pool.shutdown();
        return result;
    }

    private static boolean isDeadlock(Throwable e) {
        for (Throwable t = e; t != null; t = t.getCause()) {
            if (t instanceof SQLException sql && DEADLOCK_SQLSTATE.equals(sql.getSQLState())) {
                return true;
            }
        }
        return false;
    }

    private static double percentileMillis(List<Long> sorted, int percentile) {
        if (sorted.isEmpty()) {
            return Double.NaN;
        }
        int index = (int) Math.ceil(percentile / 100.0 * sorted.size()) - 1;
        return sorted.get(Math.max(0, index)) / 1e6;
    }

    private Account createAccount(UUID userId) {
        return accountRepository.save(Account.builder()
                .userId(userId)
                .accountNumber("L" + UUID.randomUUID().toString().substring(0, 18))
                .accountType(AccountType.CHECKING)
                .balance(START_BALANCE)
                .build());
    }

    private static final class Result {
        final AtomicInteger succeeded = new AtomicInteger();
        final AtomicInteger deadlocks = new AtomicInteger();
        final AtomicInteger otherFailures = new AtomicInteger();
        final List<Long> successLatenciesNanos = Collections.synchronizedList(new ArrayList<>());
        final List<Throwable> firstOtherFailure = new ArrayList<>();
        long wallNanos;
    }
}
