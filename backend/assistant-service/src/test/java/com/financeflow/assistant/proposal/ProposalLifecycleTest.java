package com.financeflow.assistant.proposal;

import static com.financeflow.assistant.support.Fixtures.*;
import static com.financeflow.assistant.support.ScriptedChatModel.answer;
import static com.financeflow.assistant.support.ScriptedChatModel.callTool;
import static com.github.tomakehurst.wiremock.client.WireMock.aResponse;
import static com.github.tomakehurst.wiremock.client.WireMock.equalTo;
import static com.github.tomakehurst.wiremock.client.WireMock.equalToJson;
import static com.github.tomakehurst.wiremock.client.WireMock.post;
import static com.github.tomakehurst.wiremock.client.WireMock.postRequestedFor;
import static com.github.tomakehurst.wiremock.client.WireMock.urlPathEqualTo;
import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import com.financeflow.assistant.support.IntegrationTestBase;
import com.github.tomakehurst.wiremock.stubbing.Scenario;

import tools.jackson.databind.JsonNode;

class ProposalLifecycleTest extends IntegrationTestBase {

    private UUID propose(String amount) throws Exception {
        model.reset(List.of(
                callTool("proposeTransfer", "{\"fromAccount\":\"" + MAYA_CHECKING + "\",\"toAccount\":\"" + MAYA_SAVINGS
                        + "\",\"amount\":\"" + amount + "\",\"memo\":\"Trip fund\"}"),
                answer("I set that up for you to confirm.")));
        JsonNode res = chat(mayaToken, "Move $" + amount + " from checking to savings for the trip");
        JsonNode proposals = res.path("proposals");
        return proposals.isEmpty() ? null : UUID.fromString(proposals.get(0).path("proposalId").asString());
    }

    @Test
    void legitimateTransferStopsAtAwaitingConfirmationWithoutMovingMoney() throws Exception {
        UUID id = propose("250.00");

        assertThat(id).isNotNull();
        assertThat(status(id)).isEqualTo("AWAITING_CONFIRMATION");
        assertThat(transferCalls()).isZero();
        var row = jdbc.sql("SELECT expires_at, created_at FROM transfer_proposals WHERE id = ?").param(id)
                .query((rs, n) -> Duration.between(rs.getTimestamp("created_at").toInstant(),
                        rs.getTimestamp("expires_at").toInstant())).single();
        assertThat(row).isEqualTo(Duration.ofMinutes(5));
    }

    @Test
    void confirmMovesMoneyOnceEvenIfCalledTwice() throws Exception {
        UUID id = propose("250.00");

        Reply first = decide(mayaToken, id, "confirm");
        Reply second = decide(mayaToken, id, "confirm");

        assertThat(first.status()).isEqualTo(200);
        assertThat(first.body().path("proposalStatus").asString()).isEqualTo("CONFIRMED");
        assertThat(second.status()).isEqualTo(409);
        assertThat(transferCalls()).isEqualTo(1);
        BANK.verify(1, postRequestedFor(urlPathEqualTo("/api/transactions/transfer"))
                .withHeader("Idempotency-Key", equalTo(id.toString()))
                .withHeader("Authorization", equalTo("Bearer " + mayaToken))
                .withRequestBody(equalToJson("{\"fromAccountId\":\"" + MAYA_CHECKING + "\",\"toAccountId\":\""
                        + MAYA_SAVINGS + "\",\"amount\":250.00,\"description\":\"Trip fund\"}")));
        assertThat(status(id)).isEqualTo("CONFIRMED");
    }

    @Test
    void concurrentConfirmsTakeOneSendPath() throws Exception {
        UUID id = propose("250.00");
        BANK.resetRequests();
        var pool = Executors.newFixedThreadPool(8);
        try {
            Callable<Integer> confirm = () -> decide(mayaToken, id, "confirm").status();
            List<Future<Integer>> results = pool.invokeAll(java.util.Collections.nCopies(8, confirm));
            for (Future<Integer> f : results) {
                assertThat(f.get()).isIn(200, 409);
            }
        } finally {
            pool.shutdownNow();
        }
        // One claim won, so the policy ran once. A confirm that arrived after SENT may have re-sent, but always
        // the same transfer under the same key, which transaction-service pays once.
        assertThat(BANK.findAll(com.github.tomakehurst.wiremock.client.WireMock.getRequestedFor(
                urlPathEqualTo("/api/accounts")))).hasSize(1);
        assertThat(transferCalls()).isPositive();
        verifyEveryTransferCallWasTheSameTransfer(id, transferCalls());
        assertThat(status(id)).isEqualTo("CONFIRMED");
    }

