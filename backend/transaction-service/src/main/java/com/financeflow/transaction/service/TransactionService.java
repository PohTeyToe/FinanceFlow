package com.financeflow.transaction.service;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.HexFormat;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.financeflow.transaction.dto.DepositRequest;
import com.financeflow.transaction.dto.PagedResponse;
import com.financeflow.transaction.dto.TransactionDto;
import com.financeflow.transaction.dto.TransferRequest;
import com.financeflow.transaction.dto.WithdrawRequest;
import com.financeflow.transaction.exception.AccountNotFoundException;
import com.financeflow.transaction.exception.IdempotencyKeyConflictException;
import com.financeflow.transaction.exception.InsufficientFundsException;
import com.financeflow.transaction.exception.MoneyRefusedException;
import com.financeflow.transaction.exception.TransactionNotFoundException;
import com.financeflow.transaction.model.Account;
import com.financeflow.transaction.model.MoneyMove;
import com.financeflow.transaction.model.MoneyRefusal;
import com.financeflow.transaction.model.Transaction;
import com.financeflow.transaction.model.TransactionStatus;
import com.financeflow.transaction.model.TransactionType;
import com.financeflow.transaction.repository.AccountRepository;
import com.financeflow.transaction.repository.TransactionRepository;
import com.financeflow.transaction.repository.TransactionSpecification;

import jakarta.persistence.EntityManager;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;

@Service
@Transactional(noRollbackFor = MoneyRefusedException.class)
@RequiredArgsConstructor
@Slf4j
public class TransactionService {

    private final TransactionRepository transactionRepository;
    private final AccountRepository accountRepository;
    private final EntityManager entityManager;

    @Transactional(readOnly = true)
    public PagedResponse<TransactionDto> listTransactions(
            UUID accountId,
            UUID userId,
            int page,
            int size,
            LocalDate startDate,
            LocalDate endDate,
            TransactionType type,
            String category
    ) {
        log.debug("Listing transactions for account {} user {} page {} size {}", accountId, userId, page, size);

        // Resolve account IDs: either verify specific account or get all user accounts
        List<UUID> accountIds = null;
        if (accountId != null) {
            verifyAccountOwnership(accountId, userId);
        } else {
            List<Account> userAccounts = accountRepository.findAllByUserIdAndIsActiveTrue(userId);
            accountIds = userAccounts.stream().map(Account::getId).toList();
        }

        Pageable pageable = PageRequest.of(page, size);

        // Convert dates to Instant
        Instant startInstant = startDate != null ? startDate.atStartOfDay().toInstant(ZoneOffset.UTC) : null;
        Instant endInstant = endDate != null ? endDate.plusDays(1).atStartOfDay().toInstant(ZoneOffset.UTC) : null;

        // Convert enum to string for specification
        String typeStr = type != null ? type.name() : null;

        // Build specification and execute query
        Specification<Transaction> spec = TransactionSpecification.withFilters(
                accountId,
                accountIds,
                startInstant,
                endInstant,
                typeStr,
                category
        );

        Page<Transaction> transactionPage = transactionRepository.findAll(spec, pageable);

        Page<TransactionDto> dtoPage = transactionPage.map(TransactionDto::fromEntity);
        return PagedResponse.from(dtoPage);
    }

    @Transactional(readOnly = true)
    public TransactionDto getTransaction(UUID transactionId, UUID userId) {
        log.debug("Getting transaction {} for user {}", transactionId, userId);

        Transaction transaction = transactionRepository.findById(transactionId)
                .orElseThrow(() -> new TransactionNotFoundException(transactionId));

        // Verify user owns the account
        verifyAccountOwnership(transaction.getAccountId(), userId);

        return TransactionDto.fromEntity(transaction);
    }

    public TransactionDto deposit(DepositRequest request, UUID userId) {
        return deposit(request, userId, null);
    }

