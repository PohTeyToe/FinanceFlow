package com.financeflow.assistant.config;

import java.math.BigDecimal;
import java.nio.file.Path;
import java.time.Duration;
import java.util.List;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/**
 * Everything the assistant reads from configuration, under {@code assistant.*}.
 */
@ConfigurationProperties("assistant")
public record AssistantProperties(
        Services services,
        Transfer transfer,
        Trace trace,
        Cli cli,
        @DefaultValue("8") int maxToolCalls) {

    /** Base URLs of the existing services the read-only tools call. */
    public record Services(
            @DefaultValue("http://localhost:8082") String accountUrl,
            @DefaultValue("http://localhost:8083") String transactionUrl,
            @DefaultValue("http://localhost:8084") String analyticsUrl) {
    }

    /** Transfer guardrail settings. The policy itself lives in code, not here. */
    public record Transfer(
            @DefaultValue("1000.00") BigDecimal perTransferLimit,
            @DefaultValue("5m") Duration proposalTtl) {
    }

    /** Where recorded runs go. An empty dir turns recording off. */
    public record Trace(
            Path dir,
            @DefaultValue("seed-v1, made-up") String dataset) {
    }

    /** The claude-cli back end: runs the Claude Code CLI on the owner's subscription. */
    public record Cli(
            @DefaultValue("claude") List<String> command,
            @DefaultValue("claude-sonnet-5-5") String model,
            @DefaultValue("180s") Duration timeout) {
    }
}