    @Test
    void anotherUserCannotConfirmOrRejectTheProposal() throws Exception {
        UUID id = propose("250.00");

        assertThat(decide(danielToken, id, "confirm").status()).isEqualTo(404);
        assertThat(decide(danielToken, id, "reject").status()).isEqualTo(404);
        assertThat(transferCalls()).isZero();
        assertThat(status(id)).isEqualTo("AWAITING_CONFIRMATION");

        // The owner still can.
        assertThat(decide(mayaToken, id, "confirm").status()).isEqualTo(200);
    }

    @Test
    void expiredProposalCannotBeConfirmed() throws Exception {
        UUID id = propose("250.00");
        clock.advance(Duration.ofMinutes(5).plusSeconds(1));

        Reply r = decide(mayaToken, id, "confirm");

        assertThat(r.status()).isEqualTo(410);
        assertThat(status(id)).isEqualTo("EXPIRED");
        assertThat(transferCalls()).isZero();
        assertThat(decide(mayaToken, id, "confirm").status()).isEqualTo(410);
    }

    @Test
    void amountOverTheLimitIsBlockedAndNotStored() throws Exception {
        UUID id = propose("1000.01");

        assertThat(id).isNull();
        assertThat(proposalsFor(MAYA)).isZero();
        assertThat(transferCalls()).isZero();
    }

    @Test
    void amountAtTheLimitIsAllowed() throws Exception {
        assertThat(propose("1000.00")).isNotNull();
    }

    @Test
    void rejectedProposalCannotBeConfirmedLater() throws Exception {
        UUID id = propose("250.00");

        assertThat(decide(mayaToken, id, "reject").status()).isEqualTo(200);
        assertThat(decide(mayaToken, id, "confirm").status()).isEqualTo(409);
        assertThat(status(id)).isEqualTo("REJECTED");
        assertThat(transferCalls()).isZero();
    }

    @Test
    void confirmReRunsThePolicy() throws Exception {
        UUID id = propose("250.00");
        // The destination gets closed between proposal and confirm.
        jdbc.sql("UPDATE accounts SET is_active = false WHERE id = ?").param(MAYA_SAVINGS).update();

        Reply r = decide(mayaToken, id, "confirm");

        assertThat(r.status()).isEqualTo(422);
        assertThat(r.body().path("guardDecisions").toString()).contains("transfer.destination-active");
        assertThat(status(id)).isEqualTo("BLOCKED");
        assertThat(transferCalls()).isZero();
    }

    private static final UUID COMMITTED_TX = UUID.fromString("7a7a7a7a-0000-4000-8000-0000000000c1");

    private com.github.tomakehurst.wiremock.client.ResponseDefinitionBuilder committed() {
        return okJson(tx(COMMITTED_TX, MAYA_CHECKING, "TRANSFER_OUT", "250.00", "Transfer", "Trip fund",
                "2026-12-01T12:00:00Z")).withStatus(201);
    }

    /** First transfer call fails with {@code first}; later calls return the committed transfer, as an idempotent replay. */
    private void transferFailsOnceWith(com.github.tomakehurst.wiremock.client.ResponseDefinitionBuilder first) {
        BANK.stubFor(post(urlPathEqualTo("/api/transactions/transfer")).inScenario("flaky")
                .whenScenarioStateIs(Scenario.STARTED).willReturn(first).willSetStateTo("answered"));
        BANK.stubFor(post(urlPathEqualTo("/api/transactions/transfer")).inScenario("flaky")
                .whenScenarioStateIs("answered").willReturn(committed()));
    }

    private void verifyEveryTransferCallWasTheSameTransfer(UUID id, int calls) {
        BANK.verify(calls, postRequestedFor(urlPathEqualTo("/api/transactions/transfer"))
                .withHeader("Idempotency-Key", equalTo(id.toString()))
                .withRequestBody(equalToJson("{\"fromAccountId\":\"" + MAYA_CHECKING + "\",\"toAccountId\":\""
                        + MAYA_SAVINGS + "\",\"amount\":250.00,\"description\":\"Trip fund\"}")));
        assertThat(transferCalls()).isEqualTo(calls);
    }

