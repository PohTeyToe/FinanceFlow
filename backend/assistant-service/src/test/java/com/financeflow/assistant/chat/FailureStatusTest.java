package com.financeflow.assistant.chat;

import static com.financeflow.assistant.support.Fixtures.MAYA;
import static com.github.tomakehurst.wiremock.client.WireMock.aResponse;
import static com.github.tomakehurst.wiremock.client.WireMock.get;
import static com.github.tomakehurst.wiremock.client.WireMock.post;
import static com.github.tomakehurst.wiremock.client.WireMock.urlPathEqualTo;
import static com.github.tomakehurst.wiremock.core.WireMockConfiguration.wireMockConfig;
import static org.assertj.core.api.Assertions.assertThat;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.SpringBootTest.WebEnvironment;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

import com.financeflow.assistant.support.IntegrationTestBase;
import com.github.tomakehurst.wiremock.WireMockServer;
import com.github.tomakehurst.wiremock.client.ResponseDefinitionBuilder;
import com.github.tomakehurst.wiremock.http.Fault;

/**
 * What a signed-in caller sees when the Anthropic back end fails. Over a real port, because MockMvc never makes the
 * container's second trip to /error, and that trip is what turned these failures into 401.
 */
@SpringBootTest(webEnvironment = WebEnvironment.RANDOM_PORT, properties = {
        "spring.ai.model.chat=anthropic",
        "spring.ai.anthropic.api-key=sk-ant-test-not-a-real-key",
        "spring.ai.anthropic.max-retries=0",
        "spring.ai.anthropic.timeout=1s",
        "assistant.max-tool-calls=2",
        "spring.datasource.url=jdbc:h2:mem:failures;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1",
        "spring.datasource.username=sa", "spring.datasource.password=",
        "spring.sql.init.schema-locations=classpath:schema.sql,classpath:test-accounts.sql",
        "jwt.secret=" + IntegrationTestBase.SECRET })
class FailureStatusTest {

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

    @LocalServerPort
    int port;

    private final String token = IntegrationTestBase.token(MAYA, "maya.okafor@seed-v1.example");

    @BeforeEach
    void reset() {
        FAKE.resetAll();
    }

    @Test
    void refusedByTheApiIs502WithoutDetail() throws Exception {
        api(json(401, "{\"type\":\"error\",\"error\":{\"type\":\"authentication_error\",\"message\":\"invalid x-api-key\"}}"));

        var res = chat("hi");

        assertThat(res.statusCode()).isEqualTo(502);
        assertThat(res.body()).contains("requestId").doesNotContain("x-api-key");
    }

    @Test
    void droppedConnectionIs502() throws Exception {
        api(aResponse().withFault(Fault.CONNECTION_RESET_BY_PEER));

        assertThat(chat("hi").statusCode()).isEqualTo(502);
    }

    @Test
    void unreadableAnswerIs502() throws Exception {
        api(json(200, "{\"type\":\"message\"}"));

        assertThat(chat("hi").statusCode()).isEqualTo(502);
    }

    @Test
    void noAnswerInTimeIs504() throws Exception {
        api(json(200, "{}").withFixedDelay(4000));

        var res = chat("hi");

        assertThat(res.statusCode()).isEqualTo(504);
        assertThat(res.body()).contains("requestId");
    }

    @Test
    void askingForToolsForeverIs502() throws Exception {
        FAKE.stubFor(get(urlPathEqualTo("/api/accounts")).willReturn(json(200, "[]")));
        api(json(200, "{\"id\":\"msg_1\",\"type\":\"message\",\"role\":\"assistant\",\"model\":\"claude-sonnet-5-5\","
                + "\"content\":[{\"type\":\"tool_use\",\"id\":\"toolu_1\",\"name\":\"listAccounts\",\"input\":{}}],"
                + "\"stop_reason\":\"tool_use\",\"stop_sequence\":null,\"usage\":{\"input_tokens\":5,\"output_tokens\":2}}"));

        assertThat(chat("hi").statusCode()).isEqualTo(502);
    }

    @Test
    void badRequestIs400NotUnauthorized() throws Exception {
        assertThat(chat("").statusCode()).isEqualTo(400);
    }

    @Test
    void noTokenIsStill401EvenOnTheErrorPage() throws Exception {
        for (String path : new String[] {"/error", "/api/assistant/nothing-here"}) {
            var res = HttpClient.newHttpClient().send(HttpRequest.newBuilder(uri(path)).build(),
                    HttpResponse.BodyHandlers.ofString());
            assertThat(res.statusCode()).as(path).isEqualTo(401);
        }
    }

    private static void api(ResponseDefinitionBuilder answer) {
        FAKE.stubFor(post(urlPathEqualTo("/v1/messages")).willReturn(answer));
    }

    private static ResponseDefinitionBuilder json(int status, String body) {
        return aResponse().withStatus(status).withHeader("Content-Type", "application/json").withBody(body);
    }

    private HttpResponse<String> chat(String message) throws Exception {
        return HttpClient.newHttpClient().send(HttpRequest.newBuilder(uri("/api/assistant/chat"))
                .header("Authorization", "Bearer " + token).header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString("{\"message\":\"" + message + "\"}")).build(),
                HttpResponse.BodyHandlers.ofString());
    }

    private URI uri(String path) {
        return URI.create("http://localhost:" + port + path);
    }
}
