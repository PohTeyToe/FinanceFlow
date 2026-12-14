package com.financeflow.assistant.bank;

import java.util.UUID;

/**
 * One row of the shared accounts table, as {@link AccountDirectory} reads it.
 * Plain Java with no framework types, because {@code TransferPolicy} takes it as
 * input and {@code backend/assistant-guard-web} compiles that policy to
 * JavaScript.
 */
public record AccountRecord(UUID id, UUID userId, String accountNumber, boolean active) {
}