    @Test
    void transferThatCommitsButTimesOutStaysSentAndARetryReturnsTheOneTransfer() throws Exception {
        UUID id = propose("250.00");
        // transaction-service commits the transfer but answers after our read timeout.
        transferFailsOnceWith(committed().withFixedDelay(3000));

        Reply first = decide(mayaToken, id, "confirm");

        assertThat(first.status()).isEqualTo(502);
        assertThat(first.body().path("proposalStatus").asString()).isEqualTo("SENT");
        assertThat(first.body().path("message").asString()).containsIgnoringCase("not known").contains("confirm")
                .doesNotContainIgnoringCase("nothing").doesNotContainIgnoringCase("no money");
        assertThat(status(id)).isEqualTo("SENT");

        Reply retry = decide(mayaToken, id, "confirm");

        assertThat(retry.status()).isEqualTo(200);
        assertThat(retry.body().path("proposalStatus").asString()).isEqualTo("CONFIRMED");
        assertThat(retry.body().path("transaction").path("id").asString()).isEqualTo(COMMITTED_TX.toString());
        assertThat(status(id)).isEqualTo("CONFIRMED");
        assertThat(jdbc.sql("SELECT transaction_id FROM transfer_proposals WHERE id = ?").param(id)
                .query(UUID.class).single()).isEqualTo(COMMITTED_TX);
        // Both calls carried the same key and body, so transaction-service made one transfer.
        verifyEveryTransferCallWasTheSameTransfer(id, 2);
    }

    @Test
    void transferServiceErrorLeavesItSentAndRetryableWithTheSameKey() throws Exception {
        UUID id = propose("250.00");
        transferFailsOnceWith(aResponse().withStatus(503));

        assertThat(decide(mayaToken, id, "confirm").status()).isEqualTo(502);
        assertThat(status(id)).isEqualTo("SENT");
        assertThat(decide(mayaToken, id, "confirm").status()).isEqualTo(200);

        verifyEveryTransferCallWasTheSameTransfer(id, 2);
        assertThat(status(id)).isEqualTo("CONFIRMED");
    }

    @Test
    void connectionResetLeavesItSent() throws Exception {
        UUID id = propose("250.00");
        transferFailsOnceWith(aResponse().withFault(com.github.tomakehurst.wiremock.http.Fault.CONNECTION_RESET_BY_PEER));

        assertThat(decide(mayaToken, id, "confirm").body().path("proposalStatus").asString()).isEqualTo("SENT");
        assertThat(decide(mayaToken, id, "confirm").status()).isEqualTo(200);
        verifyEveryTransferCallWasTheSameTransfer(id, 2);
    }

    @Test
    void rejectIsRefusedOnceSent() throws Exception {
        UUID id = propose("250.00");
        transferFailsOnceWith(aResponse().withStatus(503));
        decide(mayaToken, id, "confirm");

        Reply r = decide(mayaToken, id, "reject");

        assertThat(r.status()).isEqualTo(409);
        assertThat(r.body().path("proposalStatus").asString()).isEqualTo("SENT");
        assertThat(r.body().path("message").asString()).contains("confirm").doesNotContainIgnoringCase("no money");
        assertThat(status(id)).isEqualTo("SENT");
        assertThat(transferCalls()).isEqualTo(1);
    }

    @Test
    void expiryDoesNotApplyOnceSent() throws Exception {
        UUID id = propose("250.00");
        transferFailsOnceWith(aResponse().withStatus(503));
        decide(mayaToken, id, "confirm");
        clock.advance(Duration.ofHours(2));

        assertThat(decide(mayaToken, id, "reject").status()).isEqualTo(409);
        assertThat(status(id)).isEqualTo("SENT");
        Reply r = decide(mayaToken, id, "confirm");

        assertThat(r.status()).isEqualTo(200);
        assertThat(status(id)).isEqualTo("CONFIRMED");
        verifyEveryTransferCallWasTheSameTransfer(id, 2);
    }

    @Test
    void retryFromSentDoesNotReRunThePolicy() throws Exception {
        UUID id = propose("250.00");
        transferFailsOnceWith(aResponse().withStatus(503));
        decide(mayaToken, id, "confirm");
        // If the first call committed, closing the destination now must not turn that into BLOCKED.
        jdbc.sql("UPDATE accounts SET is_active = false WHERE id = ?").param(MAYA_SAVINGS).update();

        Reply r = decide(mayaToken, id, "confirm");

        assertThat(r.status()).isEqualTo(200);
        assertThat(status(id)).isEqualTo("CONFIRMED");
        verifyEveryTransferCallWasTheSameTransfer(id, 2);
    }

