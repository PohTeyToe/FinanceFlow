import { OPENING, encode } from './tape.js'
import source from '../engine/target/source.json' with { type: 'json' }
import monthly from '../engine/target/monthly.json' with { type: 'json' }
import { clock } from './cache.js'

function cashCheck() {
  return `
    private void cash(boolean deposit, int cents, String key, String status, int reference,
                      Integer receiptCents, int rows, int balance) {
        var amount = BigDecimal.valueOf(cents, 2);
        var withdrawal = com.financeflow.transaction.dto.WithdrawRequest.builder()
                .accountId(ids[0]).amount(amount).build();
        if (reference == 0) {
            assertThat(deposit).isFalse();
            refuse(() -> service.withdraw(withdrawal, user, key), user, key, status);
        } else {
            var receipt = deposit
                    ? service.deposit(com.financeflow.transaction.dto.DepositRequest.builder()
                            .accountId(ids[0]).amount(amount).build(), user, key)
                    : service.withdraw(withdrawal, user, key);
            assertThat(receipt.getAccountId()).isEqualTo(ids[0]);
            assertThat(receipt.getTransactionType().name()).isEqualTo(deposit ? "DEPOSIT" : "WITHDRAWAL");
            assertThat(receipt.getAmount()).isEqualByComparingTo(amount);
            assertThat(receipt.getBalanceAfter()).isEqualByComparingTo(BigDecimal.valueOf(receiptCents, 2));
            if (status.equals("paid")) {
                assertThat(receipt.getId()).isNotNull().isNotIn(receipts);
                receipts.add(receipt.getId());
            }
            assertThat(receipts).hasSize(reference);
            assertThat(receipt.getId()).isEqualTo(receipts.get(reference - 1));
        }
        checkRefusals();
        assertThat(ledger.countByAccountId(ids[0])).isEqualTo(rows);
        assertThat(accounts.findById(ids[0]).orElseThrow().getBalance())
                .isEqualByComparingTo(BigDecimal.valueOf(balance, 2));
    }
`
}

function spendingCheck() {
  return `
    @Autowired org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate jdbc;

    // getMonthlyTrendForUser from ${monthly.repository}
    private void checkSpending(int expectedCents) {
        String sql = """
                ${monthly.sql.replaceAll('\n','\n                ')}
                """;
        var params = java.util.Map.of("userId", user, "startDate", new java.sql.Timestamp(0));
        BigDecimal expenses = BigDecimal.ZERO;
        for (var month : jdbc.queryForList(sql, params)) {
            assertThat((BigDecimal) month.get("income")).isZero();
            expenses = expenses.add((BigDecimal) month.get("expenses"));
        }
        assertThat(expenses).isEqualByComparingTo(BigDecimal.valueOf(expectedCents, 2));
    }
`
}

function closeCheck() {
  return `
    // Closed account: Jo pays Sam's Checking, Sam moves money to Sam's Savings.
    private void openClosing() {
        ids = new UUID[] { create(user, AccountType.CHECKING, ${OPENING}),
                create(other, AccountType.CHECKING, 0), create(other, AccountType.SAVINGS, 0) };
        entries = new int[3];
    }

    // The rule from account-service's deactivateAccount: only an account at zero closes.
    private void close(boolean closes, int rows, int... balances) {
        Account account = accounts.findById(ids[1]).orElseThrow();
        assertThat(account.getIsActive()).isTrue();
        assertThat(account.getBalance().signum() == 0).isEqualTo(closes);
        if (closes) {
            account.setIsActive(false);
            accounts.saveAndFlush(account);
        }
        check(rows, balances);
    }
`
}

function pageCheck() {
  return `
    // Statement pages: the history endpoint's service method, one account, newest first.
    private void readPage(int page, int size, long total, int... references) {
        // The query orders by created_at alone. Rows with the same time have no defined order.
        assertThat(ledger.findByAccountIdOrderByCreatedAtDesc(ids[0], org.springframework.data.domain.Pageable.unpaged())
                .map(com.financeflow.transaction.model.Transaction::getCreatedAt).getContent())
                .as("each Checking row has its own created_at").doesNotHaveDuplicates();
        var result = service.listTransactions(ids[0], user, page, size, null, null, null, null);
        assertThat(result.getTotalElements()).isEqualTo(total);
        assertThat(result.getContent().stream().map(TransactionDto::getId).toList())
                .isEqualTo(java.util.Arrays.stream(references).mapToObj(r -> receipts.get(r - 1)).toList());
    }
`
}

