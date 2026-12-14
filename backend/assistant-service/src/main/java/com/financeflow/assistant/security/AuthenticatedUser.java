package com.financeflow.assistant.security;

import java.util.UUID;

/**
 * The caller, taken from a validated JWT. The raw token is kept so the tools
 * can forward it and the existing services apply their own ownership checks.
 */
public record AuthenticatedUser(UUID userId, String email, String bearerToken) {

    @Override
    public String toString() {
        return "AuthenticatedUser[userId=" + userId + ", email=" + email + "]";
    }
}