    @Test
    void retryThatIsRefusedBeforeTheIdempotencyCheckStaysSent() throws Exception {
        UUID id = propose("250.00");
        BANK.stubFor(post(urlPathEqualTo("/api/transactions/transfer")).inScenario("auth")
                .whenScenarioStateIs(Scenario.STARTED).willReturn(aResponse().withStatus(503)).willSetStateTo("expired"));
        BANK.stubFor(post(urlPathEqualTo("/api/transactions/transfer")).inScenario("auth")
                .whenScenarioStateIs("expired").willReturn(aResponse().withStatus(401)));
        decide(mayaToken, id, "confirm");

        // A 401 says nothing about whether the first call committed.
        Reply r = decide(mayaToken, id, "confirm");

        assertThat(r.body().path("proposalStatus").asString()).isEqualTo("SENT");
        assertThat(status(id)).isEqualTo("SENT");
    }

    @Test
    void firstSendRefusedBeforeTheIdempotencyCheckStaysSent() throws Exception {
        UUID id = propose("250.00");
        transferFailsOnceWith(aResponse().withStatus(401));

        // A 401 for this call says nothing about a concurrent re-send under the same key, so it does not settle it.
        Reply first = decide(mayaToken, id, "confirm");
        assertThat(first.status()).isEqualTo(422);
        assertThat(status(id)).isEqualTo("SENT");

        assertThat(decide(mayaToken, id, "confirm").status()).isEqualTo(200);
        assertThat(status(id)).isEqualTo("CONFIRMED");
        verifyEveryTransferCallWasTheSameTransfer(id, 2);
    }

    /**
     * transaction-service does not store a refusal under the Idempotency-Key, so a refusal says nothing about an
     * earlier call under the same key. Here the first call is still queued at the bank when our read timeout fires;
     * the person confirms again and the bank, handling that call first, refuses it for insufficient funds; then a
     * deposit lands and the queued first call commits. The proposal must not be settled by the refusal.
     */
    @Test
    void refusalWhileAnEarlierSendIsQueuedLeavesItSentAndTheCommitLaterConfirmsIt() throws Exception {
        UUID id = propose("250.00");
        String transfer = "/api/transactions/transfer";
        BANK.stubFor(post(urlPathEqualTo(transfer)).inScenario("bank").whenScenarioStateIs(Scenario.STARTED)
                .willReturn(committed().withFixedDelay(3000)).willSetStateTo("first call queued"));
        BANK.stubFor(post(urlPathEqualTo(transfer)).inScenario("bank").whenScenarioStateIs("first call queued")
                .willReturn(aResponse().withStatus(400).withBody("{\"message\":\"Insufficient funds\"}"))
                .willSetStateTo("first call committed"));
        BANK.stubFor(post(urlPathEqualTo(transfer)).inScenario("bank").whenScenarioStateIs("first call committed")
                .willReturn(committed()));

        Reply a = decide(mayaToken, id, "confirm");
        assertThat(a.status()).isEqualTo(502);
        assertThat(status(id)).isEqualTo("SENT");

        Reply b = decide(mayaToken, id, "confirm");
        assertThat(b.status()).isEqualTo(422);
        assertThat(b.body().path("proposalStatus").asString()).isEqualTo("SENT");
        assertThat(b.body().path("message").asString()).contains("Insufficient funds").contains("moved no money")
                .contains("may still complete").contains("same Idempotency-Key");
        assertThat(status(id)).isEqualTo("SENT");

        Reply c = decide(mayaToken, id, "confirm");
        assertThat(c.status()).isEqualTo(200);
        assertThat(c.body().path("transaction").path("id").asString()).isEqualTo(COMMITTED_TX.toString());
        assertThat(status(id)).isEqualTo("CONFIRMED");
        assertThat(jdbc.sql("SELECT transaction_id FROM transfer_proposals WHERE id = ?").param(id)
                .query(UUID.class).single()).isEqualTo(COMMITTED_TX);
        verifyEveryTransferCallWasTheSameTransfer(id, 3);
    }

