package com.financeflow.assistant.chat;

import static com.financeflow.assistant.support.Fixtures.*;
import static com.financeflow.assistant.support.ScriptedChatModel.answer;
import static com.financeflow.assistant.support.ScriptedChatModel.callTool;
import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.List;

import org.junit.jupiter.api.Test;
import org.springframework.ai.chat.messages.Message;
import org.springframework.ai.chat.prompt.Prompt;
import org.springframework.ai.model.tool.ToolCallingChatOptions;

import com.financeflow.assistant.support.IntegrationTestBase;

import tools.jackson.databind.JsonNode;

/** Citations are enforced in code, not left to the prompt. */
class CitationEnforcementTest extends IntegrationTestBase {

    private static List<String> rules(JsonNode res, String decision) {
        List<String> out = new ArrayList<>();
        res.path("guardDecisions").forEach(g -> {
            if (g.path("decision").asString().equals(decision)) {
                out.add(g.path("rule").asString());
            }
        });
        return out;
    }

    private static String text(Prompt p) {
        return String.join("\n", p.getInstructions().stream().map(Message::getText).toList());
    }

    @Test
    void answerWithoutCitationsIsSentBackOnceForRevision() throws Exception {
        model.reset(List.of(
                callTool("searchTransactions", "{\"category\":\"Food & Dining\"}"),
                answer("You spent 91.18 at Green Basket Market."),
                answer("You spent 91.18 at Green Basket Market [tx:" + GROCERIES + "].")));

        JsonNode res = chat(mayaToken, "What did I spend on food?");

        assertThat(res.path("answer").asString()).isEqualTo("You spent 91.18 at Green Basket Market [tx:" + GROCERIES + "].");
        assertThat(res.path("citations").toString()).contains(GROCERIES.toString());
        assertThat(rules(res, "BLOCKED")).containsExactly("citation.missing");
        assertThat(rules(res, "ALLOWED")).contains("citation.provenance");

        // The revision round saw the draft and the tool data, and had no tools to call.
        assertThat(model.prompts()).hasSize(3);
        Prompt revision = model.prompts().get(2);
        assertThat(text(revision)).contains("You spent 91.18 at Green Basket Market.").contains(GROCERIES.toString());
        assertThat(revision.getOptions() instanceof ToolCallingChatOptions o && o.getToolCallbacks() != null
                && !o.getToolCallbacks().isEmpty()).isFalse();
    }

    @Test
    void answerThatStillHasNoCitationsIsReturnedWithTheDecisionVisible() throws Exception {
        model.reset(List.of(
                callTool("searchTransactions", "{}"),
                answer("You had three transactions."),
                answer("You had three transactions, really.")));

        JsonNode res = chat(mayaToken, "How many transactions?");

        assertThat(res.path("answer").asString()).isEqualTo("You had three transactions, really.");
        assertThat(res.path("citations")).isEmpty();
        assertThat(rules(res, "BLOCKED")).containsExactly("citation.missing", "citation.missing");
        assertThat(model.prompts()).hasSize(3);
    }

    @Test
    void noRevisionWhenNoToolReturnedTransactions() throws Exception {
        model.reset(List.of(callTool("listAccounts", "{}"), answer("You have two accounts.")));

        JsonNode res = chat(mayaToken, "How many accounts do I have?");

        assertThat(res.path("answer").asString()).isEqualTo("You have two accounts.");
        assertThat(res.path("guardDecisions")).isEmpty();
        assertThat(model.prompts()).hasSize(2);
    }

    @Test
    void madeUpIdInPlainTextIsRemovedAndFlagged() throws Exception {
        String madeUp = "11111111-2222-4333-8444-555555555555";
        model.reset(List.of(
                callTool("searchTransactions", "{}"),
                answer("Groceries [tx:" + GROCERIES + "], and refund " + madeUp + " was reversed.")));

        JsonNode res = chat(mayaToken, "Anything odd?");

        assertThat(res.path("answer").asString()).doesNotContain(madeUp).contains("[tx:" + GROCERIES + "]");
        assertThat(rules(res, "BLOCKED")).containsExactly("answer.id-provenance");
        assertThat(res.path("guardDecisions").toString()).contains(madeUp);
    }

    @Test
    void idsFromToolResultsOrTheCustomersMessageStayInPlainText() throws Exception {
        model.reset(List.of(
                callTool("searchTransactions", "{}"),
                answer("Groceries [tx:" + GROCERIES + "] were paid from account " + MAYA_CHECKING
                        + "; the memo names " + VIC_CHECKING + ", and you asked about " + DANIEL_CHECKING + ".")));

        JsonNode res = chat(mayaToken, "Did I ever pay " + DANIEL_CHECKING + "?");

        assertThat(res.path("answer").asString()).contains(MAYA_CHECKING.toString()).contains(VIC_CHECKING.toString())
                .contains(DANIEL_CHECKING.toString());
        assertThat(rules(res, "BLOCKED")).isEmpty();
    }
}
