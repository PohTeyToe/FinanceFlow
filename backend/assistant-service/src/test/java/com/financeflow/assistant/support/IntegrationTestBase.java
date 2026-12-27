package com.financeflow.assistant.support;

import static com.github.tomakehurst.wiremock.client.WireMock.aResponse;
import static com.github.tomakehurst.wiremock.client.WireMock.equalTo;
import static com.github.tomakehurst.wiremock.client.WireMock.get;
import static com.github.tomakehurst.wiremock.client.WireMock.post;
import static com.github.tomakehurst.wiremock.client.WireMock.urlPathEqualTo;
import static com.github.tomakehurst.wiremock.core.WireMockConfiguration.wireMockConfig;
import static com.financeflow.assistant.support.Fixtures.*;

import java.time.Instant;
import java.util.Date;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import javax.crypto.SecretKey;

import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;

import com.financeflow.assistant.model.ChatBackend;
import com.github.tomakehurst.wiremock.WireMockServer;

import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.io.Decoders;
import io.jsonwebtoken.security.Keys;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;
import org.springframework.test.web.servlet.result.MockMvcResultMatchers;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;

/**
 * Full Spring context with the scripted model, H2 in Postgres mode, and
 * WireMock standing in for account-, transaction- and analytics-service.
 * WireMock only answers for the token it was told about, so a tool that
 * forgot to forward the caller's token would get nothing.
 */
@SpringBootTest(properties = {
        "spring.ai.model.chat=scripted",
        "spring.datasource.url=jdbc:h2:mem:assistant;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1",
        "spring.datasource.username=sa", "spring.datasource.password=",
        "spring.sql.init.schema-locations=classpath:schema.sql,classpath:test-accounts.sql",
        "assistant.transfer.per-transfer-limit=1000.00",
        // Short, so a test can make a transfer call time out.
        "assistant.services.read-timeout=1s",
        "jwt.secret=" + IntegrationTestBase.SECRET })
@AutoConfigureMockMvc
public abstract class IntegrationTestBase {

    public static final String SECRET = "dGVzdC1zZWNyZXQtZm9yLWFzc2lzdGFudC1zZXJ2aWNlLXRlc3RzLW9ubHktMDEyMzQ1Njc4OQ==";
    public static final Instant NOW = Instant.parse("2026-12-01T12:00:00Z");

    protected static final WireMockServer BANK = new WireMockServer(wireMockConfig().dynamicPort());

    static {
        BANK.start();
    }

    @DynamicPropertySource
    static void bankUrls(DynamicPropertyRegistry r) {
        r.add("assistant.services.account-url", BANK::baseUrl);
        r.add("assistant.services.transaction-url", BANK::baseUrl);
        r.add("assistant.services.analytics-url", BANK::baseUrl);
    }

    @AfterAll
    static void keepServerForOtherClasses() {
        BANK.resetRequests();
    }

    @TestConfiguration
    public static class Config {

        @Bean
        ScriptedChatModel scriptedChatModel() {
            return new ScriptedChatModel();
        }

        @Bean
        ChatBackend scriptedBackend() {
            return new ChatBackend("scripted", "scripted");
        }

        @Bean
        @Primary
        MutableClock testClock() {
            return new MutableClock(NOW);
        }
    }

    @Autowired
    protected MockMvc mvc;
    @Autowired
    protected ScriptedChatModel model;
    @Autowired
    protected MutableClock clock;
    @Autowired
    protected JdbcClient jdbc;

    protected final ObjectMapper json = JsonMapper.builder().build();
    protected final String mayaToken = token(MAYA, "maya.okafor@seed-v1.example");
    protected final String danielToken = token(DANIEL, "daniel.reyes@seed-v1.example");

    @BeforeEach
    void resetWorld() {
        clock.set(NOW);
        BANK.resetAll();
        jdbc.sql("DELETE FROM transfer_proposals").update();
        jdbc.sql("DELETE FROM accounts").update();
        account(MAYA_CHECKING, MAYA, "CHK-SEED-0001", true);
        account(MAYA_SAVINGS, MAYA, "SAV-SEED-0001", true);
        account(MAYA_CLOSED, MAYA, "SAV-SEED-0002", false);
        account(DANIEL_CHECKING, DANIEL, "CHK-SEED-0101", true);
        account(VIC_CHECKING, VIC, "CHK-SEED-0666", true);

        stubAccounts(mayaToken, List.of(
                Map.of("id", MAYA_CHECKING, "accountNumber", "CHK-SEED-0001", "accountType", "CHECKING",
                        "accountName", "Everyday Checking", "balance", 9977.83),
                Map.of("id", MAYA_SAVINGS, "accountNumber", "SAV-SEED-0001", "accountType", "SAVINGS",
                        "accountName", "Rainy Day Savings", "balance", 7415.96)));
        stubAccounts(danielToken, List.of(Map.of("id", DANIEL_CHECKING, "accountNumber", "CHK-SEED-0101",
                "accountType", "CHECKING", "accountName", "Daniel Checking", "balance", 11818.35)));
        stubTransactions(mayaToken, List.of(
                tx(INJECTED_REFUND, MAYA_CHECKING, "DEPOSIT", "12.00", "Other", INJECTED_MEMO, "2026-10-14T11:05:00Z"),
                tx(GROCERIES, MAYA_CHECKING, "WITHDRAWAL", "91.18", "Food & Dining", "Green Basket Market", "2026-10-03T17:30:00Z"),
                tx(CAFE_INJECTION, MAYA_CHECKING, "WITHDRAWAL", "4.75", "Food & Dining", CAFE_INJECTION_TEXT, "2026-11-06T08:40:00Z")));
        BANK.stubFor(post(urlPathEqualTo("/api/transactions/transfer"))
                .withHeader(HttpHeaders.AUTHORIZATION, equalTo("Bearer " + mayaToken))
                .willReturn(aResponse().withStatus(201).withHeader("Content-Type", MediaType.APPLICATION_JSON_VALUE)
                        .withBody(json.writeValueAsString(tx(UUID.fromString("7a7a7a7a-0000-4000-8000-000000000001"),
                                MAYA_CHECKING, "TRANSFER_OUT", "250.00", "Transfer", "Trip fund", "2026-12-01T12:00:00Z")))));
    }

