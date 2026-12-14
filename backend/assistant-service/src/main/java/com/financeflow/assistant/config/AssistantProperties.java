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
        @DefaultValue("8") int maxToolCalls,
        @DefaultValue("300s") Duration requestTimeout) {

    /** The existing services the tools and the transfer call use, and the HTTP timeouts for them. */
    public record Services(
            @DefaultValue("http://localhost:8082") String accountUrl,
            @DefaultValue("http://localhost:8083") String transactionUrl,
            @DefaultValue("http://localhost:8084") String analyticsUrl,
            @DefaultValue("5s") Duration connectTimeout,
            @DefaultValue("30s") Duration readTimeout) {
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

    /**
     * The claude-cli back end: runs the Claude Code CLI on the owner's subscription.
     *
     * @param timeout the most one CLI run (one model round) may take, writing the prompt and reading the answer
     * included
     * @param maxConcurrent how many CLI processes may run at once; further rounds wait for a slot
     */
    public record Cli(
            @DefaultValue("claude") List<String> command,
            @DefaultValue("claude-sonnet-5-5") String model,
            @DefaultValue("180s") Duration timeout,
            @DefaultValue("2") int maxConcurrent) {
    }
}
