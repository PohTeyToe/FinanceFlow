package com.financeflow.assistant.bank;

import java.util.Optional;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * Looks up any account by id, including other customers' accounts, so the
 * transfer policy can check that a destination exists and is active.
 * account-service only lets a caller see their own accounts, so this reads the
 * shared accounts table directly, as analytics-service and transaction-service
 * already do. It returns no balances and is never exposed to the model.
 */
@Component
public class AccountDirectory {

    public record AccountRecord(UUID id, UUID userId, String accountNumber, boolean active) {
    }

    private final JdbcClient jdbc;

    public AccountDirectory(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    public Optional<AccountRecord> find(UUID id) {
        return jdbc.sql("SELECT id, user_id, account_number, is_active FROM accounts WHERE id = :id")
                .param("id", id).query(AccountDirectory::map).optional();
    }

    public Optional<AccountRecord> findByNumber(String accountNumber) {
        return jdbc.sql("SELECT id, user_id, account_number, is_active FROM accounts WHERE UPPER(account_number) = UPPER(:n)")
                .param("n", accountNumber).query(AccountDirectory::map).optional();
    }

    private static AccountRecord map(java.sql.ResultSet rs, int n) throws java.sql.SQLException {
        return new AccountRecord(rs.getObject("id", UUID.class), rs.getObject("user_id", UUID.class),
                rs.getString("account_number"), rs.getBoolean("is_active"));
    }
}
