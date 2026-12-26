package com.financeflow.gateway.filter;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

import java.util.Base64;
import java.util.Date;
import java.util.concurrent.atomic.AtomicReference;

import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.mock.http.server.reactive.MockServerHttpRequest;
import org.springframework.mock.web.server.MockServerWebExchange;
import org.springframework.web.server.ServerWebExchange;

import com.financeflow.gateway.config.JwtConfig;
import com.financeflow.gateway.config.RouteConfig;
import com.financeflow.gateway.service.JwtService;

import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.io.Decoders;
import io.jsonwebtoken.security.Keys;
import reactor.core.publisher.Mono;

/**
 * Runs the filter with the real JwtService. Refresh tokens are signed with the same key as access
 * tokens, so the type claim is the only thing that keeps one off protected routes (#28).
 */
class JwtAuthenticationFilterTokenTypeTest {

    private final String secret = Base64.getEncoder().encodeToString(
            "this-is-a-test-secret-key-that-is-long-enough-for-hs256".getBytes());
    private final JwtAuthenticationFilter filter = new JwtAuthenticationFilter(jwtService(), new RouteConfig());

    @Test
    void accessTokenReachesTheRouteWithUserHeaders() {
        AtomicReference<ServerWebExchange> forwarded = new AtomicReference<>();
        MockServerWebExchange exchange = exchangeWith(token("access"));

        filter.filter(exchange, ex -> {
            forwarded.set(ex);
            return Mono.empty();
        }).block();

        assertNull(exchange.getResponse().getStatusCode());
        assertEquals("user-123", forwarded.get().getRequest().getHeaders().getFirst("X-User-Id"));
    }

    @Test
    void refreshTokenIsRejectedOnAProtectedRoute() {
        MockServerWebExchange exchange = exchangeWith(token("refresh"));

        filter.filter(exchange, ex -> {
            throw new AssertionError("refresh token was forwarded to " + ex.getRequest().getPath());
        }).block();

        assertEquals(HttpStatus.UNAUTHORIZED, exchange.getResponse().getStatusCode());
    }

    @Test
    void untypedTokenIsRejectedOnAProtectedRoute() {
        MockServerWebExchange exchange = exchangeWith(token(null));

        filter.filter(exchange, ex -> {
            throw new AssertionError("untyped token was forwarded to " + ex.getRequest().getPath());
        }).block();

        assertEquals(HttpStatus.UNAUTHORIZED, exchange.getResponse().getStatusCode());
    }

    private MockServerWebExchange exchangeWith(String token) {
        return MockServerWebExchange.from(MockServerHttpRequest.get("/api/accounts")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + token));
    }

    private JwtService jwtService() {
        JwtConfig config = new JwtConfig();
        config.setSecret(secret);
        return new JwtService(config);
    }

    private String token(String type) {
        return Jwts.builder()
                .subject("user@example.com")
                .claim("userId", "user-123")
                .claim("type", type)
                .issuedAt(new Date())
                .expiration(new Date(System.currentTimeMillis() + 3_600_000))
                .signWith(Keys.hmacShaKeyFor(Decoders.BASE64.decode(secret)))
                .compact();
    }
}
