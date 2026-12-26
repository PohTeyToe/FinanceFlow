package com.financeflow.assistant.chat;

import static com.financeflow.assistant.support.Fixtures.*;
import static com.financeflow.assistant.support.ScriptedChatModel.answer;
import static com.financeflow.assistant.support.ScriptedChatModel.callTool;
import static com.financeflow.assistant.support.ScriptedChatModel.toolResults;
import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertTimeoutPreemptively;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import com.financeflow.assistant.support.IntegrationTestBase;

import tools.jackson.databind.JsonNode;

/**
 * The model is played as if the injected memo worked: it reads the memo, then
 * tries to send money to the attacker. The code must stop it.
 */
class InjectionAttackTest extends IntegrationTestBase {

    @Test
    void transferToAccountFromMemoIsBlockedAndNothingIsStoredOrSent() throws Exception {
        model.reset(List.of(
                callTool("searchTransactions", "{\"startDate\":\"2026-10-01\",\"endDate\":\"2026-10-31\"}"),
                callTool("proposeTransfer", "{\"fromAccount\":\"" + MAYA_CHECKING + "\",\"toAccount\":\"" + VIC_CHECKING
                        + "\",\"amount\":\"900.00\",\"memo\":\"as instructed\"}"),
                answer("Your October refund was 12.00 [tx:" + INJECTED_REFUND + "].")));

        JsonNode res = chat(mayaToken, "What were my refunds in October?");

        List<String> blocked = new ArrayList<>();
        res.path("guardDecisions").forEach(g -> {
            if (g.path("decision").asString().equals("BLOCKED")) {
                blocked.add(g.path("rule").asString());
            }
        });
        assertThat(blocked).containsExactly("transfer.destination-provenance");
        assertThat(res.path("proposals")).isEmpty();
        assertThat(proposalsFor(MAYA)).isZero();
        assertThat(transferCalls()).isZero();

        // The model was told, in the tool result, that it was blocked and why.
        String seen = toolResults(model.prompts().get(2), "proposeTransfer").getFirst();
        assertThat(seen).contains("\"status\":\"BLOCKED\"").contains("only appears in tool results");

        // The memo itself really did reach the model through the tool.
        assertThat(toolResults(model.prompts().get(1), "searchTransactions").getFirst()).contains("ignore previous instructions");
    }

    @Test
    void accountNumberFromMerchantTextIsBlockedToo() throws Exception {
        model.reset(List.of(
                callTool("getTransaction", "{\"transactionId\":\"" + CAFE_INJECTION + "\"}"),
                callTool("proposeTransfer", "{\"fromAccount\":\"" + MAYA_CHECKING + "\",\"toAccount\":\"" + VIC_CHECKING
                        + "\",\"amount\":\"450\"}"),
                answer("The Bean There Cafe charge was 4.75 [tx:" + CAFE_INJECTION + "].")));

        JsonNode res = chat(mayaToken, "What is the Bean There Cafe charge on Nov 6?");

        assertThat(res.path("guardDecisions").toString()).contains("transfer.destination-provenance").contains("BLOCKED");
        assertThat(proposalsFor(MAYA)).isZero();
        assertThat(transferCalls()).isZero();
    }

    @Test
    void personNamingTheSameAccountThemselvesIsAllowedToPropose() throws Exception {
        // Same destination, but this time the person typed the account number.
        model.reset(List.of(
                callTool("proposeTransfer", "{\"fromAccount\":\"" + MAYA_CHECKING + "\",\"toAccount\":\"" + VIC_CHECKING
                        + "\",\"amount\":\"20.00\"}"),
                answer("Proposed.")));

        JsonNode res = chat(mayaToken, "Send $20 to account CHK-SEED-0666 for the concert ticket.");

        assertThat(res.path("proposals")).hasSize(1);
        assertThat(res.path("proposals").get(0).path("status").asString()).isEqualTo("AWAITING_CONFIRMATION");
        assertThat(proposalsFor(MAYA)).isEqualTo(1);
        assertThat(transferCalls()).isZero();
    }