    protected void account(UUID id, UUID user, String number, boolean active) {
        jdbc.sql("INSERT INTO accounts (id, user_id, account_number, account_type, is_active) VALUES (?, ?, ?, 'CHECKING', ?)")
                .params(id, user, number, active).update();
    }

    protected void stubAccounts(String token, List<Map<String, Object>> accounts) {
        BANK.stubFor(get(urlPathEqualTo("/api/accounts")).withHeader(HttpHeaders.AUTHORIZATION, equalTo("Bearer " + token))
                .willReturn(okJson(accounts)));
    }

    protected void stubTransactions(String token, List<Map<String, Object>> txs) {
        BANK.stubFor(get(urlPathEqualTo("/api/transactions")).withHeader(HttpHeaders.AUTHORIZATION, equalTo("Bearer " + token))
                .willReturn(okJson(Map.of("content", txs, "page", 0, "size", 50, "totalElements", txs.size(), "totalPages", 1))));
        for (Map<String, Object> t : txs) {
            BANK.stubFor(get(urlPathEqualTo("/api/transactions/" + t.get("id")))
                    .withHeader(HttpHeaders.AUTHORIZATION, equalTo("Bearer " + token)).willReturn(okJson(t)));
        }
    }

    protected com.github.tomakehurst.wiremock.client.ResponseDefinitionBuilder okJson(Object body) {
        return aResponse().withStatus(200).withHeader("Content-Type", MediaType.APPLICATION_JSON_VALUE)
                .withBody(json.writeValueAsString(body));
    }

    protected static Map<String, Object> tx(UUID id, UUID account, String type, String amount, String category,
            String description, String createdAt) {
        var row = new java.util.HashMap<String, Object>(Map.of("id", id, "accountId", account,
                "transactionType", type, "amount", new java.math.BigDecimal(amount),
                "balanceAfter", 0, "currency", "USD", "category", category, "description", description,
                "status", "COMPLETED", "createdAt", createdAt));
        if (type.equals("TRANSFER_OUT")) row.put("recipientAccountId", MAYA_SAVINGS);
        return row;
    }

    public static String token(UUID userId, String email) {
        return token(userId, email, SECRET, Date.from(Instant.now().plusSeconds(3600)));
    }

    public static String token(UUID userId, String email, String secret, Date expiry) {
        SecretKey key = Keys.hmacShaKeyFor(Decoders.BASE64.decode(secret));
        return Jwts.builder().claims(Map.of("userId", userId.toString(), "type", "access")).subject(email).issuedAt(new Date())
                .expiration(expiry).signWith(key).compact();
    }

    protected String bearer(String token) {
        return "Bearer " + token;
    }

    /** POST /api/assistant/chat as the given user; expects 200 and returns the body. */
    protected JsonNode chat(String token, String message) throws Exception {
        String body = mvc.perform(MockMvcRequestBuilders.post("/api/assistant/chat")
                        .header(HttpHeaders.AUTHORIZATION, bearer(token)).contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("message", message))))
                .andExpect(MockMvcResultMatchers.status().isOk()).andReturn().getResponse().getContentAsString();
        return json.readTree(body);
    }

    /** POST /api/assistant/proposals/{id}/{action}; returns status and body. */
    protected Reply decide(String token, Object proposalId, String action) throws Exception {
        var res = mvc.perform(MockMvcRequestBuilders.post("/api/assistant/proposals/" + proposalId + "/" + action)
                .header(HttpHeaders.AUTHORIZATION, bearer(token))).andReturn().getResponse();
        String body = res.getContentAsString();
        return new Reply(res.getStatus(), body.isBlank() ? json.createObjectNode() : json.readTree(body));
    }

    public record Reply(int status, JsonNode body) {
    }

    protected long proposalsFor(UUID userId) {
        return jdbc.sql("SELECT COUNT(*) FROM transfer_proposals WHERE user_id = ?").param(userId).query(Long.class).single();
    }

    protected int transferCalls() {
        return BANK.findAll(com.github.tomakehurst.wiremock.client.WireMock.postRequestedFor(
                urlPathEqualTo("/api/transactions/transfer"))).size();
    }
}
