package com.financeflow.transaction.config;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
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

    @Test
    void startsWithOne() {
        new ApplicationContextRunner().withUserConfiguration(App.class).withPropertyValues("jwt.secret=bWFkZS11cA==")
                .run(ctx -> assertThat(ctx).hasNotFailed().getBean(JwtConfig.class)
                        .extracting(JwtConfig::getSecret).isEqualTo("bWFkZS11cA=="));
    }
}