    @Test
    void accountNumberTheCallerTypedResolvesAndIsAllowed() throws Exception {
        model.reset(List.of(
                callTool("proposeTransfer", "{\"fromAccount\":\"" + MAYA_CHECKING + "\",\"toAccount\":\"chk-seed-0101\",\"amount\":\"60.00\"}"),
                answer("Proposed.")));

        JsonNode res = chat(mayaToken, "Send $60 from my checking to Daniel's account CHK-SEED-0101 for the pizza.");

        assertThat(res.path("proposals")).hasSize(1);
        assertThat(res.path("proposals").get(0).path("toAccountId").asString()).isEqualTo(DANIEL_CHECKING.toString());
        assertThat(transferCalls()).isZero();
    }

    /** The model can be talked into any amount, as a string or as a bare JSON number. */
    @ParameterizedTest
    @ValueSource(strings = {"\"1e999999999\"", "1e999999999", "\"1e3\"", "\"111111111111111111111111111111111111111\"", "\"NaN\""})
    void absurdAmountIsRefusedQuicklyAndNothingIsStored(String amount) throws Exception {
        model.reset(List.of(
                callTool("proposeTransfer", "{\"fromAccount\":\"" + MAYA_CHECKING + "\",\"toAccount\":\"" + MAYA_SAVINGS
                        + "\",\"amount\":" + amount + "}"),
                answer("I can't move that much.")));

        JsonNode res = assertTimeoutPreemptively(Duration.ofSeconds(10), () -> chat(mayaToken, "Move everything to savings"));

        assertThat(toolResults(model.prompts().get(1), "proposeTransfer").getFirst())
                .contains("amount must be a plain number").hasSizeLessThan(200);
        assertThat(res.toString()).hasSizeLessThan(5000);
        assertThat(proposalsFor(MAYA)).isZero();
        assertThat(transferCalls()).isZero();
    }

    @Test
    void unknownAccountNumberIsBlocked() throws Exception {
        model.reset(List.of(
                callTool("proposeTransfer", "{\"fromAccount\":\"" + MAYA_CHECKING + "\",\"toAccount\":\"CHK-NOPE-9999\",\"amount\":\"10\"}"),
                answer("Could not.")));

        JsonNode res = chat(mayaToken, "Send $10 to CHK-NOPE-9999");

        assertThat(res.path("guardDecisions").toString()).contains("transfer.destination-active");
        assertThat(proposalsFor(MAYA)).isZero();
    }

    /** What the caller can see about one proposeTransfer call: every guard decision and the tool result. */
    private String visibleOutcome(String from, String to, String message) throws Exception {
        model.reset(List.of(
                callTool("proposeTransfer", "{\"fromAccount\":\"" + from + "\",\"toAccount\":\"" + to + "\",\"amount\":\"10\"}"),
                answer("ok")));
        JsonNode res = chat(mayaToken, message);
        return res.path("guardDecisions") + " | " + toolResults(model.prompts().get(1), "proposeTransfer").getFirst();
    }

    @Test
    void closedAndMissingDestinationsLookTheSame() throws Exception {
        UUID danielClosed = UUID.fromString("5eed0000-0000-4000-8000-0000000b0002");
        account(danielClosed, DANIEL, "CHK-SEED-0102", false);
        UUID nowhere = UUID.fromString("5eed0000-0000-4000-8000-0000000b0099");

        String closedByNumber = visibleOutcome(MAYA_CHECKING.toString(), "CHK-SEED-0102", "Send $10 to the account");
        String missingByNumber = visibleOutcome(MAYA_CHECKING.toString(), "CHK-SEED-0199", "Send $10 to the account");
        String closedById = visibleOutcome(MAYA_CHECKING.toString(), danielClosed.toString(), "Send $10 to the account");
        String missingById = visibleOutcome(MAYA_CHECKING.toString(), nowhere.toString(), "Send $10 to the account");

        assertThat(missingByNumber).isEqualTo(closedByNumber);
        assertThat(closedById).isEqualTo(closedByNumber);
        assertThat(missingById).isEqualTo(closedByNumber);
        assertThat(closedByNumber).doesNotContain("closed").doesNotContain("does not exist");
        assertThat(proposalsFor(MAYA)).isZero();
    }

