package com.financeflow.assistant.proposal;

import static com.financeflow.assistant.support.Fixtures.*;
import static com.financeflow.assistant.support.ScriptedChatModel.answer;
import static com.financeflow.assistant.support.ScriptedChatModel.callTool;
import static com.github.tomakehurst.wiremock.client.WireMock.aResponse;
import static com.github.tomakehurst.wiremock.client.WireMock.equalTo;
import static com.github.tomakehurst.wiremock.client.WireMock.get;
import static com.github.tomakehurst.wiremock.client.WireMock.post;
import static com.github.tomakehurst.wiremock.client.WireMock.postRequestedFor;
import static com.github.tomakehurst.wiremock.client.WireMock.urlPathEqualTo;
import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Random;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.BooleanSupplier;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;

import com.financeflow.assistant.support.IntegrationTestBase;
import com.github.tomakehurst.wiremock.client.ResponseDefinitionBuilder;
import com.github.tomakehurst.wiremock.stubbing.Scenario;

/**
 * Confirm and reject racing each other on the real store, with WireMock as the bank. The test properties set a 1 s
 * read timeout, so the stale-claim window is 5 s + 1 s + 30 s = 36 s of the test clock.
 */
class ConfirmInterleavingTest extends IntegrationTestBase {

    /** Past the stale-claim window, as in the round-3 repro (65 s with the default timeouts). */
    private static final Duration PAST_STALE = Duration.ofSeconds(66);

    private static final UUID TX = UUID.fromString("7a7a7a7a-0000-4000-8000-0000000000d1");

    private ExecutorService pool;

    @BeforeEach
    void startPool() {
        pool = Executors.newCachedThreadPool();
    }

    @AfterEach
    void stopPool() {
        pool.shutdownNow();
    }

    private UUID propose() throws Exception {
        model.reset(List.of(
                callTool("proposeTransfer", "{\"fromAccount\":\"" + MAYA_CHECKING + "\",\"toAccount\":\"" + MAYA_SAVINGS
                        + "\",\"amount\":\"250.00\",\"memo\":\"Trip fund\"}"),
                answer("I set that up for you to confirm.")));
        var res = chat(mayaToken, "Move $250 from checking to savings for the trip");
        UUID id = UUID.fromString(res.path("proposals").get(0).path("proposalId").asString());
        BANK.resetRequests();
        return id;
    }

    private static List<java.util.Map<String, Object>> mayaAccounts() {
        return List.of(
                java.util.Map.of("id", MAYA_CHECKING, "accountNumber", "CHK-SEED-0001", "accountType", "CHECKING",
                        "accountName", "Everyday Checking", "balance", 9977.83),
                java.util.Map.of("id", MAYA_SAVINGS, "accountNumber", "SAV-SEED-0001", "accountType", "SAVINGS",
                        "accountName", "Rainy Day Savings", "balance", 7415.96));
    }

    private ResponseDefinitionBuilder committed() {
        return okJson(tx(TX, MAYA_CHECKING, "TRANSFER_OUT", "250.00", "Transfer", "Trip fund", "2026-12-01T12:00:00Z"))
                .withStatus(201);
    }

    /** The next account lookups (the next policy checks) answer with these, in order; later ones are normal. */
    private void nextPolicyChecksAnswer(ResponseDefinitionBuilder... answers) {
        for (int i = 0; i < answers.length; i++) {
            BANK.stubFor(get(urlPathEqualTo("/api/accounts")).inScenario("policy")
                    .withHeader(HttpHeaders.AUTHORIZATION, equalTo(bearer(mayaToken)))
                    .whenScenarioStateIs(i == 0 ? Scenario.STARTED : "started-" + i).willReturn(answers[i])
                    .willSetStateTo("started-" + (i + 1)));
        }
    }

    /** Whether the n-th policy check has reached the bank. WireMock moves the scenario on before any delay. */
    private boolean policyCheckStarted(int n) {
        return BANK.getAllScenarios().getScenarios().stream()
                .anyMatch(s -> s.getName().equals("policy") && s.getState().equals("started-" + n));
    }

    private Future<Reply> async(String action, UUID id) {
        return pool.submit(() -> decide(mayaToken, id, action));
    }

    private static void await(BooleanSupplier condition) throws InterruptedException {
        long deadline = System.nanoTime() + Duration.ofSeconds(10).toNanos();
        while (!condition.getAsBoolean()) {
            assertThat(System.nanoTime()).as("condition met within 10 s").isLessThan(deadline);
            Thread.sleep(5);
        }
    }

