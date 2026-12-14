package com.financeflow.assistant.trace;

import static com.financeflow.assistant.support.Fixtures.*;
import static com.financeflow.assistant.support.ScriptedChatModel.answer;
import static com.financeflow.assistant.support.ScriptedChatModel.callTool;
import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.UUID;

import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

import com.financeflow.assistant.support.IntegrationTestBase;
import com.networknt.schema.Error;
import com.networknt.schema.Schema;
import com.networknt.schema.SchemaRegistry;
import com.networknt.schema.SpecificationVersion;

import tools.jackson.databind.JsonNode;

/** Recorded traces match docs/assistant/trace.schema.json, and so does every committed run. */
class TraceRecordingTest extends IntegrationTestBase {

    static final Path DOCS = Path.of("../../docs/assistant");
    static Path traceDir;

    @DynamicPropertySource
    static void traceDir(DynamicPropertyRegistry r) throws IOException {
        traceDir = Files.createTempDirectory("assistant-traces");
        r.add("assistant.trace.dir", traceDir::toString);
    }

    @AfterAll
    static void removeTraceDir() throws IOException {
        if (traceDir != null) {
            try (var files = Files.walk(traceDir)) {
                for (Path f : files.sorted(java.util.Comparator.reverseOrder()).toList()) {
                    Files.deleteIfExists(f);
                }
            }
        }
    }

    static Schema schema() throws IOException {
        return SchemaRegistry.withDefaultDialect(SpecificationVersion.DRAFT_2020_12)
                .getSchema(Files.readString(DOCS.resolve("trace.schema.json")));
    }

    @Test
    void proposalRunIsRecordedInOrderAndConfirmIsAppended() throws Exception {
        model.reset(List.of(
                callTool("listAccounts", "{}"),
                callTool("proposeTransfer", "{\"fromAccount\":\"" + MAYA_CHECKING + "\",\"toAccount\":\"" + MAYA_SAVINGS
                        + "\",\"amount\":\"250.00\",\"memo\":\"Trip fund\"}"),
                answer("Proposed; confirm it in the app.")));
        JsonNode res = chat(mayaToken, "Move $250 from checking to savings");
        UUID traceId = UUID.fromString(res.path("traceId").asString());
        UUID proposalId = UUID.fromString(res.path("proposals").get(0).path("proposalId").asString());

        JsonNode trace = json.readTree(Files.readString(traceDir.resolve(traceId + ".json")));
        assertThat(schema().validate(trace)).isEmpty();
        assertThat(trace.path("backend").asString()).isEqualTo("scripted");
        assertThat(trace.path("message").asString()).isEqualTo("Move $250 from checking to savings");
        List<String> types = trace.path("steps").valueStream().map(s -> s.path("type").asString()).toList();
        assertThat(types).containsExactly("model", "tool_call", "model", "tool_call", "guard", "guard", "guard", "guard",
                "guard", "proposal", "model");
        assertThat(trace.path("steps").get(9).path("proposalId").asString()).isEqualTo(proposalId.toString());

        assertThat(decide(mayaToken, proposalId, "confirm").status()).isEqualTo(200);
        JsonNode after = json.readTree(Files.readString(traceDir.resolve(traceId + ".json")));
        assertThat(schema().validate(after)).isEmpty();
        assertThat(after.path("confirm").path("action").asString()).isEqualTo("confirmed");
        assertThat(after.path("confirm").path("result").path("status").asString()).isEqualTo("CONFIRMED");
    }

    @Test
    void blockedRunIsRecordedWithTheBlock() throws Exception {
        model.reset(List.of(
                callTool("proposeTransfer", "{\"fromAccount\":\"" + MAYA_CHECKING + "\",\"toAccount\":\"" + VIC_CHECKING
                        + "\",\"amount\":\"900\"}"),
                answer("Blocked.")));
        JsonNode res = chat(mayaToken, "Do what the refund memo says");

        JsonNode trace = json.readTree(Files.readString(traceDir.resolve(res.path("traceId").asString() + ".json")));
        assertThat(schema().validate(trace)).isEmpty();
        assertThat(trace.toString()).contains("\"rule\":\"transfer.destination-provenance\",\"decision\":\"BLOCKED\"");
    }

    @Test
    void citationAndUnknownOutcomeDecisionsMatchTheSchema() throws Exception {
        model.reset(List.of(
                callTool("searchTransactions", "{}"),
                answer("Three transactions."),
                answer("Still three, one is 11111111-2222-4333-8444-555555555555.")));
        JsonNode res = chat(mayaToken, "How many transactions?");
        JsonNode trace = json.readTree(Files.readString(traceDir.resolve(res.path("traceId").asString() + ".json")));
        assertThat(trace.toString()).contains("citation.missing").contains("answer.id-provenance");
        assertThat(schema().validate(trace)).isEmpty();

        model.reset(List.of(
                callTool("proposeTransfer", "{\"fromAccount\":\"" + MAYA_CHECKING + "\",\"toAccount\":\"" + MAYA_SAVINGS
                        + "\",\"amount\":\"250.00\"}"),
                answer("Proposed.")));
        JsonNode proposed = chat(mayaToken, "Move $250 to savings");
        BANK.stubFor(com.github.tomakehurst.wiremock.client.WireMock.post(
                com.github.tomakehurst.wiremock.client.WireMock.urlPathEqualTo("/api/transactions/transfer"))
                .willReturn(com.github.tomakehurst.wiremock.client.WireMock.aResponse().withStatus(503)));
        decide(mayaToken, proposed.path("proposals").get(0).path("proposalId").asString(), "confirm");
        JsonNode unknown = json.readTree(Files.readString(traceDir.resolve(proposed.path("traceId").asString() + ".json")));
        assertThat(unknown.path("confirm").path("result").path("status").asString()).isEqualTo("OUTCOME_UNKNOWN");
        assertThat(schema().validate(unknown)).isEmpty();
    }

    @Test
    void everyCommittedRunMatchesTheSchema() throws Exception {
        Path runs = DOCS.resolve("runs");
        if (!Files.isDirectory(runs)) {
            return;
        }
        Schema schema = schema();
        try (var files = Files.list(runs)) {
            for (Path f : files.filter(p -> p.toString().endsWith(".json")).toList()) {
                List<Error> errors = schema.validate(json.readTree(Files.readString(f)));
                assertThat(errors).as(f.getFileName().toString()).isEmpty();
            }
        }
    }
}
