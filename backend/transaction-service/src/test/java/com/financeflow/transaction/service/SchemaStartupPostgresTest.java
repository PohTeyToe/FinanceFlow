package com.financeflow.transaction.service;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.DriverManager;
import java.util.ArrayList;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.Test;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.datasource.init.ScriptUtils;

import com.financeflow.transaction.support.PostgresIntegrationTest;

class SchemaStartupPostgresTest extends PostgresIntegrationTest {
    @Test
    void simultaneousInitializersCanStartWithAnEmptySchema() throws Exception {
        // Use a separate schema so the test never drops the shared ledger or its refusals.
        try (var admin = DriverManager.getConnection(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword());
                var sql = admin.createStatement()) {
            sql.execute("CREATE SCHEMA first_start");
            var start = new CyclicBarrier(8);
            try (var pool = Executors.newFixedThreadPool(start.getParties())) {
                var starts = new ArrayList<Future<Boolean>>();
                for (int i = 0; i < start.getParties(); i++) {
                    starts.add(pool.submit(() -> {
                        try (var db = DriverManager.getConnection(POSTGRES.getJdbcUrl(),
                                POSTGRES.getUsername(), POSTGRES.getPassword())) {
                            db.setSchema("first_start");
                            start.await(10, TimeUnit.SECONDS);
                            ScriptUtils.executeSqlScript(db, new ClassPathResource("schema.sql"));
                            try (var query = db.createStatement();
                                    var rows = query.executeQuery("SELECT count(*) FROM money_refusals")) {
                                return rows.next() && rows.getInt(1) == 0;
                            }
                        }
                    }));
                }
                for (var started : starts) {
                    assertThat(started.get(20, TimeUnit.SECONDS)).isTrue();
                }
            } finally {
                sql.execute("DROP SCHEMA first_start CASCADE");
            }
        }
    }
}
