package com.financeflow.assistant.model;

/**
 * Which model back end is active, as written into traces: "anthropic-api",
 * "claude-cli", or "scripted" in tests.
 */
public record ChatBackend(String name, String model) {
}
