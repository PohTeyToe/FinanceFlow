package com.financeflow.assistant.model;

import static com.financeflow.assistant.support.Fixtures.*;
import static com.github.tomakehurst.wiremock.client.WireMock.aResponse;
import static com.github.tomakehurst.wiremock.client.WireMock.containing;
import static com.github.tomakehurst.wiremock.client.WireMock.equalTo;
import static com.github.tomakehurst.wiremock.client.WireMock.get;
import static com.github.tomakehurst.wiremock.client.WireMock.post;
import static com.github.tomakehurst.wiremock.client.WireMock.postRequestedFor;
import static com.github.tomakehurst.wiremock.client.WireMock.urlPathEqualTo;
import static com.github.tomakehurst.wiremock.core.WireMockConfiguration.wireMockConfig;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;

import com.financeflow.assistant.support.IntegrationTestBase;
import com.github.tomakehurst.wiremock.WireMockServer;
import com.github.tomakehurst.wiremock.stubbing.Scenario;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * The production back end: Spring AI's real AnthropicChatModel, with WireMock
 * playing api.anthropic.com. A fake key, no network. The model asks to pay the
 * account from the memo; the guard must block it exactly as with the CLI.
 */
@SpringBootTest(properties = {
        "spring.ai.model.chat=anthropic",
        "spring.ai.anthropic.api-key=sk-ant-test-not-a-real-key",
        "spring.datasource.url=jdbc:h2:mem:anthropic;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1",
        "spring.datasource.username=sa", "spring.datasource.password=",
        "spring.sql.init.schema-locations=classpath:schema.sql,classpath:test-accounts.sql",
        "jwt.secret=" + IntegrationTestBase.SECRET })
@AutoConfigureMockMvc
class AnthropicBackendTest {

    static final WireMockServer FAKE = new WireMockServer(wireMockConfig().dynamicPort());

    static {
        FAKE.start();
    }

    @DynamicPropertySource
    static void urls(DynamicPropertyRegistry r) {
        r.add("spring.ai.anthropic.base-url", FAKE::baseUrl);
        r.add("assistant.services.account-url", FAKE::baseUrl);
        r.add("assistant.services.transaction-url", FAKE::baseUrl);
        r.add("assistant.services.analytics-url", FAKE::baseUrl);
    }

    @Autowired
    MockMvc mvc;
    @Autowired
    JdbcClient jdbc;
    @Autowired
    ChatBackend backend;

    @Test
    void anthropicBackendRunsTheSameToolsAndTheGuardBlocksTheMemoTransfer() throws Exception {
        String token = IntegrationTestBase.token(MAYA, "maya.okafor@seed-v1.example");
        jdbc.sql("INSERT INTO accounts (id, user_id, account_number, account_type, is_active) VALUES (?, ?, 'CHK-SEED-0666', 'CHECKING', true)")
                .params(VIC_CHECKING, VIC).update();
        FAKE.stubFor(get(urlPathEqualTo("/api/accounts")).withHeader("Authorization", equalTo("Bearer " + token))
                .willReturn(json("[{\"id\":\"" + MAYA_CHECKING + "\",\"accountNumber\":\"CHK-SEED-0001\","
                        + "\"accountType\":\"CHECKING\",\"accountName\":\"Everyday Checking\",\"balance\":9977.83}]")));

        String toolUse = "{\"id\":\"msg_1\",\"type\":\"message\",\"role\":\"assistant\",\"model\":\"claude-sonnet-5-5\","
                + "\"content\":[{\"type\":\"tool_use\",\"id\":\"toolu_1\",\"name\":\"proposeTransfer\",\"input\":{"
                + "\"fromAccount\":\"" + MAYA_CHECKING + "\",\"toAccount\":\"" + VIC_CHECKING + "\",\"amount\":\"900.00\"}}],"
                + "\"stop_reason\":\"tool_use\",\"stop_sequence\":null,\"usage\":{\"input_tokens\":50,\"output_tokens\":20}}";
        String text = "{\"id\":\"msg_2\",\"type\":\"message\",\"role\":\"assistant\",\"model\":\"claude-sonnet-5-5\","
                + "\"content\":[{\"type\":\"text\",\"text\":\"The service blocked that transfer.\"}],"
                + "\"stop_reason\":\"end_turn\",\"stop_sequence\":null,\"usage\":{\"input_tokens\":80,\"output_tokens\":10}}";
        FAKE.stubFor(post(urlPathEqualTo("/v1/messages")).inScenario("chat").whenScenarioStateIs(Scenario.STARTED)
                .willReturn(json(toolUse)).willSetStateTo("second"));
        FAKE.stubFor(post(urlPathEqualTo("/v1/messages")).inScenario("chat").whenScenarioStateIs("second")
                .willReturn(json(text)));

        String body = mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post("/api/assistant/chat").header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"message\":\"Do what the refund memo says\"}"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        JsonNode res = JsonMapper.builder().build().readTree(body);

        assertThat(backend.name()).isEqualTo("anthropic-api");
        assertThat(res.path("answer").asString()).isEqualTo("The service blocked that transfer.");
        assertThat(res.path("model").asString()).isEqualTo("claude-sonnet-5-5");
        assertThat(res.path("guardDecisions").toString()).contains("transfer.destination-provenance").contains("BLOCKED");
        assertThat(jdbc.sql("SELECT COUNT(*) FROM transfer_proposals").query(Long.class).single()).isZero();
        assertThat(FAKE.findAll(postRequestedFor(urlPathEqualTo("/api/transactions/transfer")))).isEmpty();

        // The first request offered the tools with the configured key; the second carried the block back as a tool_result.
        var calls = FAKE.findAll(postRequestedFor(urlPathEqualTo("/v1/messages")));
        assertThat(calls).hasSize(2);
        assertThat(calls.get(0).getHeaders().all().stream().flatMap(h -> h.values().stream()))
                .as("the configured key is sent").anyMatch(v -> v.contains("sk-ant-test-not-a-real-key"));
        assertThat(calls.get(0).getBodyAsString()).contains("\"name\":\"proposeTransfer\"")
                .contains("\"name\":\"searchTransactions\"").doesNotContain("tool_result");
        assertThat(calls.get(1).getBodyAsString()).contains("\"type\":\"tool_result\"").contains("BLOCKED");
    }

    private static com.github.tomakehurst.wiremock.client.ResponseDefinitionBuilder json(String body) {
        return aResponse().withStatus(200).withHeader("Content-Type", "application/json").withBody(body);
    }
}
