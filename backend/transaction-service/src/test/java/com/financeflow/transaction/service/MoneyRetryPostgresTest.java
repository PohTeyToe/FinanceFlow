package com.financeflow.transaction.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.stream.IntStream;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.context.WebApplicationContext;

import com.financeflow.transaction.config.JwtAuthFilter.AuthenticatedUser;
import com.financeflow.transaction.dto.DepositRequest;
import com.financeflow.transaction.model.Account;
import com.financeflow.transaction.model.AccountType;
import com.financeflow.transaction.repository.AccountRepository;
import com.financeflow.transaction.repository.TransactionRepository;
import com.financeflow.transaction.support.PostgresIntegrationTest;

class MoneyRetryPostgresTest extends PostgresIntegrationTest {

    @Autowired private WebApplicationContext context;
    @Autowired private AccountRepository accounts;
    @Autowired private TransactionRepository ledger;
    @Autowired private JdbcTemplate sql;
    @Autowired private TransactionTemplate transactions;
    @Autowired private TransactionService service;

    private MockMvc mvc;
    private final UUID user = UUID.randomUUID();
    private final String key = UUID.randomUUID().toString();
    private UUID account;
    private UUID destination;

    @BeforeEach
    void setUp() {
        mvc = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity()).build();
        account = open(user);
        destination = open(user);
    }

    @ParameterizedTest
    @ValueSource(strings = {"deposit", "withdraw", "transfer"})
    void simultaneousRequestsAndLaterRetryReturnTheVerySameReceipt(String action) throws Exception {
        var replies = race(IntStream.range(0, 8)
                .<Callable<Reply>>mapToObj(i -> () -> send(action, "10", key)).toList());
        Reply first = replies.getFirst();
        assertThat(first.status()).isEqualTo(201);
        assertThat(replies).containsOnly(first);
        assertThat(balance()).isEqualByComparingTo(action.equals("deposit") ? "110" : "90");
        assertThat(ledger.countByAccountId(account)).isOne();
        assertThat(ledger.countByAccountId(destination)).isEqualTo(action.equals("transfer") ? 1 : 0);

        send("deposit", "7", null);
        assertThat(send(action, "10.00", key)).isEqualTo(first);
        assertThat(send(action, "11", key).status()).isEqualTo(409);
        assertThat(ledger.countByAccountId(account)).isEqualTo(2);
    }

    @ParameterizedTest
    @ValueSource(strings = {"withdraw", "transfer"})
    void aRefusalStaysRefusedEvenWhenFundsArrive(String action) throws Exception {
        Reply refusal = send(action, "110", key);
        assertThat(refusal.status()).isEqualTo(400);
        assertThat(refusal.body()).contains("Insufficient funds");
        send("deposit", "20", null);
        assertThat(send(action, "110", key)).isEqualTo(refusal);
        assertThat(send(action, "1", key).status()).isEqualTo(409);
        assertThat(balance()).isEqualByComparingTo("120");
        assertThat(send(action, "110", "new").status()).isEqualTo(201);
    }

    @Test
    void keysAreSharedAcrossActionsButSeparateForEachPerson() throws Exception {
        UUID other = UUID.randomUUID();
        UUID otherAccount = open(other);
        String body = body("deposit", "2");
        assertThat(send("deposit", "2", key).status()).isEqualTo(201);
        assertThat(send("withdraw", "2", key).status()).isEqualTo(409);
        assertThat(send("transfer", "2", key).status()).isEqualTo(409);
        String otherSource = body.replace(account.toString(), destination.toString());
        assertThat(postAs(user, "deposit", otherSource, key).status()).isEqualTo(409);
        assertThat(postAs(other, "deposit", body.replace(account.toString(), otherAccount.toString()), key)
                .status()).isEqualTo(201);
        assertThat(balance()).isEqualByComparingTo("102");
        assertThat(accounts.findById(otherAccount).orElseThrow().getBalance()).isEqualByComparingTo("102");
    }

    @ParameterizedTest
    @ValueSource(strings = {"deposit", "withdraw", "transfer"})
    void editingNotesOrCategoriesReplaysTheOriginalReceiptAndRefusal(String action) throws Exception {
        String original = body(action, "20").replace("}", action.equals("transfer")
                ? ",\"description\":\"original\"}"
                : ",\"description\":\"original\",\"category\":\"Other\"}");
        String edited = original.replace("original", "edited").replace("Other", "Travel");

        Reply receipt = postAs(user, action, original, key);
        assertThat(receipt.status()).isEqualTo(201);
        assertThat(receipt.body()).contains("original");
        assertThat(postAs(user, action, edited, key)).isEqualTo(receipt);
        assertThat(postAs(user, action, body(action, "20.00"), key)).isEqualTo(receipt);

        sql.update("UPDATE accounts SET is_active = false WHERE id = ?", account);
        Reply refused = postAs(user, action, original, "closed");
        assertThat(refused.status()).isEqualTo(404);
        sql.update("UPDATE accounts SET is_active = true WHERE id = ?", account);
        assertThat(postAs(user, action, edited, "closed")).isEqualTo(refused);
        assertThat(send(action, "21", "closed").status()).isEqualTo(409);
        assertThat(ledger.countByAccountId(account)).isOne();
    }

    @Test
    void retryConsultsTheFirstDecisionEvenIfTheAccountHasSinceChanged() throws Exception {
        Reply receipt = send("deposit", "2", key);
        assertThat(receipt.status()).isEqualTo(201);
        sql.update("UPDATE accounts SET is_active = false WHERE id = ?", account);
        assertThat(send("deposit", "2", key)).isEqualTo(receipt);
        Reply refusal = send("deposit", "2", "closed");
        assertThat(refusal.status()).isEqualTo(404);
        sql.update("UPDATE accounts SET is_active = true WHERE id = ?", account);
        assertThat(send("deposit", "2", "closed")).isEqualTo(refusal);
        assertThat(balance()).isEqualByComparingTo("102");
    }

    @Test
    void aRefusalAndASuccessOnUnrelatedAccountsCannotBothClaimTheKey() throws Exception {
        String deposit = body("deposit", "2").replace(account.toString(), destination.toString());
        var replies = race(List.of(() -> send("withdraw", "150", key),
                () -> postAs(user, "deposit", deposit, key)));
        assertThat(replies).extracting(Reply::status).isIn(List.of(400, 409), List.of(409, 201));
        assertThat(send("withdraw", "150", key).status()).isEqualTo(replies.getFirst().status());
        assertThat(postAs(user, "deposit", deposit, key).status()).isEqualTo(replies.getLast().status());
        assertThat(ledger.countByAccountId(destination)).isEqualTo(replies.getLast().status() == 201 ? 1 : 0);
    }

    @Test
    void withoutAKeyEachCallStillMovesMoney() throws Exception {
        for (int i = 0; i < 2; i++) {
            assertThat(send("deposit", "5", null).status()).isEqualTo(201);
            assertThat(send("withdraw", "2", " ").status()).isEqualTo(201);
        }
        assertThat(balance()).isEqualByComparingTo("106");
        assertThat(ledger.countByAccountId(account)).isEqualTo(4);
    }

    @Test
    void concurrentDepositAndWithdrawalDoNotLoseUpdates() throws Exception {
        assertThat(race(List.of(() -> send("deposit", "12", key), () -> send("withdraw", "17", "other"))))
                .extracting(Reply::status).containsOnly(201);
        assertThat(balance()).isEqualByComparingTo("95");
        assertThat(ledger.countByAccountId(account)).isEqualTo(2);
    }

    @Test
    void failureDuringBalanceWriteRollsBackReceiptAndAllowsRetry() throws Exception {
        // Fail inside Postgres, after the balance write and before commit.
        sql.execute("""
                CREATE FUNCTION interrupt_move() RETURNS trigger LANGUAGE plpgsql AS $$
                BEGIN RAISE EXCEPTION 'interrupted balance update'; END $$;
                CREATE TRIGGER interrupt_move AFTER UPDATE ON accounts FOR EACH ROW
                WHEN (NEW.id = '%s') EXECUTE FUNCTION interrupt_move()
                """.formatted(account));
        try {
            assertThat(send("deposit", "3", key).status()).isEqualTo(500);
            assertThat(balance()).isEqualByComparingTo("100");
            assertThat(ledger.countByAccountId(account)).isZero();
        } finally {
            sql.execute("DROP TRIGGER interrupt_move ON accounts; DROP FUNCTION interrupt_move()");
        }
        Reply retry = send("deposit", "3", key);
        assertThat(retry.status()).isEqualTo(201);
        assertThat(send("deposit", "3", key)).isEqualTo(retry);
        assertThat(balance()).isEqualByComparingTo("103");
    }

    @ParameterizedTest
    @ValueSource(strings = {"deposit", "withdraw", "transfer"})
    void settlementBeforeDeliveryCancelsEvenALateOriginal(String action) throws Exception {
        Reply cancelled = settle(action, "20", key);
        assertThat(cancelled.status()).isEqualTo(400);
        assertThat(cancelled.body()).contains("REFUSED", "Cancelled before it was made");
        assertThat(send(action, "20", key)).isEqualTo(cancelled);
        assertThat(settle(action, "20.00", key)).isEqualTo(cancelled);
        assertThat(settle(action, "21", key).status()).isEqualTo(409);
        assertThat(send(action, "21", key).status()).isEqualTo(409);
        assertThat(ledger.countByAccountId(account)).isZero();
        assertThat(ledger.countByAccountId(destination)).isZero();
        assertThat(balance()).isEqualByComparingTo("100");
    }

    @ParameterizedTest
    @ValueSource(strings = {"deposit", "withdraw", "transfer"})
    void settlementOnlyReturnsTheOriginalDecision(String action) throws Exception {
        String original = body(action, "20").replace("}", ",\"description\":\"before\"}");
        Reply paid = postAs(user, action, original, key);
        assertThat(paid.status()).isEqualTo(201);
        assertThat(settle(action, "20.00", key)).isEqualTo(paid);
        assertThat(settle(action.equals("withdraw") ? "deposit" : "withdraw", "20", key).status()).isEqualTo(409);
        assertThat(settle(action, "21", key).status()).isEqualTo(409);
        assertThat(ledger.countByAccountId(account)).isOne();
        sql.update("UPDATE accounts SET is_active = false WHERE id = ?", account);
        Reply refused = send(action, "5", "missing");
        assertThat(refused.status()).isEqualTo(404);
        assertThat(settle(action, "5", "missing")).isEqualTo(refused);
        assertThat(settle(action, "20", key)).isEqualTo(paid);
    }

    @Test
    void settlementWaitsForTheOriginalTransactionToCommit() throws Exception {
        var written = new CountDownLatch(1);
        var commit = new CountDownLatch(1);
        var started = new CountDownLatch(1);
        try (var pool = Executors.newFixedThreadPool(2)) {
            var original = pool.submit(() -> transactions.execute(tx -> {
                var receipt = service.deposit(new DepositRequest(account, BigDecimal.TEN, null, null), user, key);
                written.countDown();
                try {
                    assertThat(commit.await(10, TimeUnit.SECONDS)).isTrue();
                } catch (InterruptedException e) {
                    throw new AssertionError(e);
                }
                return receipt;
            }));
            assertThat(written.await(10, TimeUnit.SECONDS)).isTrue();
            var check = pool.submit(() -> {
                started.countDown();
                return settle("deposit", "10", key);
            });
            try {
                assertThat(started.await(10, TimeUnit.SECONDS)).isTrue();
                assertThatThrownBy(() -> check.get(300, TimeUnit.MILLISECONDS)).isInstanceOf(TimeoutException.class);
            } finally {
                commit.countDown();
            }
            Reply reply = check.get(10, TimeUnit.SECONDS);
            assertThat(reply.status()).isEqualTo(201);
            assertThat(reply.body()).contains(original.get().getId().toString());
            assertThat(balance()).isEqualByComparingTo("110");
            assertThat(ledger.countByAccountId(account)).isOne();
        }
    }

    @Test
    void simultaneousChecksStoreOneCancellation() throws Exception {
        var replies = race(List.of(() -> settle("withdraw", "5", key), () -> settle("withdraw", "5", key)));
        assertThat(replies.getFirst().status()).isEqualTo(400);
        assertThat(replies).containsOnly(replies.getFirst());
        assertThat(send("withdraw", "5", key)).isEqualTo(replies.getFirst());
        assertThat(ledger.countByAccountId(account)).isZero();
    }

    @Test
    void aMissingKeyOrInvalidCheckCannotCancelAnything() throws Exception {
        assertThat(settle("deposit", "1", null).status()).isEqualTo(400);
        assertThat(settle("deposit", "1", " ").status()).isEqualTo(400);
        assertThat(settle("other", "1", key).status()).isEqualTo(400);
        assertThat(send("withdraw", "1", key).status()).isEqualTo(201);
    }

    private Reply settle(String action, String amount, String idempotencyKey) throws Exception {
        String request = body(action, amount).replace("{", "{\"action\":\"" + action + "\",");
        return postAs(user, "settle", request, idempotencyKey);
    }

    private record Reply(int status, String body) {}

    private Reply send(String action, String amount, String idempotencyKey) throws Exception {
        return postAs(user, action, body(action, amount), idempotencyKey);
    }

    private String body(String action, String amount) {
        return action.equals("transfer")
                ? """
                  {"fromAccountId":"%s","toAccountId":"%s","amount":%s}
                  """.formatted(account, destination, amount)
                : """
                  {"accountId":"%s","amount":%s}
                  """.formatted(account, amount);
    }

    private Reply postAs(UUID owner, String action, String body, String idempotencyKey) throws Exception {
        var principal = new AuthenticatedUser(owner, "test@example.com");
        var auth = new UsernamePasswordAuthenticationToken(principal, null, List.of());
        var request = post("/api/transactions/" + action).with(authentication(auth))
                .contentType(MediaType.APPLICATION_JSON).content(body);
        if (idempotencyKey != null) {
            request.header("Idempotency-Key", idempotencyKey);
        }
        var response = mvc.perform(request).andReturn().getResponse();
        return new Reply(response.getStatus(), response.getContentAsString());
    }

    private List<Reply> race(List<Callable<Reply>> tasks) throws Exception {
        var start = new CyclicBarrier(tasks.size());
        try (var pool = Executors.newFixedThreadPool(tasks.size())) {
            var futures = tasks.stream().map(task -> pool.submit(() -> {
                start.await(10, TimeUnit.SECONDS);
                return task.call();
            })).toList();
            var results = new ArrayList<Reply>();
            for (var future : futures) {
                results.add(future.get(30, TimeUnit.SECONDS));
            }
            return results;
        }
    }

    private BigDecimal balance() {
        return accounts.findById(account).orElseThrow().getBalance();
    }

    private UUID open(UUID owner) {
        return accounts.save(Account.builder().userId(owner).accountType(AccountType.CHECKING)
                .accountNumber(UUID.randomUUID().toString().substring(0, 18))
                .balance(new BigDecimal("100.00")).build()).getId();
    }
}
