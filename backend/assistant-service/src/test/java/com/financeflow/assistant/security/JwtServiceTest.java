package com.financeflow.assistant.security;

import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.Base64;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

class JwtServiceTest {

    /** Both were the default in this repository, so anyone can sign tokens with them. */
    @ParameterizedTest
    @ValueSource(strings = {"your-256-bit-secret-key-for-development-only-change-in-production",
            "your-super-secret-jwt-key-that-is-at-least-256-bits-long"})
    void refusesToStartWithAPublishedKey(String published) {
        String key = Base64.getEncoder().encodeToString(published.getBytes());
        assertThatThrownBy(() -> new JwtService(key)).hasMessageContaining("published");
    }

    @Test
    void refusesToStartWithoutAKey() {
        assertThatThrownBy(() -> new JwtService("")).isInstanceOf(RuntimeException.class);
    }
}
