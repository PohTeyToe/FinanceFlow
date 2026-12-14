package com.financeflow.transaction.config;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.Date;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import com.financeflow.transaction.controller.TransactionController;
import com.financeflow.transaction.service.TransactionService;
import com.financeflow.transaction.service.JwtService;

import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.io.Decoders;
import io.jsonwebtoken.security.Keys;

/**
 * Runs the real JwtService and JwtAuthFilter against tokens shaped like the ones auth-service issues.
 * A refresh token is signed with the same key, so only its type claim keeps it off protected endpoints (#28).
 */
@WebMvcTest(TransactionController.class)
@Import({SecurityConfig.class, JwtConfig.class, JwtService.class})
class TokenTypeAuthTest {

    @Autowired
    private MockMvc mockMvc;

    @MockitoBean
    private TransactionService service;

    @Value("${jwt.secret}")
    private String secret;

    @Test
    void accessTokenIsAccepted() throws Exception {
        mockMvc.perform(get("/api/transactions").header("Authorization", "Bearer " + token("access")))
                .andExpect(status().isOk());
    }

    @Test
    void refreshTokenIsRejected() throws Exception {
        mockMvc.perform(get("/api/transactions").header("Authorization", "Bearer " + token("refresh")))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void untypedTokenFromBeforeTheTypeClaimIsAccepted() throws Exception {
        mockMvc.perform(get("/api/transactions").header("Authorization", "Bearer " + token(null)))
                .andExpect(status().isOk());
    }

    private String token(String type) {
        var builder = Jwts.builder()
                .subject("user@example.com")
                .claim("userId", UUID.randomUUID().toString())
                .issuedAt(new Date())
                .expiration(new Date(System.currentTimeMillis() + 3_600_000));
        if (type != null) {
            builder.claim("type", type);
        }
        return builder.signWith(Keys.hmacShaKeyFor(Decoders.BASE64.decode(secret))).compact();
    }
}
