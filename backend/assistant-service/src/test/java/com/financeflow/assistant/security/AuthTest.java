package com.financeflow.assistant.security;

import static com.financeflow.assistant.support.Fixtures.MAYA;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.Instant;
import java.util.Date;
import java.util.List;
import java.util.Map;
import java.util.stream.Stream;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;
import org.springframework.http.MediaType;

import com.financeflow.assistant.support.IntegrationTestBase;

class AuthTest extends IntegrationTestBase {

    private static final String BODY = "{\"message\":\"hi\"}";

    @Test
    void chatWithoutTokenIs401() throws Exception {
        mvc.perform(post("/api/assistant/chat").contentType(MediaType.APPLICATION_JSON).content(BODY))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void tokenSignedWithAnotherSecretIs401() throws Exception {
        String other = token(MAYA, "m", "b3RoZXItc2VjcmV0LW90aGVyLXNlY3JldC1vdGhlci1zZWNyZXQtb3RoZXItc2VjcmV0",
                Date.from(Instant.now().plusSeconds(600)));
        mvc.perform(post("/api/assistant/chat").header("Authorization", "Bearer " + other)
                .contentType(MediaType.APPLICATION_JSON).content(BODY)).andExpect(status().isUnauthorized());
    }

    @Test
    void expiredTokenIs401() throws Exception {
        String expired = token(MAYA, "m", SECRET, Date.from(Instant.now().minusSeconds(60)));
        mvc.perform(post("/api/assistant/chat").header("Authorization", "Bearer " + expired)
                .contentType(MediaType.APPLICATION_JSON).content(BODY)).andExpect(status().isUnauthorized());
    }

    @Test
    void refreshTokenIsNotAnAccessToken() throws Exception {
        // auth-service signs refresh tokens with the same key and a 7 day expiry; only access tokens may call in.
        String refresh = io.jsonwebtoken.Jwts.builder()
                .claims(java.util.Map.of("userId", MAYA.toString(), "type", "refresh")).subject("m")
                .issuedAt(new Date()).expiration(Date.from(Instant.now().plusSeconds(7 * 24 * 3600)))
                .signWith(io.jsonwebtoken.security.Keys.hmacShaKeyFor(io.jsonwebtoken.io.Decoders.BASE64.decode(SECRET)))
                .compact();
        mvc.perform(post("/api/assistant/chat").header("Authorization", "Bearer " + refresh)
                .contentType(MediaType.APPLICATION_JSON).content(BODY)).andExpect(status().isUnauthorized());
        mvc.perform(post("/api/assistant/proposals/" + UUID.randomUUID() + "/confirm")
                .header("Authorization", "Bearer " + refresh)).andExpect(status().isUnauthorized());
    }

    static Stream<Object> notAccessTypes() {
        return Stream.of("refresh", "other", "ACCESS", 7, true, List.of("access"));
    }

    @ParameterizedTest
    @MethodSource("notAccessTypes")
    void onlyAccessTokensGetIn(Object type) throws Exception {
        mvc.perform(post("/api/assistant/proposals/" + UUID.randomUUID() + "/confirm")
                .header("Authorization", "Bearer " + typed(type))).andExpect(status().isUnauthorized());
    }

    @Test
    void accessTokenGetsIn() throws Exception {
        // An unknown proposal is 404, which means the token got past authentication.
        mvc.perform(post("/api/assistant/proposals/" + UUID.randomUUID() + "/confirm")
                .header("Authorization", "Bearer " + typed("access"))).andExpect(status().isNotFound());
    }

    @Test
    void untypedTokenIs401() throws Exception {
        mvc.perform(post("/api/assistant/proposals/" + UUID.randomUUID() + "/confirm")
                .header("Authorization", "Bearer " + typed(null))).andExpect(status().isUnauthorized());
    }

    private static String typed(Object type) {
        var claims = new java.util.HashMap<String, Object>(Map.of("userId", MAYA.toString()));
        if (type != null) {
            claims.put("type", type);
        }
        return io.jsonwebtoken.Jwts.builder().claims(claims).subject("m").issuedAt(new Date())
                .expiration(Date.from(Instant.now().plusSeconds(600)))
                .signWith(io.jsonwebtoken.security.Keys.hmacShaKeyFor(io.jsonwebtoken.io.Decoders.BASE64.decode(SECRET)))
                .compact();
    }

    @Test
    void confirmWithoutTokenIs401() throws Exception {
        mvc.perform(post("/api/assistant/proposals/" + UUID.randomUUID() + "/confirm")).andExpect(status().isUnauthorized());
    }

    @Test
    void healthIsPublic() throws Exception {
        mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get("/actuator/health"))
                .andExpect(status().isOk());
    }
}