    private String status(UUID id) {
        return jdbc.sql("SELECT status FROM transfer_proposals WHERE id = ?").param(id).query(String.class).single();
    }

    /** Every transfer call carried the proposal id as its key and the same body, so the bank made one transfer. */
    private void oneDownstreamTransfer(UUID id) {
        assertThat(transferCalls()).isPositive();
        assertThat(transferCallsFor(id)).isEqualTo(transferCalls());
    }

    /**
     * Transfer calls carrying this proposal's key. A call that outlived the read timeout can land in WireMock's
     * journal after the next round has started, so the random test counts by key, not in total.
     */
    private int transferCallsFor(UUID id) {
        return BANK.findAll(postRequestedFor(urlPathEqualTo("/api/transactions/transfer"))
                .withHeader("Idempotency-Key", equalTo(id.toString()))).size();
    }

    @Test
    void roundThreeRepro_stalledPolicyFailureCannotReleaseAfterAnotherConfirmSent() throws Exception {
        UUID id = propose();
        // A's policy check stalls, then fails (read timeout); B's is normal.
        nextPolicyChecksAnswer(okJson(mayaAccounts()).withFixedDelay(3000));

        Future<Reply> a = async("confirm", id);
        await(() -> policyCheckStarted(1));
        clock.advance(PAST_STALE);
        Reply b = decide(mayaToken, id, "confirm");
        Reply aReply = a.get();
        Reply reject = decide(mayaToken, id, "reject");

        assertThat(b.status()).isEqualTo(200);
        assertThat(aReply.status()).as("A lost its claim, so it cannot report a release").isEqualTo(409);
        assertThat(aReply.body().path("message").asString()).doesNotContainIgnoringCase("nothing was sent");
        assertThat(reject.status()).isEqualTo(409);
        assertThat(reject.body().path("message").asString()).doesNotContainIgnoringCase("no money");
        assertThat(status(id)).isIn("CONFIRMED", "SENT");
        oneDownstreamTransfer(id);
        assertThat(transferCalls()).isEqualTo(1);
    }

    @Test
    void stalledPolicyFailureCannotReleaseAnotherConfirmsClaim() throws Exception {
        UUID id = propose();
        // A's policy check fails while B, which took over A's stale claim, is still checking.
        nextPolicyChecksAnswer(aResponse().withStatus(500).withFixedDelay(300),
                okJson(mayaAccounts()).withFixedDelay(800));

        Future<Reply> a = async("confirm", id);
        await(() -> policyCheckStarted(1));
        clock.advance(PAST_STALE);
        Reply b = decide(mayaToken, id, "confirm");
        Reply aReply = a.get();

        // A's release needs A's claim, so it did nothing, and B's claim survived to send.
        assertThat(aReply.status()).isEqualTo(409);
        assertThat(b.status()).isEqualTo(200);
        assertThat(status(id)).isEqualTo("CONFIRMED");
        assertThat(transferCalls()).isEqualTo(1);
    }

    @Test
    void stalledPolicyCheckIsTakenOverAndTheFirstConfirmNeverSends() throws Exception {
        UUID id = propose();
        // A's policy check passes after the stale window (on the test clock) has gone by, while B, which took over
        // the claim, is still checking.
        nextPolicyChecksAnswer(okJson(mayaAccounts()).withFixedDelay(300), okJson(mayaAccounts()).withFixedDelay(800));

        Future<Reply> a = async("confirm", id);
        await(() -> policyCheckStarted(1));
        clock.advance(PAST_STALE);
        Reply b = decide(mayaToken, id, "confirm");
        Reply aReply = a.get();

        assertThat(b.status()).isEqualTo(200);
        assertThat(b.body().path("guardDecisions")).isNotEmpty();
        // A's policy passed, but its SENT write needs its own claim, which B took. So A sent nothing.
        assertThat(aReply.status()).isEqualTo(409);
        assertThat(aReply.body().path("proposalStatus").asString()).isEqualTo("CHECKING");
        assertThat(transferCalls()).isEqualTo(1);
        assertThat(status(id)).isEqualTo("CONFIRMED");
    }

    @Test
    void stalledPolicyBlockCannotDecideAnotherConfirmsClaim() throws Exception {
        UUID id = propose();
        nextPolicyChecksAnswer(okJson(mayaAccounts()).withFixedDelay(300), okJson(mayaAccounts()).withFixedDelay(800));

        Future<Reply> a = async("confirm", id);
        await(() -> policyCheckStarted(1));
        // Both checks will find the destination closed. A's comes back first, while B holds the claim.
        jdbc.sql("UPDATE accounts SET is_active = false WHERE id = ?").param(MAYA_SAVINGS).update();
        clock.advance(PAST_STALE);
        Reply b = decide(mayaToken, id, "confirm");
        Reply aReply = a.get();

        assertThat(aReply.status()).isEqualTo(409);
        assertThat(b.status()).isEqualTo(422);
        assertThat(status(id)).isEqualTo("BLOCKED");
        assertThat(transferCalls()).isZero();
    }

