package com.financeflow.assistant.proposal;

import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

import com.financeflow.assistant.support.PostgresStore;

/** {@link ConfirmInterleavingTest} with the proposal store on PostgreSQL 19. */
class ConfirmInterleavingPostgresTest extends ConfirmInterleavingTest {

    @DynamicPropertySource
    static void postgres(DynamicPropertyRegistry r) {
        PostgresStore.register(r);
    }
}
