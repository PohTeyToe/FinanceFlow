package com.financeflow.analytics.repository;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import com.financeflow.analytics.model.Transaction;

/**
 * Read-only repository for transaction analytics queries.
 *
 * <p>Every query reads a transaction (t) with the account it belongs to (a) and, for a transfer,
 * the account on the other side (r). A transfer between two accounts of the same user moves money
 * without spending or earning any, so it is neither spending nor income (#50). A transfer to or
 * from another user's account still counts. Spending and income are defined once below.
 */
@Repository
public interface TransactionRepository extends JpaRepository<Transaction, UUID> {

    String FROM = """
         FROM Transaction t
         JOIN Account a ON a.id = t.accountId
         LEFT JOIN Account r ON r.id = t.recipientAccountId
        """;
    String NOT_OWN_TRANSFER = "(r.userId IS NULL OR r.userId <> a.userId)";
    String SPENDING = " (t.transactionType = 'WITHDRAWAL' OR (t.transactionType = 'TRANSFER_OUT' AND "
            + NOT_OWN_TRANSFER + ")) ";
    String INCOME = " (t.transactionType = 'DEPOSIT' OR (t.transactionType = 'TRANSFER_IN' AND "
            + NOT_OWN_TRANSFER + ")) ";

    /** The same rules in SQL, for the native monthly queries. */
    String SQL_MONTHLY = """
        SELECT
            EXTRACT(YEAR FROM t.created_at) as year,
            EXTRACT(MONTH FROM t.created_at) as month,
            COALESCE(SUM(CASE WHEN t.transaction_type = 'DEPOSIT'
                OR (t.transaction_type = 'TRANSFER_IN' AND (r.user_id IS NULL OR r.user_id <> a.user_id))
                THEN t.amount ELSE 0 END), 0) as income,
            COALESCE(SUM(CASE WHEN t.transaction_type = 'WITHDRAWAL'
                OR (t.transaction_type = 'TRANSFER_OUT' AND (r.user_id IS NULL OR r.user_id <> a.user_id))
                THEN t.amount ELSE 0 END), 0) as expenses
        FROM transactions t
        JOIN accounts a ON a.id = t.account_id
        LEFT JOIN accounts r ON r.id = t.recipient_account_id
        """;
    String SQL_MONTHLY_GROUP = """
         AND t.status = 'COMPLETED'
         AND t.created_at >= :startDate
        GROUP BY EXTRACT(YEAR FROM t.created_at), EXTRACT(MONTH FROM t.created_at)
        ORDER BY year DESC, month DESC
        """;

    /**
     * Get spending grouped by category for a specific account
     * Returns: category, totalAmount, transactionCount
     */
    @Query("SELECT t.category, SUM(t.amount), COUNT(t)" + FROM + """
        WHERE t.accountId = :accountId
        AND""" + SPENDING + """
        AND t.status = 'COMPLETED'
        AND t.createdAt >= :startDate AND t.createdAt < :endDate
        GROUP BY t.category
        ORDER BY SUM(t.amount) DESC
        """)
    List<Object[]> getSpendingByCategoryForAccount(
            @Param("accountId") UUID accountId,
            @Param("startDate") Instant startDate,
            @Param("endDate") Instant endDate
    );

    /**
     * Get spending grouped by category for all user accounts
     * Returns: category, totalAmount, transactionCount
     */
    @Query("SELECT t.category, SUM(t.amount), COUNT(t)" + FROM + """
        WHERE a.userId = :userId
        AND""" + SPENDING + """
        AND t.status = 'COMPLETED'
        AND t.createdAt >= :startDate AND t.createdAt < :endDate
        GROUP BY t.category
        ORDER BY SUM(t.amount) DESC
        """)
    List<Object[]> getSpendingByCategoryForUser(
            @Param("userId") UUID userId,
            @Param("startDate") Instant startDate,
            @Param("endDate") Instant endDate
    );

    /**
     * Get total spending for an account within date range
     */
    @Query("SELECT COALESCE(SUM(t.amount), 0)" + FROM + """
        WHERE t.accountId = :accountId
        AND""" + SPENDING + """
        AND t.status = 'COMPLETED'
        AND t.createdAt >= :startDate AND t.createdAt < :endDate
        """)
    BigDecimal getTotalSpendingForAccount(
            @Param("accountId") UUID accountId,
            @Param("startDate") Instant startDate,
            @Param("endDate") Instant endDate
    );

