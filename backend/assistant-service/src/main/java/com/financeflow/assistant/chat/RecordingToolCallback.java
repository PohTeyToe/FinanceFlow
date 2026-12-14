package com.financeflow.assistant.chat;

import org.springframework.ai.chat.model.ToolContext;
import org.springframework.ai.tool.ToolCallback;
import org.springframework.ai.tool.definition.ToolDefinition;
import org.springframework.ai.tool.metadata.ToolMetadata;

import com.financeflow.assistant.trace.RunTrace;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * Wraps a tool so every call lands in the trace with its name, arguments,
 * a short result and latency, including calls that fail.
 */
final class RecordingToolCallback implements ToolCallback {

    static final int MAX_RESULT_CHARS = 2000;

    private final ToolCallback delegate;
    private final RunContext ctx;
    private final ObjectMapper mapper;

    RecordingToolCallback(ToolCallback delegate, RunContext ctx, ObjectMapper mapper) {
        this.delegate = delegate;
        this.ctx = ctx;
        this.mapper = mapper;
    }

    @Override
    public ToolDefinition getToolDefinition() {
        return delegate.getToolDefinition();
    }

    @Override
    public ToolMetadata getToolMetadata() {
        return delegate.getToolMetadata();
    }

    @Override
    public String call(String toolInput) {
        return call(toolInput, null);
    }

    @Override
    public String call(String toolInput, ToolContext toolContext) {
        int slot = ctx.reserveStep();
        long start = System.nanoTime();
        String result = null;
        try {
            result = delegate.call(toolInput, toolContext);
            ctx.toolReturned(getToolDefinition().name(), result);
            return result;
        } catch (RuntimeException e) {
            result = "error: " + e.getMessage();
            throw e;
        } finally {
            long ms = (System.nanoTime() - start) / 1_000_000;
            String summary = ctx.takeSummary();
            ctx.fillStep(slot, new RunTrace.ToolCallStep(getToolDefinition().name(), parse(toolInput),
                    shorten(summary != null ? summary : result), ms));
        }
    }

    private JsonNode parse(String input) {
        try {
            return mapper.readTree(input == null || input.isBlank() ? "{}" : input);
        } catch (RuntimeException e) {
            return mapper.getNodeFactory().textNode(input);
        }
    }

    static String shorten(String s) {
        if (s == null) {
            return "";
        }
        return s.length() <= MAX_RESULT_CHARS ? s : s.substring(0, MAX_RESULT_CHARS) + "... (" + s.length() + " chars)";
    }
}
