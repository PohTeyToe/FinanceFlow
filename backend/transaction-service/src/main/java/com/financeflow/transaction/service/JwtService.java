package com.financeflow.transaction.service;

import java.util.UUID;
import java.util.function.Function;

import javax.crypto.SecretKey;

import org.springframework.stereotype.Service;

import com.financeflow.transaction.config.JwtConfig;

import io.jsonwebtoken.Claims;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.io.Decoders;
import io.jsonwebtoken.security.Keys;
import lombok.RequiredArgsConstructor;

@Service
@RequiredArgsConstructor
public class JwtService {

    private final JwtConfig jwtConfig;

    public String extractEmail(String token) {
        return extractClaim(token, Claims::getSubject);
    }

    public UUID extractUserId(String token) {
        String userId = extractClaim(token, claims -> claims.get("userId", String.class));
        return userId != null ? UUID.fromString(userId) : null;
    }

    public <T> T extractClaim(String token, Function<Claims, T> claimsResolver) {
        final Claims claims = extractAllClaims(token);
        return claimsResolver.apply(claims);
    }

    /** Signature checked, not expired (the parser rejects expired tokens), and an access token. */
    public boolean isTokenValid(String token) {
        try {
            Claims claims = extractAllClaims(token);
            return claims.getExpiration() != null && isAccessToken(claims);
        } catch (Exception e) {
            return false;
        }
    }

    /**
     * Refresh tokens are signed with the same key as access tokens, so the type claim is the only
     * thing that keeps a refresh token off protected endpoints (#28). Tokens issued before
     * auth-service started writing type=access carry no type; every such token was an access token
     * (refresh tokens have always said type=refresh) and expires within an hour, so a missing type
     * is accepted during the rollout. #44 removes that allowance.
     */
    static boolean isAccessToken(Claims claims) {
        Object type = claims.get("type");
        return type == null || "access".equals(type);
    }

    private Claims extractAllClaims(String token) {
        return Jwts.parser()
                .verifyWith(getSigningKey())
                .build()
                .parseSignedClaims(token)
                .getPayload();
    }

    private SecretKey getSigningKey() {
        byte[] keyBytes = Decoders.BASE64.decode(jwtConfig.getSecret());
        return Keys.hmacShaKeyFor(keyBytes);
    }
}
