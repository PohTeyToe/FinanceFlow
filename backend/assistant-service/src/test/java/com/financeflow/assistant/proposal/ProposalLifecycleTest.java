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
                callTool("proposeTransfer", "{\"fromAccountId\":\"" + MAYA_CHECKING + "\",\"toAccountId\":\"" + MAYA_SAVINGS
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

    @Test
    void transferServiceOutageLeavesProposalRetryableWithTheSameIdempotencyKey() throws Exception {
        UUID id = propose("250.00");
        BANK.stubFor(post(urlPathEqualTo("/api/transactions/transfer")).inScenario("outage")
                .whenScenarioStateIs(Scenario.STARTED).willReturn(aResponse().withStatus(503)).willSetStateTo("up"));
        BANK.stubFor(post(urlPathEqualTo("/api/transactions/transfer")).inScenario("outage").whenScenarioStateIs("up")
                .willReturn(okJson(tx(UUID.randomUUID(), MAYA_CHECKING, "TRANSFER_OUT", "250.00", "Transfer", "Trip fund",
                        "2026-12-01T12:00:00Z"))));

        assertThat(decide(mayaToken, id, "confirm").status()).isEqualTo(502);
        assertThat(status(id)).isEqualTo("AWAITING_CONFIRMATION");
        assertThat(decide(mayaToken, id, "confirm").status()).isEqualTo(200);

        BANK.verify(2, postRequestedFor(urlPathEqualTo("/api/transactions/transfer"))
                .withHeader("Idempotency-Key", equalTo(id.toString())));
        assertThat(status(id)).isEqualTo("CONFIRMED");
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
