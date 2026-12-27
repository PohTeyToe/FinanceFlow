package com.financeflow.transaction.exception;

/**
 * The caller already used this key for another request. Mapped to 409 Conflict.
 */
public class IdempotencyKeyConflictException extends RuntimeException {

    public IdempotencyKeyConflictException(String message) {
        super(message);
    }
}
