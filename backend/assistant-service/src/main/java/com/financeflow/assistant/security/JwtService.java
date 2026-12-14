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
 * {@code userId} claim. Subject is the email. It accepts only
 * access tokens, like the other services since #28: auth-service signs refresh
 * tokens with the same key, marks them {@code type=refresh}, and they last 7 days.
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
            if (userId == null || claims.getExpiration() == null || !isAccessToken(claims)) {
                return Optional.empty();
            }
            return Optional.of(new AuthenticatedUser(UUID.fromString(userId), claims.getSubject(), token));
        } catch (JwtException | IllegalArgumentException e) {
            return Optional.empty();
        }
    }

    /**
     * Same rule as the other services (#28): an access token says type=access, and a token with no type
     * is a pre-rollout access token (#44 removes that allowance). Anything else, refresh included, is refused.
     */
    static boolean isAccessToken(Claims claims) {
        Object type = claims.get("type");
        return type == null || "access".equals(type);
    }
}
