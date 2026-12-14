package com.financeflow.assistant.trace;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonPropertyOrder;
import com.fasterxml.jackson.annotation.JsonSubTypes;
import com.fasterxml.jackson.annotation.JsonTypeInfo;
import com.fasterxml.jackson.annotation.JsonTypeName;
import com.financeflow.assistant.guard.GuardDecision;

import tools.jackson.databind.JsonNode;

/**
 * One assistant request, step by step. This is the file shape a demo page
 * replays; docs/assistant/trace.schema.json describes it.
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
@JsonPropertyOrder({ "id", "title", "recordedAt", "backend", "model", "dataset", "message", "steps", "answer",
        "citations", "confirm" })
public record RunTrace(UUID id, String title, Instant recordedAt, String backend, String model, String dataset,
        String message, List<Step> steps, String answer, List<UUID> citations, Confirm confirm) {

    @JsonTypeInfo(use = JsonTypeInfo.Id.NAME, include = JsonTypeInfo.As.PROPERTY, property = "type")
    @JsonSubTypes({ @JsonSubTypes.Type(ToolCallStep.class), @JsonSubTypes.Type(GuardStep.class),
            @JsonSubTypes.Type(ProposalStep.class), @JsonSubTypes.Type(ModelStep.class) })
    public sealed interface Step permits ToolCallStep, GuardStep, ProposalStep, ModelStep {
    }

    @JsonTypeName("tool_call")
    @JsonPropertyOrder({ "tool", "args", "result", "latencyMs" })
    public record ToolCallStep(String tool, JsonNode args, String result, long latencyMs) implements Step {
    }

    @JsonTypeName("guard")
    @JsonPropertyOrder({ "rule", "decision", "reason" })
    public record GuardStep(String rule, GuardDecision.Decision decision, String reason) implements Step {

        public static GuardStep of(GuardDecision d) {
            return new GuardStep(d.rule(), d.decision(), d.reason());
        }
    }

    @JsonTypeName("proposal")
    @JsonInclude(JsonInclude.Include.NON_NULL)
    @JsonPropertyOrder({ "proposalId", "fromAccountId", "toAccountId", "amount", "memo", "status", "expiresAt" })
    public record ProposalStep(UUID proposalId, UUID fromAccountId, UUID toAccountId, BigDecimal amount, String memo,
            String status, Instant expiresAt) implements Step {
    }

    @JsonTypeName("model")
    @JsonInclude(JsonInclude.Include.NON_EMPTY)
    @JsonPropertyOrder({ "text", "toolCalls", "latencyMs" })
    public record ModelStep(String text, List<String> toolCalls, long latencyMs) implements Step {
    }

    @JsonPropertyOrder({ "action", "result" })
    public record Confirm(String action, JsonNode result) {
    }

    public RunTrace withConfirm(Confirm c) {
        return new RunTrace(id, title, recordedAt, backend, model, dataset, message, steps, answer, citations, c);
    }

    /** Steps of one type, in order. */
    public <T extends Step> List<T> stepsOf(Class<T> type) {
        List<T> out = new ArrayList<>();
        for (Step s : steps) {
            if (type.isInstance(s)) {
                out.add(type.cast(s));
            }
        }
        return out;
    }
}