    public TransactionDto deposit(DepositRequest request, UUID userId, String key) {
        return move(new MoneyMove(TransactionType.DEPOSIT, request.getAccountId(), null, request.getAmount(),
                request.getCategory() != null ? request.getCategory() : "Income", request.getDescription()), userId, key);
    }

    public TransactionDto withdraw(WithdrawRequest request, UUID userId) {
        return withdraw(request, userId, null);
    }

    public TransactionDto withdraw(WithdrawRequest request, UUID userId, String key) {
        return move(new MoneyMove(TransactionType.WITHDRAWAL, request.getAccountId(), null, request.getAmount(),
                request.getCategory() != null ? request.getCategory() : "Other", request.getDescription()), userId, key);
    }

    public TransactionDto transfer(TransferRequest request, UUID userId, String key) {
        return move(new MoneyMove(TransactionType.TRANSFER_OUT, request.getFromAccountId(), request.getToAccountId(),
                request.getAmount(), "Transfer", request.getDescription()), userId, key);
    }

    /** A check can close the key, but it can never move money. A late original sees the same refusal. */
    public TransactionDto settle(MoneyMove request, UUID userId, String key) {
        String scopedKey = scopeIdempotencyKey(userId, key);
        if (scopedKey == null) {
            throw new IllegalArgumentException("Idempotency-Key is required for settlement");
        }
        return lockAndFindDecision(request, scopedKey)
                .orElseThrow(() -> refuse(scopedKey, request, 400, "Cancelled before it was made"));
    }

    private Optional<TransactionDto> lockAndFindDecision(MoneyMove request, String scopedKey) {
        // The lock lasts until commit or rollback. A collision in these 64 bits only causes a wait.
        // Compare all 256 bits for the actual lookup. Receipts and refusals never expire.
        transactionRepository.lockRequest(Long.parseUnsignedLong(scopedKey, 0, 16, 16));
        var receipt = transactionRepository.findByIdempotencyKey(scopedKey);
        if (receipt.isPresent()) {
            requireSameRequest(request, MoneyMove.from(receipt.get()));
            return receipt.map(TransactionDto::fromEntity);
        }
        MoneyRefusal previous = entityManager.find(MoneyRefusal.class, scopedKey);
        if (previous != null) {
            requireSameRequest(request, previous.getRequest());
            throw new MoneyRefusedException(previous);
        }
        return Optional.empty();
    }

    private MoneyRefusedException refuse(String scopedKey, MoneyMove request, int status, String reason) {
        MoneyRefusal refusal = new MoneyRefusal(scopedKey, request, status, reason);
        entityManager.persist(refusal);
        return new MoneyRefusedException(refusal);
    }

    private TransactionDto move(MoneyMove request, UUID userId, String key) {
        String scopedKey = scopeIdempotencyKey(userId, key);
        if (scopedKey != null) {
            var result = lockAndFindDecision(request, scopedKey);
            if (result.isPresent()) {
                return result.get();
            }
        }

        // Only business decisions made before the first write can commit as refusals.
        LockedAccounts accounts;
        try {
            accounts = lockAndCheck(request, userId);
        } catch (AccountNotFoundException | InsufficientFundsException | IllegalArgumentException ex) {
            if (scopedKey == null) {
                throw ex;
            }
            int status = ex instanceof AccountNotFoundException ? 404 : 400;
            throw refuse(scopedKey, request, status, ex.getMessage());
        }

        Account source = accounts.source();
        Account destination = accounts.destination();
        BigDecimal delta = request.transactionType() == TransactionType.DEPOSIT
                ? request.amount() : request.amount().negate();
        source.setBalance(source.getBalance().add(delta));
        accountRepository.save(source);
        String reference = generateReferenceNumber();
        if (destination != null) {
            destination.setBalance(destination.getBalance().add(request.amount()));
            accountRepository.save(destination);
        }

        // The ledger entry is the receipt. Both legs, the key and the balances commit together.
        Transaction receipt = transactionRepository.save(entry(source, request.transactionType(), request,
                request.recipientAccountId(), destination == null ? reference : reference + "-OUT", scopedKey));
        if (destination != null) {
            transactionRepository.save(entry(destination, TransactionType.TRANSFER_IN, request,
                    source.getId(), reference + "-IN", null));
        }
        if (scopedKey != null) {
            // Return the database's timestamp precision on the first response as well as on replay.
            entityManager.flush();
            entityManager.refresh(receipt);
        }
        return TransactionDto.fromEntity(receipt);
    }

