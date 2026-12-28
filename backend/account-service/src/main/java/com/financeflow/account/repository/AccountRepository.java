package com.financeflow.account.repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import com.financeflow.account.model.Account;
import com.financeflow.account.model.AccountType;

import jakarta.persistence.LockModeType;

@Repository
public interface AccountRepository extends JpaRepository<Account, UUID> {

    /**
     * Find all active accounts of a user, oldest first. Without an order PostgreSQL may return
     * them the other way round after a payment has updated a row.
     */
    List<Account> findByUserIdAndIsActiveTrueOrderByCreatedAtAscIdAsc(UUID userId);

    /**
     * Find all accounts for a user (including inactive)
     */
    List<Account> findByUserId(UUID userId);

    /**
     * Find account by ID if it belongs to the specified user
     */
    Optional<Account> findByIdAndUserId(UUID id, UUID userId);

    /**
     * Same lookup with a row lock, so a transfer cannot change the balance between
     * a check and the write that depends on it
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT a FROM Account a WHERE a.id = :id AND a.userId = :userId")
    Optional<Account> findByIdAndUserIdForUpdate(@Param("id") UUID id, @Param("userId") UUID userId);

    /**
     * Find account by account number
     */
    Optional<Account> findByAccountNumber(String accountNumber);

    /**
     * Count accounts of a specific type for a user (for account number generation)
     */
    @Query("SELECT COUNT(a) FROM Account a WHERE a.userId = :userId AND a.accountType = :accountType")
    long countByUserIdAndAccountType(@Param("userId") UUID userId, @Param("accountType") AccountType accountType);

    /**
     * Check if account number already exists
     */
    boolean existsByAccountNumber(String accountNumber);
}
