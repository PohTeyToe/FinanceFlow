package com.financeflow.assistant.support;

import org.springframework.test.context.DynamicPropertyRegistry;
import org.testcontainers.postgresql.PostgreSQLContainer;

/**
 * One PostgreSQL container for every test class that runs the proposal store on real Postgres instead of H2. Started
 * once per JVM; Testcontainers' reaper removes it when the JVM exits.
 */
public final class PostgresStore {

    private static final PostgreSQLContainer POSTGRES = new PostgreSQLContainer("postgres:19-alpine");

    static {
        POSTGRES.start();
    }

    /** Points the datasource at the container; takes precedence over IntegrationTestBase's H2 URL. */
    public static void register(DynamicPropertyRegistry r) {
        r.add("spring.datasource.url", POSTGRES::getJdbcUrl);
        r.add("spring.datasource.username", POSTGRES::getUsername);
        r.add("spring.datasource.password", POSTGRES::getPassword);
    }

    private PostgresStore() {
    }
}
