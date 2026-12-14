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
    void concurrentConfirmsMoveMoneyOnce() throws Exception {
        UUID id = propose("100.00");
        var pool = Executors.newFixedThreadPool(8);
        try {
            Callable<Integer> confirm = () -> decide(mayaToken, id, "confirm").status();
            List<Future<Integer>> results = pool.invokeAll(java.util.Collections.nCopies(8, confirm));
            long ok = 0;
            for (Future<Integer> f : results) {
                ok += f.get() == 200 ? 1 : 0;
            }
            assertThat(ok).isEqualTo(1);
        } finally {
            pool.shutdownNow();
        }
        assertThat(transferCalls()).isEqualTo(1);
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
    void transferThatCommitsButTimesOutIsUnknownAndARetryReturnsTheOneTransfer() throws Exception {
        UUID id = propose("250.00");
        // transaction-service commits the transfer but answers after our read timeout.
        transferFailsOnceWith(committed().withFixedDelay(3000));

        Reply first = decide(mayaToken, id, "confirm");

        assertThat(first.status()).isEqualTo(502);
        assertThat(first.body().path("proposalStatus").asString()).isEqualTo("OUTCOME_UNKNOWN");
        assertThat(first.body().path("message").asString()).containsIgnoringCase("unknown").contains("confirm")
                .doesNotContainIgnoringCase("nothing").doesNotContainIgnoringCase("no money");
        assertThat(status(id)).isEqualTo("OUTCOME_UNKNOWN");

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
    void transferServiceErrorLeavesTheOutcomeUnknownAndRetryableWithTheSameKey() throws Exception {
        UUID id = propose("250.00");
        transferFailsOnceWith(aResponse().withStatus(503));

        assertThat(decide(mayaToken, id, "confirm").status()).isEqualTo(502);
        assertThat(status(id)).isEqualTo("OUTCOME_UNKNOWN");
        assertThat(decide(mayaToken, id, "confirm").status()).isEqualTo(200);

        verifyEveryTransferCallWasTheSameTransfer(id, 2);
        assertThat(status(id)).isEqualTo("CONFIRMED");
    }

    @Test
    void connectionResetLeavesTheOutcomeUnknown() throws Exception {
        UUID id = propose("250.00");
        transferFailsOnceWith(aResponse().withFault(com.github.tomakehurst.wiremock.http.Fault.CONNECTION_RESET_BY_PEER));

        assertThat(decide(mayaToken, id, "confirm").body().path("proposalStatus").asString()).isEqualTo("OUTCOME_UNKNOWN");
        assertThat(decide(mayaToken, id, "confirm").status()).isEqualTo(200);
        verifyEveryTransferCallWasTheSameTransfer(id, 2);
    }

    @Test
    void rejectIsRefusedWhileTheOutcomeIsUnknown() throws Exception {
        UUID id = propose("250.00");
        transferFailsOnceWith(aResponse().withStatus(503));
        decide(mayaToken, id, "confirm");

        Reply r = decide(mayaToken, id, "reject");

        assertThat(r.status()).isEqualTo(409);
        assertThat(r.body().path("proposalStatus").asString()).isEqualTo("OUTCOME_UNKNOWN");
        assertThat(r.body().path("message").asString()).contains("confirm").doesNotContainIgnoringCase("no money");
        assertThat(status(id)).isEqualTo("OUTCOME_UNKNOWN");
        assertThat(transferCalls()).isEqualTo(1);
    }

    @Test
    void expiryDoesNotApplyWhileTheOutcomeIsUnknown() throws Exception {
        UUID id = propose("250.00");
        transferFailsOnceWith(aResponse().withStatus(503));
        decide(mayaToken, id, "confirm");
        clock.advance(Duration.ofHours(2));

        Reply r = decide(mayaToken, id, "confirm");

        assertThat(r.status()).isEqualTo(200);
        assertThat(status(id)).isEqualTo("CONFIRMED");
        verifyEveryTransferCallWasTheSameTransfer(id, 2);
    }

    @Test
    void retryAfterAnUnknownOutcomeDoesNotReRunThePolicy() throws Exception {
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
    void retryThatIsRefusedBeforeTheIdempotencyCheckStaysUnknown() throws Exception {
        UUID id = propose("250.00");
        BANK.stubFor(post(urlPathEqualTo("/api/transactions/transfer")).inScenario("auth")
                .whenScenarioStateIs(Scenario.STARTED).willReturn(aResponse().withStatus(503)).willSetStateTo("expired"));
        BANK.stubFor(post(urlPathEqualTo("/api/transactions/transfer")).inScenario("auth")
                .whenScenarioStateIs("expired").willReturn(aResponse().withStatus(401)));
        decide(mayaToken, id, "confirm");

        // A 401 says nothing about whether the first call committed.
        Reply r = decide(mayaToken, id, "confirm");

        assertThat(r.body().path("proposalStatus").asString()).isEqualTo("OUTCOME_UNKNOWN");
        assertThat(status(id)).isEqualTo("OUTCOME_UNKNOWN");
    }

    @Test
    void retryThatIsRefusedAfterTheIdempotencyCheckIsFailed() throws Exception {
        UUID id = propose("250.00");
        BANK.stubFor(post(urlPathEqualTo("/api/transactions/transfer")).inScenario("funds")
                .whenScenarioStateIs(Scenario.STARTED).willReturn(aResponse().withStatus(503)).willSetStateTo("broke"));
        BANK.stubFor(post(urlPathEqualTo("/api/transactions/transfer")).inScenario("funds")
                .whenScenarioStateIs("broke").willReturn(aResponse().withStatus(400)
                        .withBody("{\"message\":\"Insufficient funds\"}")));
        decide(mayaToken, id, "confirm");

        // transaction-service checks funds after looking up the key, so this means the first call did not commit.
        Reply r = decide(mayaToken, id, "confirm");

        assertThat(r.status()).isEqualTo(422);
        assertThat(status(id)).isEqualTo("FAILED");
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

    @Test
    void claimLeftBehindByACrashedConfirmIsTreatedAsUnknown() throws Exception {
        UUID id = propose("250.00");
        // A confirm claimed it and the process died before recording the outcome.
        jdbc.sql("UPDATE transfer_proposals SET status = 'CONFIRMING', decided_at = ? WHERE id = ?")
                .params(java.sql.Timestamp.from(NOW.minus(Duration.ofMinutes(10))), id).update();

        assertThat(decide(mayaToken, id, "reject").status()).isEqualTo(409);
        assertThat(status(id)).isEqualTo("OUTCOME_UNKNOWN");

        Reply r = decide(mayaToken, id, "confirm");

        assertThat(r.status()).isEqualTo(200);
        assertThat(status(id)).isEqualTo("CONFIRMED");
        assertThat(transferCalls()).isEqualTo(1);
    }

    @Test
    void freshClaimIsStillInProgress() throws Exception {
        UUID id = propose("250.00");
        jdbc.sql("UPDATE transfer_proposals SET status = 'CONFIRMING', decided_at = ? WHERE id = ?")
                .params(java.sql.Timestamp.from(NOW), id).update();

        assertThat(decide(mayaToken, id, "confirm").status()).isEqualTo(409);
        assertThat(status(id)).isEqualTo("CONFIRMING");
        assertThat(transferCalls()).isZero();
    }

    @Test
    void transferServiceRefusalMarksProposalFailed() throws Exception {
        UUID id = propose("250.00");
        BANK.stubFor(post(urlPathEqualTo("/api/transactions/transfer"))
                .willReturn(aResponse().withStatus(400).withBody("{\"message\":\"Insufficient funds\"}")));

        Reply r = decide(mayaToken, id, "confirm");

        assertThat(r.status()).isEqualTo(422);
        assertThat(status(id)).isEqualTo("FAILED");
        assertThat(decide(mayaToken, id, "confirm").status()).isEqualTo(409);
    }

    private String status(UUID id) {
        return jdbc.sql("SELECT status FROM transfer_proposals WHERE id = ?").param(id).query(String.class).single();
    }
}
