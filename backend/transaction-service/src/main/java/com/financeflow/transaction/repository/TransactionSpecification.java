package com.financeflow.transaction.repository;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.UUID;

import org.springframework.data.jpa.domain.Specification;

import com.financeflow.transaction.model.Transaction;

import jakarta.persistence.criteria.Predicate;

/**
 * JPA Specifications for building dynamic Transaction queries.
 * This approach avoids the PostgreSQL parameter type inference issues
 * that occur with native queries using CAST and IS NULL.
 */
public class TransactionSpecification {

    /**
     * Build a specification for filtering transactions by account(s) and optional criteria.
     *
     * @param accountId Optional single account ID (if null, accountIds must be provided)
     * @param accountIds Optional collection of account IDs (used when accountId is null)
     * @param startDate Optional start date filter
     * @param endDate Optional exclusive end (start of the day after the last day wanted)
     * @param type Optional transaction type filter
     * @param category Optional category filter
     * @return Specification for filtering transactions
     */
    public static Specification<Transaction> withFilters(
            UUID accountId,
            Collection<UUID> accountIds,
            Instant startDate,
            Instant endDate,
            String type,
            String category
    ) {
        return (root, query, criteriaBuilder) -> {
            List<Predicate> predicates = new ArrayList<>();

            // Scope to one account or to the caller's accounts. With no scope at all the
            // query matches nothing: an empty id list used to drop the filter and return
            // every user's transactions (#21).
            if (accountId != null) {
                predicates.add(criteriaBuilder.equal(root.get("accountId"), accountId));
            } else if (accountIds != null && !accountIds.isEmpty()) {
                predicates.add(root.get("accountId").in(accountIds));
            } else {
                predicates.add(criteriaBuilder.disjunction());
            }

            // Optional start date filter
            if (startDate != null) {
                predicates.add(criteriaBuilder.greaterThanOrEqualTo(root.get("createdAt"), startDate));
            }

            // Optional end date filter; exclusive, callers pass the start of the day after
            if (endDate != null) {
                predicates.add(criteriaBuilder.lessThan(root.get("createdAt"), endDate));
            }

            // Optional transaction type filter
            if (type != null) {
                predicates.add(criteriaBuilder.equal(root.get("transactionType").as(String.class), type));
            }

            // Optional category filter
            if (category != null) {
                predicates.add(criteriaBuilder.equal(root.get("category"), category));
            }

            // Add ordering by created date descending
            query.orderBy(criteriaBuilder.desc(root.get("createdAt")));

            return criteriaBuilder.and(predicates.toArray(new Predicate[0]));
        };
    }
}