// The browser's observations become explicit assertions for an independent Spring run.
export function junit(runs, revision) {
  if (!/^[0-9a-f]{40}$/.test(revision)) throw Error('Missing source revision')
  const cases = runs.map((run, i) => {
    const { events, path, spent, operation } = run
    if (operation === 'closed') {
      const calls = events.map(e => e.close
        ? '        close(' + [e.status === 'closed', e.rows, e.wallet, e.till, e.savings].join(', ') + ');'
        : '        send(' + [e.amount, e.key === '_' ? null : e.key, ...e.slots, null, e.status, e.ref, null,
          e.receiptBalance, e.rows, e.wallet, e.till, e.savings].map(value => JSON.stringify(value)).join(', ') + ');')
      return `    @Test
    void closed${i + 1}() {
        // ${path}
        openClosing();
${calls.join('\n')}
    }`
    }
    if (operation === 'pages' || operation === 'cache') {
      const calls = (operation === 'cache' ? run.events : run.history.concat(run.steps)).map(e => e.read !== undefined
        ? '        readPage(' + [e.page.page, run.size, e.page.total, ...e.page.rows.map(r => r.ref)].join(', ') + ');'
        : '        send(' + [e.amount, e.key === '_' ? null : e.key, 0, 1, e.note, e.status, e.ref, e.note,
          e.receiptBalance, e.rows, e.wallet, e.till].map(value => JSON.stringify(value)).join(', ') + ');')
      return `    @Test
    void ${operation}${i + 1}() {
        // ${path}
        open(2, true);
${calls.join('\n')}
    }`
    }
    const first = events[0]
    const size = first.market !== undefined ? 4 : first.savings !== undefined ? 3 : 2
    const outside = spent !== undefined || first.from === 'Sam' || first.from === 'Jo'
    const calls = events.map(e => {
      if (operation === 'withdraw' || operation === 'deposit') {
        const args = [operation === 'deposit', e.amount, e.key === '_' ? null : e.key, e.status, e.ref, e.receiptBalance, e.rows, e.wallet]
        return '        cash(' + args.map(value => JSON.stringify(value)).join(', ') + ');'
      }
      const debit = e.from === 'Savings' ? 2 : e.from === 'Jo' ? 1 : 0
      const credit = e.to === 'Savings' ? 2 : e.to === 'Market' ? 3 : e.to === 'Sam' ? 0 : 1
      const args = [e.amount, e.key === '_' ? null : e.key, debit, credit, e.note ?? null, e.status, e.ref, e.receiptNote ?? null,
        e.receiptBalance, e.rows, e.wallet, e.till]
      if (e.savings !== undefined) args.push(e.savings)
      if (e.market !== undefined) args.push(e.market)
      return '        send(' + args.map(value => JSON.stringify(value)).join(', ') + ');'
    })
    if (spent !== undefined) {
      calls.push('        checkSpending('+spent+');')
    }
    return `    @Test
    void ${operation || 'run'}${i + 1}() {
        // ${path || encode(events)}
        open(${size}, ${outside});
${calls.join('\n')}
    }`
  })
  return `package com.financeflow.transaction.service;

// Generated by FinanceFlow. To reproduce, use a clean clone with Docker and Java ${source.java}.
// git switch --detach ${revision}
// Put this file in backend/transaction-service/src/test/java/com/financeflow/transaction/service/
// mvn -f backend/transaction-service/pom.xml -Dtest=PressPostgresTest test
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.assertj.core.api.ThrowableAssert.ThrowingCallable;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

import com.financeflow.transaction.dto.TransactionDto;
import com.financeflow.transaction.dto.TransferRequest;
import com.financeflow.transaction.exception.AccountNotFoundException;
import com.financeflow.transaction.exception.IdempotencyKeyConflictException;
import com.financeflow.transaction.exception.InsufficientFundsException;
import com.financeflow.transaction.exception.MoneyRefusedException;
import com.financeflow.transaction.model.Account;
import com.financeflow.transaction.model.AccountType;
import com.financeflow.transaction.model.MoneyRefusal;
import com.financeflow.transaction.repository.AccountRepository;
import com.financeflow.transaction.repository.TransactionRepository;
import com.financeflow.transaction.support.PostgresIntegrationTest;

class PressPostgresTest extends PostgresIntegrationTest {
    @Autowired TransactionService service;
    @Autowired AccountRepository accounts;
    @Autowired TransactionRepository ledger;
    @Autowired JdbcTemplate db;

    private final UUID user = UUID.randomUUID();
    private final UUID other = UUID.randomUUID();
    private final List<UUID> receipts = new ArrayList<>();
    private final Map<String, MoneyRefusal> refusals = new HashMap<>();
    private UUID[] ids;
    private int[] entries;

    private UUID create(UUID owner, AccountType type, int cents) {
        return accounts.save(Account.builder().userId(owner).accountType(type)
                .accountNumber(UUID.randomUUID().toString().substring(0, 19))
                .balance(BigDecimal.valueOf(cents, 2)).build()).getId();
    }

    // Sam and Jo in Two wallets. Otherwise Checking, Cafe, optional Savings and Market.
    private void open(int size, boolean separateOwners) {
        ids = new UUID[size];
        entries = new int[size];
        ids[0] = create(user, AccountType.CHECKING, ${OPENING});
        ids[1] = create(separateOwners ? other : user, AccountType.CHECKING, 0);
        if (size >= 3) ids[2] = create(user, AccountType.SAVINGS, size == 3 ? 0 : ${OPENING});
        if (size == 4) ids[3] = create(user, AccountType.CHECKING, 0);
    }

    private void send(int cents, String key, int debit, int credit, String note, String status,
                      int reference, String returnedNote, Integer receiptCents, int rows, int... balances) {
        UUID caller = debit == 1 ? other : user;
        UUID from = ids[debit], to = ids[credit];
        var request = TransferRequest.builder().fromAccountId(from).toAccountId(to)
                .amount(BigDecimal.valueOf(cents, 2)).description(note).build();
        switch (status) {
            case "conflict" -> assertThatThrownBy(() -> service.transfer(request, caller, key))
                    .isInstanceOf(IdempotencyKeyConflictException.class);
            case "short", "missing", "refused" -> refuse(() -> service.transfer(request, caller, key), caller, key, status);
            case "paid", "repeat" -> {
                var receipt = service.transfer(request, caller, key);
                assertThat(receipt.getAmount()).isEqualByComparingTo(request.getAmount());
                assertThat(receipt.getAccountId()).isEqualTo(from);
                assertThat(receipt.getRecipientAccountId()).isEqualTo(to);
                assertThat(receipt.getDescription()).isEqualTo(returnedNote);
                assertThat(receipt.getBalanceAfter()).isEqualByComparingTo(BigDecimal.valueOf(receiptCents, 2));
                if (status.equals("paid")) {
                    assertThat(receipt.getId()).isNotNull().isNotIn(receipts);
                    receipts.add(receipt.getId());
                    entries[debit]++;
                    entries[credit]++;
                }
                assertThat(receipt.getId()).isEqualTo(receipts.get(reference - 1));
            }
            default -> throw new AssertionError(status);
        }
        check(rows, balances);
    }

    // Without a key the no is only an error. With one it is saved, and later tries get the same no.
    private void refuse(ThrowingCallable call, UUID caller, String key, String status) {
        if (key == null) {
            assertThatThrownBy(call).isInstanceOf(
                    status.equals("missing") ? AccountNotFoundException.class : InsufficientFundsException.class);
            return;
        }
        assertThatThrownBy(call).isInstanceOfSatisfying(MoneyRefusedException.class, thrown -> {
            var refusal = thrown.getRefusal();
            if (status.equals("refused")) {
                assertThat(refusal).usingRecursiveComparison().ignoringFields("request").isEqualTo(refusals.get(caller + key));
                return;
            }
            assertThat(refusals.put(caller + key, refusal)).isNull();
            assertThat(refusal.getStatus()).isEqualTo(status.equals("missing") ? 404 : 400);
            assertThat(refusal.getMessage()).startsWith(status.equals("missing") ? "Account not found" : "Insufficient funds");
        });
    }

    private void checkRefusals() {
        for (UUID id : List.of(user, other)) {
            assertThat(db.queryForObject("SELECT count(*) FROM money_refusals WHERE account_id IN (SELECT id FROM accounts WHERE user_id = ?)",
                    Integer.class, id)).isEqualTo((int) refusals.keySet().stream().filter(k -> k.startsWith(id.toString())).count());
        }
    }

    private void check(int rows, int... balances) {
        checkRefusals();
        assertThat(receipts.size() * 2).isEqualTo(rows);
        for (int i = 0; i < ids.length; i++) {
            assertThat(accounts.findById(ids[i]).orElseThrow().getBalance())
                    .isEqualByComparingTo(BigDecimal.valueOf(balances[i], 2));
            assertThat(ledger.countByAccountId(ids[i])).isEqualTo(entries[i]);
        }
    }

${runs.some(run => run.operation === 'deposit' || run.operation === 'withdraw') ? cashCheck() : ''}${runs.some(run => run.spent !== undefined) ? spendingCheck() : ''}${runs.some(run => run.operation === 'closed') ? closeCheck() : ''}${runs.some(run => run.operation === 'pages') ? pageCheck() : ''}${cases.join('\n\n')}
}
`
}