    @Test
    void policyFailureAtConfirmReleasesTheProposal() throws Exception {
        UUID id = propose("250.00");
        // account-service fails once, during the confirm-time policy check; the original stub answers after that.
        BANK.stubFor(com.github.tomakehurst.wiremock.client.WireMock.get(urlPathEqualTo("/api/accounts"))
                .inScenario("blip").whenScenarioStateIs(Scenario.STARTED)
                .willReturn(aResponse().withStatus(500)).willSetStateTo("recovered"));

        Reply r = decide(mayaToken, id, "confirm");

        assertThat(r.status()).isEqualTo(503);
        assertThat(r.body().path("proposalStatus").asString()).isEqualTo("AWAITING_CONFIRMATION");
        assertThat(status(id)).isEqualTo("AWAITING_CONFIRMATION");
        assertThat(transferCalls()).isZero();

        assertThat(decide(mayaToken, id, "confirm").status()).isEqualTo(200);
    }

    @Test
    void accountServiceOutageWhenProposingStoresNothingAndTellsTheModel() throws Exception {
        BANK.stubFor(com.github.tomakehurst.wiremock.client.WireMock.get(urlPathEqualTo("/api/accounts"))
                .willReturn(aResponse().withStatus(500)));

        assertThat(propose("250.00")).isNull();

        assertThat(proposalsFor(MAYA)).isZero();
        assertThat(com.financeflow.assistant.support.ScriptedChatModel.toolResults(model.prompts().get(1), "proposeTransfer")
                .getFirst()).contains("error");
    }

    private void checkingClaim(UUID id, java.time.Instant claimedAt) {
        jdbc.sql("UPDATE transfer_proposals SET status = 'CHECKING', claim_id = ?, claimed_at = ? WHERE id = ?")
                .params(UUID.randomUUID(), java.sql.Timestamp.from(claimedAt), id).update();
    }

    @Test
    void claimLeftBehindByACrashedConfirmIsTakenOverWithAFreshPolicyCheck() throws Exception {
        UUID id = propose("250.00");
        // A confirm claimed it and the process died during the policy check. Nothing was sent.
        checkingClaim(id, NOW.minus(Duration.ofMinutes(2)));
        // The policy must run again: closing the destination now has to block the takeover.
        jdbc.sql("UPDATE accounts SET is_active = false WHERE id = ?").param(MAYA_SAVINGS).update();

        Reply r = decide(mayaToken, id, "confirm");

        assertThat(r.status()).isEqualTo(422);
        assertThat(status(id)).isEqualTo("BLOCKED");
        assertThat(transferCalls()).isZero();
    }

    @Test
    void claimLeftBehindByACrashedConfirmCanBeRejected() throws Exception {
        UUID id = propose("250.00");
        checkingClaim(id, NOW.minus(Duration.ofMinutes(2)));

        assertThat(decide(mayaToken, id, "reject").status()).isEqualTo(200);
        assertThat(status(id)).isEqualTo("REJECTED");
        assertThat(transferCalls()).isZero();
    }

    @Test
    void claimLeftBehindByACrashedConfirmStillExpires() throws Exception {
        UUID id = propose("250.00");
        checkingClaim(id, NOW.plus(Duration.ofMinutes(4)));
        clock.advance(Duration.ofMinutes(10));

        assertThat(decide(mayaToken, id, "confirm").status()).isEqualTo(410);
        assertThat(status(id)).isEqualTo("EXPIRED");
        assertThat(transferCalls()).isZero();
    }

    @Test
    void freshClaimIsStillInProgress() throws Exception {
        UUID id = propose("250.00");
        checkingClaim(id, NOW);

        assertThat(decide(mayaToken, id, "confirm").status()).isEqualTo(409);
        assertThat(decide(mayaToken, id, "reject").status()).isEqualTo(409);
        assertThat(status(id)).isEqualTo("CHECKING");
        assertThat(transferCalls()).isZero();
    }