    /**
     * Get total spending for all user accounts within date range
     */
    @Query("SELECT COALESCE(SUM(t.amount), 0)" + FROM + """
        WHERE a.userId = :userId
        AND""" + SPENDING + """
        AND t.status = 'COMPLETED'
        AND t.createdAt >= :startDate AND t.createdAt < :endDate
        """)
    BigDecimal getTotalSpendingForUser(
            @Param("userId") UUID userId,
            @Param("startDate") Instant startDate,
            @Param("endDate") Instant endDate
    );

    /**
     * Get total income for all user accounts within date range
     */
    @Query("SELECT COALESCE(SUM(t.amount), 0)" + FROM + """
        WHERE a.userId = :userId
        AND""" + INCOME + """
        AND t.status = 'COMPLETED'
        AND t.createdAt >= :startDate AND t.createdAt < :endDate
        """)
    BigDecimal getTotalIncomeForUser(
            @Param("userId") UUID userId,
            @Param("startDate") Instant startDate,
            @Param("endDate") Instant endDate
    );

    /**
     * Get monthly income and expense totals for user
     * Returns: year, month, income, expenses
     */
    @Query(value = SQL_MONTHLY + " WHERE a.user_id = :userId" + SQL_MONTHLY_GROUP, nativeQuery = true)
    List<Object[]> getMonthlyTrendForUser(
            @Param("userId") UUID userId,
            @Param("startDate") Instant startDate
    );

    /**
     * Get monthly income and expense totals for specific account
     * Returns: year, month, income, expenses
     */
    @Query(value = SQL_MONTHLY + " WHERE t.account_id = :accountId" + SQL_MONTHLY_GROUP, nativeQuery = true)
    List<Object[]> getMonthlyTrendForAccount(
            @Param("accountId") UUID accountId,
            @Param("startDate") Instant startDate
    );

    /**
     * Get top spending category for user within date range
     */
    @Query("SELECT t.category" + FROM + """
        WHERE a.userId = :userId
        AND""" + SPENDING + """
        AND t.status = 'COMPLETED'
        AND t.createdAt >= :startDate AND t.createdAt < :endDate
        AND t.category IS NOT NULL
        GROUP BY t.category
        ORDER BY SUM(t.amount) DESC
        LIMIT 1
        """)
    String getTopSpendingCategoryForUser(
            @Param("userId") UUID userId,
            @Param("startDate") Instant startDate,
            @Param("endDate") Instant endDate
    );

    /**
     * Get income vs expenses for specific account within date range
     * Returns: one row of income, expenses
     */
    @Query("SELECT COALESCE(SUM(CASE WHEN" + INCOME + "THEN t.amount ELSE 0 END), 0),"
            + " COALESCE(SUM(CASE WHEN" + SPENDING + "THEN t.amount ELSE 0 END), 0)" + FROM + """
        WHERE t.accountId = :accountId
        AND t.status = 'COMPLETED'
        AND t.createdAt >= :startDate AND t.createdAt < :endDate
        """)
    List<Object[]> getIncomeVsExpensesForAccount(
            @Param("accountId") UUID accountId,
            @Param("startDate") Instant startDate,
            @Param("endDate") Instant endDate
    );

    /**
     * Get income vs expenses for all user accounts within date range
     * Returns: one row of income, expenses
     */
    @Query("SELECT COALESCE(SUM(CASE WHEN" + INCOME + "THEN t.amount ELSE 0 END), 0),"
            + " COALESCE(SUM(CASE WHEN" + SPENDING + "THEN t.amount ELSE 0 END), 0)" + FROM + """
        WHERE a.userId = :userId
        AND t.status = 'COMPLETED'
        AND t.createdAt >= :startDate AND t.createdAt < :endDate
        """)
    List<Object[]> getIncomeVsExpensesForUser(
            @Param("userId") UUID userId,
            @Param("startDate") Instant startDate,
            @Param("endDate") Instant endDate
    );
}