// Cached total: the Dashboard summary on analytics-service with the production RedisConfig.
// The transfers come from the browser's Java run. The shared suite also replays them in
// transaction-service. Here they become the rows that service writes.
export function cacheJunit(runs, revision, ttlMinutes) {
  if (!/^[0-9a-f]{40}$/.test(revision)) throw Error('Missing source revision')
  // Half-minute slots. Expiry comes from the configured lifetime, not from the browser's run.
  const lifetime = ttlMinutes * 2
  const cases = runs.map((run, i) => {
    let saved = null, value = null
    const calls = run.steps.map(step => {
      const at = '        // '+clock(step.at)+' '
      if (step.read) {
        const lines = []
        const hit = saved !== null && step.at < saved + lifetime
        if (hit !== step.hit || (hit ? step.shown.total !== value.total || step.shown.spending !== value.spending
            : step.shown.total !== step.live.total || step.shown.spending !== step.live.spending)) {
          throw Error('The run disagrees with a '+ttlMinutes+'-minute cache at '+clock(step.at))
        }
        if (!hit && saved !== null) lines.push(at+'the entry saved at '+clock(saved)+' expired at '+clock(saved + lifetime), '        expire();')
        if (!hit) [saved, value] = [step.at, step.shown]
        else lines.push(at+'the entry saved at '+clock(saved)+' has '+(saved + lifetime - step.at) * 30+' s left', '        age('+(saved + lifetime - step.at) * 30+');')
        lines.push(at+(hit ? 'Redis returns the entry saved at '+clock(saved) : 'no entry, so the summary runs'),
          '        dashboard(' + [hit, step.shown.total, step.shown.spending, step.live.total].join(', ') + ');')
        return lines.join('\n')
      }
      const who = step.name === 'pay' ? 'Jo pays the Cafe, key A' : 'Jo retries, '+(step.key === '_' ? 'no key' : 'key '+step.key)
      if (step.status === 'paid') return at+who+': receipt #'+step.ref+'\n        pay(' + [step.amount, step.wallet, step.till].join(', ') + ');'
      const result = { repeat:'copy of receipt #'+step.ref+', no new rows', short:'low funds, no new rows', refused:'refused again, no new rows',
        skipped:'not sent, the Dashboard showed the payment' }[step.status]
      return at+who+': '+result
    })
    return `    @Test
    void cache${i + 1}() {
        // ${run.path}
        open();
${calls.join('\n')}
    }`
  })
  return `package com.financeflow.analytics.service;

// Generated by FinanceFlow. To reproduce, use a clean clone with Docker and Java ${source.java}.
// git switch --detach ${revision}
// Put this file in backend/analytics-service/src/test/java/com/financeflow/analytics/service/
// mvn -f backend/analytics-service/pom.xml -Dtest=PressCachePostgresTest test
import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.YearMonth;
import java.time.ZoneOffset;
import java.util.UUID;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;
import org.springframework.boot.jdbc.test.autoconfigure.AutoConfigureTestDatabase;
import org.springframework.boot.jpa.test.autoconfigure.TestEntityManager;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.data.redis.connection.RedisStandaloneConfiguration;
import org.springframework.data.redis.connection.lettuce.LettuceConnectionFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.postgresql.PostgreSQLContainer;

import com.financeflow.analytics.config.JwtAuthFilter.AuthenticatedUser;
import com.financeflow.analytics.config.RedisConfig;
import com.financeflow.analytics.controller.AnalyticsController;
import com.financeflow.analytics.model.Account;
import com.financeflow.analytics.model.AccountType;
import com.financeflow.analytics.model.Transaction;
import com.financeflow.analytics.model.TransactionStatus;
import com.financeflow.analytics.model.TransactionType;
import com.financeflow.analytics.repository.AccountRepository;

/**
 * The Dashboard's Total Balance and Total Expenses come from getAccountSummary, cached in Redis
 * per user. Each dashboard() call checks whether Redis holds an entry before the call, then the
 * values the browser showed. The test can't wait out the TTL. It checks the TTL Redis reports
 * for each new entry. Before a cached look, age() sets the entry's TTL to the time the browser's
 * timeline leaves it, and the look must not refresh it. expire() removes the entry where the
 * timeline passes it.
 */
@DataJpaTest
@AutoConfigureTestDatabase(replace = AutoConfigureTestDatabase.Replace.NONE)
@ActiveProfiles("test")
@Import({RedisConfig.class, AnalyticsService.class, AnalyticsController.class, PressCachePostgresTest.Redis.class})
class PressCachePostgresTest {
    private static final long TTL_SECONDS = ${ttlMinutes * 60};

    @SuppressWarnings("resource")
    static final PostgreSQLContainer POSTGRES = new PostgreSQLContainer("postgres:19-alpine");
    @SuppressWarnings("resource")
    static final GenericContainer<?> REDIS = new GenericContainer<>("redis:8-alpine").withExposedPorts(6379);

    static {
        POSTGRES.start();
        REDIS.start();
    }

    @DynamicPropertySource
    static void postgres(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", POSTGRES::getJdbcUrl);
        registry.add("spring.datasource.username", POSTGRES::getUsername);
        registry.add("spring.datasource.password", POSTGRES::getPassword);
        registry.add("spring.datasource.driver-class-name", POSTGRES::getDriverClassName);
    }

    @TestConfiguration
    static class Redis {
        @Bean
        LettuceConnectionFactory redisConnectionFactory() {
            return new LettuceConnectionFactory(
                    new RedisStandaloneConfiguration(REDIS.getHost(), REDIS.getMappedPort(6379)));
        }
    }

    @Autowired AnalyticsController dashboard;
    @Autowired AccountRepository accounts;
    @Autowired TestEntityManager entities;
    @Autowired LettuceConnectionFactory connection;
    private StringRedisTemplate redis;

    private final UUID jo = UUID.randomUUID();
    private Account checking;
    private Account cafe;
    private int receipts;
    private long leftMillis;

    private static BigDecimal cents(int cents) {
        return BigDecimal.valueOf(cents, 2);
    }

    private String key() {
        return "account-summary::" + jo;
    }

    // getAccountSummary picks YearMonth.now() in the JVM's zone and bounds it in UTC.
    // Noon on the 1st, UTC, is inside that month in any zone.
    private static Instant thisMonth() {
        return YearMonth.now().atDay(1).atTime(12, 0).toInstant(ZoneOffset.UTC);
    }

    private Account account(UUID owner, int cents) {
        Instant now = thisMonth();
        return entities.persistAndFlush(Account.builder().id(UUID.randomUUID()).userId(owner)
                .accountNumber("ACC-" + UUID.randomUUID().toString().substring(0, 12))
                .accountType(AccountType.CHECKING).balance(cents(cents)).currency("USD")
                .isActive(true).createdAt(now).updatedAt(now).build());
    }

    // Jo's Checking and the Cafe, someone else's account.
    // The Dashboard requests /api/analytics/summary. The looks below call the method that serves it.
    @Test
    void dashboardRoute() throws NoSuchMethodException {
        assertThat(AnalyticsController.class.getAnnotation(RequestMapping.class).value()).containsExactly("/api/analytics");
        assertThat(AnalyticsController.class.getMethod("getAccountSummary", AuthenticatedUser.class)
                .getAnnotation(GetMapping.class).value()).containsExactly("/summary");
    }

    private void open() {
        redis = new StringRedisTemplate(connection);
        checking = account(jo, ${OPENING});
        cafe = account(UUID.randomUUID(), 0);
        assertThat(redis.hasKey(key())).isFalse();
    }

    // The two rows and balances transaction-service writes for a paid transfer.
    private void pay(int cents, int checkingCents, int cafeCents) {
        receipts++;
        Instant now = thisMonth();
        checking.setBalance(cents(checkingCents));
        cafe.setBalance(cents(cafeCents));
        for (var side : new Account[] { checking, cafe }) {
            boolean out = side == checking;
            entities.persist(Transaction.builder().id(UUID.randomUUID()).accountId(side.getId())
                    .transactionType(out ? TransactionType.TRANSFER_OUT : TransactionType.TRANSFER_IN)
                    .amount(cents(cents)).balanceAfter(side.getBalance()).currency("USD").category("Transfer")
                    .description("Cafe").recipientAccountId((out ? cafe : checking).getId())
                    .referenceNumber("PRESS-" + jo + "-" + receipts + (out ? "-OUT" : "-IN"))
                    .status(TransactionStatus.COMPLETED).createdAt(now).build());
        }
        entities.flush();
    }

    private void dashboard(boolean cached, int totalCents, int spendingCents, int checkingCents) {
        assertThat(redis.hasKey(key())).as(cached ? "an entry is cached" : "no entry is cached").isEqualTo(cached);
        long started = System.nanoTime();
        // The Dashboard's request: the controller calls the service through Spring's cache proxy.
        var summary = dashboard.getAccountSummary(new AuthenticatedUser(jo, "jo@example.test")).getBody();
        assertThat(summary.getTotalBalance()).as("Total Balance").isEqualByComparingTo(cents(totalCents));
        assertThat(summary.getThisMonthSpending()).as("Total Expenses").isEqualByComparingTo(cents(spendingCents));
        assertThat(accounts.getTotalBalanceByUserId(jo)).as("Checking").isEqualByComparingTo(cents(checkingCents));
        if (cached) {
            assertThat(redis.getExpire(key(), TimeUnit.MILLISECONDS)).as("a cached look keeps the entry's lifetime")
                    .isBetween(leftMillis - 1000, leftMillis);
        } else {
            awaitCached();
            // Redis counts the TTL from its write, which happened since started.
            long elapsed = TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - started);
            assertThat(redis.getExpire(key(), TimeUnit.MILLISECONDS))
                    .isBetween(TTL_SECONDS * 1000 - elapsed - 50, TTL_SECONDS * 1000);
        }
    }

    // Redis keeps the entry for the time left on the browser's timeline.
    private void age(long secondsLeft) {
        leftMillis = secondsLeft * 1000;
        assertThat(redis.expire(key(), leftMillis, TimeUnit.MILLISECONDS)).isTrue();
    }

    private void expire() {
        assertThat(redis.delete(key())).isTrue();
    }

    // Spring Data Redis writes on Lettuce in the background, so wait for the new entry.
    private void awaitCached() {
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(5);
        while (!redis.hasKey(key())) {
            if (System.nanoTime() > deadline) throw new AssertionError("no summary in Redis after 5 s");
            Thread.onSpinWait();
        }
    }

${cases.join('\n\n')}
}
`
}