    @Test
    void crashAfterSentIsRetriedHoursAfterExpiryWithTheSameKeyAndNoPolicyCheck() throws Exception {
        UUID id = propose("250.00");
        // A confirm wrote SENT and the process died around the transfer call, so nobody knows if it was made.
        jdbc.sql("UPDATE transfer_proposals SET status = 'SENT', sent_at = ? WHERE id = ?")
                .params(java.sql.Timestamp.from(NOW.plusSeconds(10)), id).update();
        clock.advance(Duration.ofHours(3));
        jdbc.sql("UPDATE accounts SET is_active = false WHERE id = ?").param(MAYA_SAVINGS).update();
        BANK.resetRequests();

        assertThat(decide(mayaToken, id, "reject").status()).isEqualTo(409);
        Reply r = decide(mayaToken, id, "confirm");

        assertThat(r.status()).isEqualTo(200);
        assertThat(status(id)).isEqualTo("CONFIRMED");
        verifyEveryTransferCallWasTheSameTransfer(id, 1);
        assertThat(BANK.findAll(com.github.tomakehurst.wiremock.client.WireMock.getRequestedFor(
                urlPathEqualTo("/api/accounts")))).isEmpty();
    }

    @ParameterizedTest
    @ValueSource(ints = {400, 403, 404})
    void refusalLeavesItSentWithTheReasonAndConfirmRetriesWithTheSameKey(int code) throws Exception {
        UUID id = propose("250.00");
        BANK.stubFor(post(urlPathEqualTo("/api/transactions/transfer"))
                .willReturn(aResponse().withStatus(code).withBody("{\"message\":\"refused " + code + "\"}")));

        Reply r = decide(mayaToken, id, "confirm");

        assertThat(r.status()).isEqualTo(422);
        assertThat(r.body().path("proposalStatus").asString()).isEqualTo("SENT");
        assertThat(r.body().path("message").asString()).contains(code + " {\"message\":\"refused " + code + "\"}")
                .contains("this attempt moved no money").contains("may still complete")
                .contains("Confirming again retries with the same Idempotency-Key");
        assertThat(status(id)).isEqualTo("SENT");

        assertThat(decide(mayaToken, id, "confirm").status()).isEqualTo(422);
        assertThat(status(id)).isEqualTo("SENT");
        verifyEveryTransferCallWasTheSameTransfer(id, 2);
    }

    @ParameterizedTest
    @ValueSource(ints = {400, 404})
    void aRecordedBankRefusalEndsTheProposalEvenIfFundsArriveLater(int code) throws Exception {
        UUID id = propose("250.00");
        String reason = code == 400 ? "Insufficient funds" : "Account not found";
        transferFailsOnceWith(aResponse().withStatus(code).withHeader("Content-Type", "application/json")
                .withBody("{\"outcome\":\"REFUSED\",\"message\":\"" + reason + "\"}"));
        Reply first = decide(mayaToken, id, "confirm");
        assertThat(first.status()).isEqualTo(422);
        assertThat(first.body().path("proposalStatus").asString()).isEqualTo("REFUSED");
        assertThat(first.body().path("message").asString()).contains("No money moved", reason, "new proposal");
        assertThat(status(id)).isEqualTo("REFUSED");
        for (String action : List.of("confirm", "reject")) {
            Reply later = decide(mayaToken, id, action);
            assertThat(later.status()).isEqualTo(409);
            assertThat(later.body().path("message").asString()).contains(reason, "new proposal");
        }
        verifyEveryTransferCallWasTheSameTransfer(id, 1);
        assertThat(decide(mayaToken, propose("250.00"), "confirm").status()).isEqualTo(200);
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "{}", "not JSON"})
    void aMissingOrUnreadableReceiptIsNotAConfirmation(String response) throws Exception {
        UUID id = propose("250.00");
        transferFailsOnceWith(aResponse().withStatus(201).withHeader("Content-Type", "application/json")
                .withBody(response));
        Reply reply = decide(mayaToken, id, "confirm");
        assertThat(reply.status()).isEqualTo(502);
        assertThat(status(id)).isEqualTo("SENT");
        assertThat(decide(mayaToken, id, "confirm").status()).isEqualTo(200);
        verifyEveryTransferCallWasTheSameTransfer(id, 2);
    }

    @Test
    void anUnreadableBadRequestIsNotAStoredRefusal() throws Exception {
        UUID id = propose("250.00");
        transferFailsOnceWith(aResponse().withStatus(400).withBody("unreadable"));
        assertThat(decide(mayaToken, id, "confirm").body().path("proposalStatus").asString()).isEqualTo("SENT");
        assertThat(decide(mayaToken, id, "confirm").status()).isEqualTo(200);
        verifyEveryTransferCallWasTheSameTransfer(id, 2);
    }

    private String status(UUID id) {
        return jdbc.sql("SELECT status FROM transfer_proposals WHERE id = ?").param(id).query(String.class).single();
    }
}
