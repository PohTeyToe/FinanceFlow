// Writes the PostgreSQL test for the checker people download. Every bank the page can build runs for real, over
// HTTP, and the checker has to find in each one what the page says it finds.
import { everyBank } from './tester-fixtures.mjs'
import { judge } from '../src/tester-rules.js'

const cases = everyBank.map(({ out, result, checks }) => {
  // Without the balance, the same answers only show receipts.
  const seen = checks.map(({ check, replies }) => judge(check, [replies])).join('')
  return `    @Test void bank${out || 'Whole'}() throws Exception { check("${out}", "${result}", "${seen}"); }`
})
process.stdout.write(`package com.financeflow.transaction.service;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.File;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Proxy;
import java.math.BigDecimal;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.util.Date;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;

import org.aopalliance.intercept.MethodInterceptor;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.aop.framework.Advised;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.beans.factory.config.BeanPostProcessor;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;

import com.financeflow.transaction.dto.TransferRequest;
import com.financeflow.transaction.model.Account;
import com.financeflow.transaction.model.AccountType;
import com.financeflow.transaction.repository.AccountRepository;
import com.financeflow.transaction.repository.TransactionRepository;
import com.financeflow.transaction.support.PostgresIntegrationTest;

import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.io.Decoders;
import io.jsonwebtoken.security.Keys;

/**
 * The downloaded checker runs as its own process and pays through the real controller, sign-in included, on
 * PostgreSQL. Without the line, the lock on the key is never taken. Without the search, it comes back empty.
 * Without the comparison, the bank goes by the key and takes the request for the first one again. Without the
 * rule, PostgreSQL has no UNIQUE constraint on the key.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class PressTesterPostgresTest extends PostgresIntegrationTest {
    private static volatile String out = "";
    private static final Map<String, TransferRequest> FIRST = new ConcurrentHashMap<>();

    @TestConfiguration
    static class Parts {
        @Bean
        static BeanPostProcessor parts() {
            return new BeanPostProcessor() {
                @Override
                public Object postProcessAfterInitialization(Object bean, String name) {
                    if (bean instanceof TransactionService && bean instanceof Advised service) {
                        service.addAdvice(0, (MethodInterceptor) call -> {
                            Object[] args = call.getArguments();
                            if (out.contains("c") && call.getMethod().getName().equals("transfer") && args[2] != null) {
                                var first = FIRST.putIfAbsent((String) args[2], (TransferRequest) args[0]);
                                // Without the search nobody knows there was a first one.
                                if (first != null && !out.contains("r")) args[0] = first;
                            }
                            return call.proceed();
                        });
                        return bean;
                    }
                    if (!(bean instanceof TransactionRepository)) return bean;
                    return Proxy.newProxyInstance(TransactionRepository.class.getClassLoader(), new Class<?>[] { TransactionRepository.class }, (self, method, args) -> {
                        if (method.getName().equals("lockRequest") && out.contains("l")) return 1;
                        Object found;
                        try {
                            found = method.invoke(bean, args);
                        } catch (InvocationTargetException e) {
                            throw e.getCause();
                        }
                        if (method.getName().equals("findByIdempotencyKey")) {
                            // The worst timing: everyone who came at once has looked before the first one pays.
                            if (out.contains("l")) Thread.sleep(200);
                            if (out.contains("r")) return Optional.empty();
                        }
                        return found;
                    });
                }
            };
        }
    }

    @Autowired TransactionService service;
    @Autowired AccountRepository accounts;
    @Value("\${local.server.port}") int port;
    @Value("\${jwt.secret}") String secret;
    @TempDir Path folder;

    private Connection watcher;
    private String rule;

    @BeforeEach
    void connect() throws SQLException {
        watcher = DriverManager.getConnection(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword());
        rule = text("SELECT conname FROM pg_constraint WHERE conrelid = 'transactions'::regclass AND contype = 'u' "
                + "AND pg_get_constraintdef(oid) = 'UNIQUE (idempotency_key)'");
        assertThat(rule).as("the database's own rule").isNotNull();
    }

    private UUID account(UUID user, int dollars) {
        return accounts.save(Account.builder().userId(user).accountType(AccountType.CHECKING)
                .accountNumber(UUID.randomUUID().toString().substring(0, 19)).balance(BigDecimal.valueOf(dollars)).build()).getId();
    }

    private String text(String sql) throws SQLException {
        try (var row = watcher.createStatement().executeQuery(sql)) {
            return row.next() ? row.getString(1) : null;
        }
    }

    private void check(String missing, String expected, String seen) throws Exception {
        out = missing;
        if (out.contains("k")) watcher.createStatement().execute("ALTER TABLE transactions DROP CONSTRAINT \\"" + rule + "\\"");
        // One checker counts receipts and the other reads the balance too. They share the bank, not the accounts.
        var counting = new Checker(false);
        var reading = new Checker(true);
        counting.found("receipts", seen);
        reading.found("money", expected);
    }

    private class Checker {
        final UUID owner = UUID.randomUUID();
        final UUID jo = account(owner, 1000);
        final UUID cafe = account(UUID.randomUUID(), 0);
        final String token = Jwts.builder().subject("jo@example.test").claim("userId", owner.toString()).claim("type", "access")
                .issuedAt(new Date()).expiration(new Date(System.currentTimeMillis() + 3_600_000))
                .signWith(Keys.hmacShaKeyFor(Decoders.BASE64.decode(secret))).compact();
        final File printed = folder.resolve(jo + ".report").toFile();
        final Process process;

        Checker(boolean reads) throws Exception {
            String bank = "http://localhost:" + port + "/api/transactions";
            // The balance comes off the newest row, so there has to be one.
            service.transfer(TransferRequest.builder().fromAccountId(jo).toAccountId(cafe).amount(BigDecimal.ONE).build(), owner, null);
            Path settings = folder.resolve(jo + ".json");
            Files.writeString(settings, "{\\"url\\": \\"" + bank + "/transfer\\", \\"headers\\": {\\"Authorization\\": \\"Bearer \${TOKEN}\\"}, \\"body\\": {\\"fromAccountId\\": \\""
                    + jo + "\\", \\"toAccountId\\": \\"" + cafe + "\\", \\"amount\\": 1}" + (reads ? ", \\"balance\\": {\\"url\\": \\"" + bank + "?size=1&accountId=" + jo
                    + "\\", \\"at\\": \\"content.0.balanceAfter\\"}, \\"settle\\": 0.3" : "") + "}");
            var builder = new ProcessBuilder("node", System.getProperty("press.checker"), settings.toString(), "--json")
                    .redirectErrorStream(true).redirectOutput(printed);
            builder.environment().put("TOKEN", token);
            process = builder.start();
        }

        void found(String counted, String expected) throws Exception {
            try {
                assertThat(process.waitFor(120, TimeUnit.SECONDS)).as("ends").isTrue();
            } finally {
                process.destroyForcibly();
            }
            String report = Files.readString(printed.toPath());
            assertThat(report).contains("\\"result\\": \\"" + expected + "\\"").contains("#tester/" + counted + "." + expected + "\\"").doesNotContain(token);
            assertThat(process.exitValue()).isEqualTo(expected.equals("kkk") ? 0 : 1);
            // Whatever it said, this is the money: the one before, 2 with keys of their own, 1 for each of the 7 keys it used again and 2 for the new amount with a new key.
            int spent = 1000 - new BigDecimal(text("SELECT balance FROM accounts WHERE id = '" + jo + "'")).intValueExact();
            assertThat(text("SELECT balance::int FROM accounts WHERE id = '" + cafe + "'")).isEqualTo("" + spent);
            if (expected.contains("t") || expected.contains("d")) assertThat(spent).isGreaterThan(12);
            else assertThat(spent).isEqualTo(12);
        }
    }

    @AfterEach
    void close() throws SQLException {
        try {
            watcher.createStatement().execute("DELETE FROM transactions");
            if (out.contains("k")) watcher.createStatement().execute("ALTER TABLE transactions ADD CONSTRAINT \\"" + rule + "\\" UNIQUE (idempotency_key)");
        } finally {
            out = "";
            FIRST.clear();
            watcher.close();
        }
    }

${cases.join('\n')}
}
`)
