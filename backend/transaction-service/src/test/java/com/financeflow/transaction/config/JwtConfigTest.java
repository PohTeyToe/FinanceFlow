package com.financeflow.transaction.config;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Base64;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Import;

/** Without a signing key the service must not start; it used to fall back to one that is public on GitHub. */
class JwtConfigTest {

    @Configuration
    @EnableConfigurationProperties
    @Import(JwtConfig.class)
    static class App {
    }

    @Test
    void refusesToStartWithoutASigningKey() {
        new ApplicationContextRunner().withUserConfiguration(App.class).withPropertyValues("jwt.secret=")
                .run(ctx -> assertThat(ctx).hasFailed());
    }

    /** Both were the default in this repository, so anyone can sign tokens with them. */
    @ParameterizedTest
    @ValueSource(strings = {"your-256-bit-secret-key-for-development-only-change-in-production",
            "your-super-secret-jwt-key-that-is-at-least-256-bits-long"})
    void refusesToStartWithAPublishedKey(String published) {
        new ApplicationContextRunner().withUserConfiguration(App.class)
                .withPropertyValues("jwt.secret=" + Base64.getEncoder().encodeToString(published.getBytes()))
                .run(ctx -> assertThat(ctx).hasFailed());
    }

    @Test
    void startsWithOne() {
        new ApplicationContextRunner().withUserConfiguration(App.class).withPropertyValues("jwt.secret=bWFkZS11cA==")
                .run(ctx -> assertThat(ctx).hasNotFailed().getBean(JwtConfig.class)
                        .extracting(JwtConfig::getSecret).isEqualTo("bWFkZS11cA=="));
    }
}