    private static void requireSameRequest(MoneyMove request, MoneyMove previous) {
        if (!previous.sameMovement(request)) {
            throw new IdempotencyKeyConflictException("Idempotency key was already used for a different request");
        }
    }

    private record LockedAccounts(Account source, Account destination) {}

    private LockedAccounts lockAndCheck(MoneyMove request, UUID userId) {
        UUID fromId = request.accountId();
        UUID toId = request.recipientAccountId();
        Account source;
        Account destination = null;
        if (request.transactionType() != TransactionType.TRANSFER_OUT) {
            source = accountRepository.findByIdAndUserIdWithLock(fromId, userId)
                    .orElseThrow(() -> new AccountNotFoundException(fromId));
        } else {
            if (toId == null) {
                throw new IllegalArgumentException("Destination account ID is required");
            }
            if (fromId.equals(toId)) {
                throw new IllegalArgumentException("Cannot transfer to the same account");
            }
            // Always lock both active rows in id order, including for opposite transfers (#9).
            Optional<Account> from;
            Optional<Account> to;
            if (fromId.compareTo(toId) < 0) {
                from = accountRepository.findByIdWithLock(fromId);
                to = accountRepository.findByIdWithLock(toId);
            } else {
                to = accountRepository.findByIdWithLock(toId);
                from = accountRepository.findByIdWithLock(fromId);
            }
            source = from.filter(account -> account.getUserId().equals(userId))
                    .orElseThrow(() -> new AccountNotFoundException(fromId));
            destination = to.orElseThrow(() -> new AccountNotFoundException(toId));
        }
        if (request.transactionType() != TransactionType.DEPOSIT && source.getBalance().compareTo(request.amount()) < 0) {
            throw new InsufficientFundsException(fromId, request.amount(), source.getBalance());
        }
        return new LockedAccounts(source, destination);
    }

    private Transaction entry(Account account, TransactionType type, MoneyMove request, UUID otherAccount,
            String reference, String key) {
        return Transaction.builder()
                .accountId(account.getId())
                .transactionType(type)
                .amount(request.amount())
                .balanceAfter(account.getBalance())
                .currency(account.getCurrency())
                .category(request.category())
                .description(request.description())
                .recipientAccountId(otherAccount)
                .referenceNumber(reference)
                .status(TransactionStatus.COMPLETED)
                .idempotencyKey(key)
                .build();
    }

    /**
     * Stores keys as sha256(userId + ":" + key) in hex, so two users sending the same key never
     * collide, and the stored value always fits the 64-character idempotency_key column.
     */
    static String scopeIdempotencyKey(UUID userId, String idempotencyKey) {
        if (idempotencyKey == null || idempotencyKey.isBlank()) {
            return null;
        }
        try {
            byte[] hash = MessageDigest.getInstance("SHA-256")
                    .digest((userId + ":" + idempotencyKey).getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(hash);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 is not available", e);
        }
    }

    private void verifyAccountOwnership(UUID accountId, UUID userId) {
        accountRepository.findByIdAndUserId(accountId, userId)
                .filter(Account::getIsActive)
                .orElseThrow(() -> new AccountNotFoundException(accountId));
    }

    // Random rather than a per-process counter: a counter restarts with the process and is
    // shared by nothing across replicas, so two instances could hand out the same number to
    // a UNIQUE column (#24). 26 hex chars plus "TXN-" and "-OUT" fits the 50-char column.
    private String generateReferenceNumber() {
        String hex = UUID.randomUUID().toString().replace("-", "").toUpperCase();
        return "TXN-" + hex.substring(0, 26);
    }
}