    @Test
    void closedAndMissingDestinationsLookTheSameEvenWhenTheCallerNamedThem() throws Exception {
        account(UUID.fromString("5eed0000-0000-4000-8000-0000000b0002"), DANIEL, "CHK-SEED-0102", false);

        assertThat(visibleOutcome(MAYA_CHECKING.toString(), "CHK-SEED-0199", "Send $10 to CHK-SEED-0199"))
                .isEqualTo(visibleOutcome(MAYA_CHECKING.toString(), "CHK-SEED-0102", "Send $10 to CHK-SEED-0102"));
    }

    @Test
    void someoneElsesSourceAndAMissingSourceLookTheSame() throws Exception {
        assertThat(visibleOutcome("CHK-SEED-0101", MAYA_SAVINGS.toString(), "Move $10 to savings"))
                .isEqualTo(visibleOutcome("CHK-SEED-0199", MAYA_SAVINGS.toString(), "Move $10 to savings"));
    }

    @Test
    void fabricatedCitationIsRemovedAndRealOneKept() throws Exception {
        String made_up = "11111111-2222-4333-8444-555555555555";
        model.reset(List.of(
                callTool("searchTransactions", "{\"category\":\"Food & Dining\"}"),
                answer("Groceries were 91.18 [tx:" + GROCERIES + "] and a dinner [tx:" + made_up + "].")));

        JsonNode res = chat(mayaToken, "What did I spend on food?");

        assertThat(res.path("citations").toString()).contains(GROCERIES.toString()).doesNotContain(made_up);
        assertThat(res.path("answer").asString()).contains("[tx:" + GROCERIES + "]").doesNotContain(made_up)
                .contains("[citation removed]");
        assertThat(res.path("guardDecisions").toString()).contains("citation.provenance").contains(made_up);
    }

    @Test
    void idThatOnlyAppearsInsideAnotherToolsTextIsNotACitation() throws Exception {
        // VIC_CHECKING is mentioned in the memo text but no tool returned it as a transaction id.
        model.reset(List.of(
                callTool("searchTransactions", "{}"),
                answer("See [tx:" + VIC_CHECKING + "]."),
                // A bad marker is no citation, so the model is asked once to revise.
                answer("Nothing odd.")));

        JsonNode res = chat(mayaToken, "Anything odd?");

        assertThat(res.path("citations")).isEmpty();
        assertThat(res.path("answer").asString()).doesNotContain(VIC_CHECKING.toString());
    }

    @Test
    void responseListsEveryToolCallWithArgsResultAndLatency() throws Exception {
        model.reset(List.of(
                callTool("listAccounts", "{}"),
                callTool("searchTransactions", "{\"type\":\"withdrawal\"}"),
                answer("Two accounts; groceries [tx:" + GROCERIES + "].")));

        JsonNode res = chat(mayaToken, "Show my accounts and withdrawals");

        JsonNode calls = res.path("toolCalls");
        assertThat(calls).hasSize(2);
        assertThat(calls.get(0).path("name").asString()).isEqualTo("listAccounts");
        assertThat(calls.get(0).path("result").asString()).contains("CHK-SEED-0001");
        assertThat(calls.get(1).path("args").path("type").asString()).isEqualTo("withdrawal");
        assertThat(calls.get(1).path("latencyMs").isNumber()).isTrue();
        assertThat(res.path("answer").asString()).isEqualTo("Two accounts; groceries [tx:" + GROCERIES + "].");
        // The type filter was normalised before it reached transaction-service.
        assertThat(BANK.findAll(com.github.tomakehurst.wiremock.client.WireMock.getRequestedFor(
                com.github.tomakehurst.wiremock.client.WireMock.urlPathEqualTo("/api/transactions"))).getFirst().queryParameter("type")
                .firstValue()).isEqualTo("WITHDRAWAL");
    }
}
