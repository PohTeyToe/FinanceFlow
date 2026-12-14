package com.financeflow.transaction.exception;

/**
 * An Idempotency-Key was reused for a different transfer, or a concurrent request
 * with the same key won the race. Mapped to 409 Conflict.
 */
public class IdempotencyKeyConflictException extends RuntimeException {

    public IdempotencyKeyConflictException(String message) {
        super(message);
    }

    public IdempotencyKeyConflictException(String message, Throwable cause) {
        super(message, cause);
    }
}