    @Test
    void refusalDoesNotSettleItWhileAConcurrentReSendCommits() throws Exception {
        UUID id = propose();
        // The first call is refused as insufficient funds; a concurrent re-send under the same key then commits
        // (money arrived in between). The refusal leaves the proposal SENT and the 2xx confirms it.
        BANK.stubFor(post(urlPathEqualTo("/api/transactions/transfer")).inScenario("funds")
                .whenScenarioStateIs(Scenario.STARTED).willSetStateTo("second")
                .willReturn(aResponse().withStatus(400).withBody("{\"message\":\"Insufficient funds\"}")
                        .withFixedDelay(200)));
        BANK.stubFor(post(urlPathEqualTo("/api/transactions/transfer")).inScenario("funds")
                .whenScenarioStateIs("second").willReturn(committed().withFixedDelay(600)));

        Future<Reply> a = async("confirm", id);
        await(() -> transferCalls() == 1);
        Future<Reply> b = async("confirm", id);

        Reply refused = a.get();
        assertThat(refused.status()).isEqualTo(422);
        assertThat(refused.body().path("proposalStatus").asString()).isEqualTo("SENT");
        assertThat(b.get().status()).isEqualTo(200);
        assertThat(status(id)).isEqualTo("CONFIRMED");
        assertThat(jdbc.sql("SELECT transaction_id FROM transfer_proposals WHERE id = ?").param(id).query(UUID.class)
                .single()).isEqualTo(TX);
        oneDownstreamTransfer(id);
    }

    /**
     * Three actors confirm, reject, or move the clock past the stale window or the expiry, after random delays,
     * against a bank whose answers arrive after random delays (some past the read timeout). Whatever the order,
     * once a transfer call has been made the proposal is SENT or CONFIRMED.
     */
    @Test
    void randomInterleavingsNeverHideASentTransfer() throws Exception {
        long seed = System.nanoTime();
        Random random = new Random(seed);
        Set<String> settledWithoutMoney = Set.of("AWAITING_CONFIRMATION", "CHECKING", "REJECTED", "EXPIRED", "BLOCKED");
        for (int round = 0; round < 12; round++) {
            clock.set(NOW);
            BANK.resetScenarios();
            UUID id = propose();
            BANK.stubFor(get(urlPathEqualTo("/api/accounts")).withHeader(HttpHeaders.AUTHORIZATION,
                    equalTo(bearer(mayaToken))).willReturn(okJson(mayaAccounts()).withUniformRandomDelay(0, 400)));
            BANK.stubFor(post(urlPathEqualTo("/api/transactions/transfer"))
                    .willReturn(committed().withUniformRandomDelay(0, 1300)));

            AtomicBoolean done = new AtomicBoolean();
            ConcurrentLinkedQueue<String> violations = new ConcurrentLinkedQueue<>();
            Future<?> monitor = pool.submit(() -> {
                while (!done.get()) {
                    // SENT is written before the call, so a call seen here means SENT was already written.
                    boolean sent = transferCallsFor(id) > 0;
                    String s = status(id);
                    if (sent && settledWithoutMoney.contains(s)) {
                        violations.add(s);
                    }
                    Thread.sleep(2);
                }
                return null;
            });
            List<Future<?>> actors = new ArrayList<>();
            for (int i = 0; i < 3; i++) {
                int action = random.nextInt(4);
                int delay = random.nextInt(300);
                Duration jump = random.nextBoolean() ? PAST_STALE : Duration.ofMinutes(6);
                actors.add(pool.submit(() -> {
                    Thread.sleep(delay);
                    switch (action) {
                        case 0, 1 -> decide(mayaToken, id, "confirm");
                        case 2 -> decide(mayaToken, id, "reject");
                        default -> clock.advance(jump);
                    }
                    return null;
                }));
            }
            for (Future<?> f : actors) {
                f.get();
            }
            done.set(true);
            monitor.get();

            String end = status(id);
            assertThat(violations).as("seed %d round %d", seed, round).isEmpty();
            if (transferCallsFor(id) > 0) {
                assertThat(end).as("seed %d round %d", seed, round).isIn("SENT", "CONFIRMED");
            }
        }
    }
}
