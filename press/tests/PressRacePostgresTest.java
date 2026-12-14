package com.financeflow.transaction.service;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import com.financeflow.transaction.dto.TransferRequest;
import com.financeflow.transaction.model.Account;
import com.financeflow.transaction.model.AccountType;
import com.financeflow.transaction.model.Transaction;
import com.financeflow.transaction.model.TransactionType;
import com.financeflow.transaction.repository.AccountRepository;
import com.financeflow.transaction.repository.TransactionRepository;
import com.financeflow.transaction.support.PostgresIntegrationTest;

/** A stopwatch around each public Spring method call, including transaction completion. */
class PressRacePostgresTest extends PostgresIntegrationTest {
    private static final int CALLERS = 8;
    private static final int START = 50000;
    private static final int AMOUNT = 6000;
    @Autowired TransactionService service;
    @Autowired AccountRepository accounts;
    @Autowired TransactionRepository ledger;

    record Attempt(int lane, boolean reverse, long startNs, long endNs, String receipt) {}
    record Race(String mode, int opening, int amount, int left, int right, int rows, List<Attempt> calls) {}

    @Test
    void capture() throws Exception {
        var races = List.of(recordRace("retry"), recordRace("separate"), recordRace("cross"));
        var target = Path.of("target/press-races.json");
        Files.write(target, new tools.jackson.databind.ObjectMapper().writeValueAsBytes(races));
        assertThat(Files.size(target)).isPositive();
    }

    private Race recordRace(String mode) throws Exception {
        UUID owner = UUID.randomUUID();
        UUID a = create(owner);
        UUID b = create(owner);
        var ready = new CountDownLatch(CALLERS);
        var go = new CountDownLatch(1);
        var pool = Executors.newFixedThreadPool(CALLERS);
        List<Future<Attempt>> workers = new ArrayList<>();
        List<Attempt> calls = new ArrayList<>();
        long base = System.nanoTime();
        try {
            for (int i = 0; i < CALLERS; i++) {
                int lane = i + 1;
                boolean reverse = mode.equals("cross") && i % 2 == 1;
                var request = TransferRequest.builder().fromAccountId(reverse ? b : a)
                        .toAccountId(reverse ? a : b).amount(BigDecimal.valueOf(AMOUNT, 2)).build();
                String key = mode.equals("retry") ? "same" : "key-" + lane;
                workers.add(pool.submit(() -> {
                    ready.countDown();
                    if (!go.await(20, TimeUnit.SECONDS)) throw new IllegalStateException("Start barrier timed out");
                    long start = System.nanoTime() - base;
                    var receipt = service.transfer(request, owner, key);
                    long end = System.nanoTime() - base;
                    return new Attempt(lane, reverse, start, end, receipt.getReferenceNumber());
                }));
            }
            assertThat(ready.await(20, TimeUnit.SECONDS)).isTrue();
            go.countDown();
            for (var task : workers) calls.add(task.get(30, TimeUnit.SECONDS));
        } finally {
            go.countDown();
            pool.shutdownNow();
        }
        long first = calls.stream().mapToLong(Attempt::startNs).min().orElseThrow();
        calls = calls.stream().map(c -> new Attempt(c.lane(), c.reverse(), c.startNs()-first, c.endNs()-first,
                c.receipt())).sorted(Comparator.comparingLong(Attempt::endNs)).toList();
        // Require genuine overlapping call intervals. A shared launch gate alone is insufficient.
        long earliestEnd = calls.get(0).endNs();
        assertThat(calls.stream().filter(c -> c.startNs() < earliestEnd).count()).isGreaterThan(1);
        int expected = mode.equals("retry") ? 1 : CALLERS;
        assertThat(calls.stream().map(Attempt::receipt).distinct().count()).isEqualTo(expected);
        var rows = ledger.findAll().stream().filter(r -> a.equals(r.getAccountId()) || b.equals(r.getAccountId())).toList();
        assertThat(rows).hasSize(expected * 2);
        for (var c : calls) {
            var out = rows.stream().filter(r -> r.getReferenceNumber().equals(c.receipt())).findFirst().orElseThrow();
            String paired = c.receipt().replaceFirst("-OUT$", "-IN");
            var in = rows.stream().filter(r -> r.getReferenceNumber().equals(paired)).findFirst().orElseThrow();
            checkRow(out, c.reverse() ? b : a, TransactionType.TRANSFER_OUT);
            checkRow(in, c.reverse() ? a : b, TransactionType.TRANSFER_IN);
        }
        int left = cents(a), right = cents(b);
        int shift = mode.equals("cross") ? 0 : expected * AMOUNT;
        assertThat(left).isEqualTo(START - shift);
        assertThat(right).isEqualTo(START + shift);
        return new Race(mode, START, AMOUNT, left, right, rows.size(), calls);
    }

    private void checkRow(Transaction row, UUID account, TransactionType type) {
        assertThat(row.getAccountId()).isEqualTo(account);
        assertThat(row.getTransactionType()).isEqualTo(type);
        assertThat(row.getAmount()).isEqualByComparingTo(BigDecimal.valueOf(AMOUNT, 2));
    }

    private int cents(UUID id) {
        return accounts.findById(id).orElseThrow().getBalance().movePointRight(2).intValueExact();
    }

    private UUID create(UUID user) {
        return accounts.save(Account.builder().userId(user).accountType(AccountType.CHECKING)
                .accountNumber(UUID.randomUUID().toString().substring(0, 19))
                .balance(BigDecimal.valueOf(START, 2)).build()).getId();
    }
}
