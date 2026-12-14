package com.financeflow.assistant.security;

import java.util.Optional;
import java.util.UUID;

import javax.crypto.SecretKey;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import io.jsonwebtoken.Claims;
import io.jsonwebtoken.JwtException;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.io.Decoders;
import io.jsonwebtoken.security.Keys;

/**
 * Validates tokens the same way account-service and transaction-service do:
 * HMAC signature with the shared base64 {@code jwt.secret}, not expired, and a
 * {@code userId} claim. Subject is the email. Unlike those services (issue
 * #28), it also refuses refresh tokens: auth-service signs them with the same
 * key but marks them {@code type=refresh}, and they last 7 days.
 */
@Service
public class JwtService {

    private final SecretKey key;

    public JwtService(@Value("${jwt.secret}") String base64Secret) {
        this.key = Keys.hmacShaKeyFor(Decoders.BASE64.decode(base64Secret));
    }

    public Optional<AuthenticatedUser> authenticate(String token) {
        try {
            Claims claims = Jwts.parser().verifyWith(key).build().parseSignedClaims(token).getPayload();
            String userId = claims.get("userId", String.class);
            if (userId == null || claims.getExpiration() == null || "refresh".equals(claims.get("type"))) {
                return Optional.empty();
            }
            return Optional.of(new AuthenticatedUser(UUID.fromString(userId), claims.getSubject(), token));
        } catch (JwtException | IllegalArgumentException e) {
            return Optional.empty();
        }
    }
}
