package com.financeflow.assistant.chat;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;

import com.financeflow.assistant.guard.CitationChecker;
import com.financeflow.assistant.guard.GuardDecision;
import com.financeflow.assistant.security.AuthenticatedUser;
import com.financeflow.assistant.trace.RunTrace;

/**
 * State for one chat request: who is asking, what they typed, which
 * transaction ids tools returned, and the ordered steps for the trace.
 */
public final class RunContext {

    /** Advisor-context key the model step recorder reads. */
    public static final String KEY = RunContext.class.getName();

    private final UUID id = UUID.randomUUID();
    private final Instant startedAt;
    private final AuthenticatedUser user;
    private final String message;
    private final List<RunTrace.Step> steps = new ArrayList<>();
    private final Set<UUID> returnedTransactionIds = Collections.synchronizedSet(new LinkedHashSet<>());
    private final List<ToolOutput> toolOutputs = new ArrayList<>();
    private String pendingSummary;

    public RunContext(AuthenticatedUser user, String message, Instant startedAt) {
        this.user = user;
        this.message = message;
        this.startedAt = startedAt;
    }

    public UUID id() {
        return id;
    }

    public Instant startedAt() {
        return startedAt;
    }

    public AuthenticatedUser user() {
        return user;
    }

    public String message() {
        return message;
    }

    public void transactionReturned(UUID transactionId) {
        if (transactionId != null) {
            returnedTransactionIds.add(transactionId);
        }
    }

    public Set<UUID> returnedTransactionIds() {
        synchronized (returnedTransactionIds) {
            return Set.copyOf(returnedTransactionIds);
        }
    }

    /** What one tool call returned to the model, in full. */
    public record ToolOutput(String tool, String output) {
    }

    public synchronized void toolReturned(String tool, String output) {
        toolOutputs.add(new ToolOutput(tool, output == null ? "" : output));
    }

    public synchronized List<ToolOutput> toolOutputs() {
        return List.copyOf(toolOutputs);
    }

    /** Every UUID that appeared in a tool result or in the customer's message in this request. */
    public synchronized Set<UUID> knownIds() {
        Set<UUID> ids = new LinkedHashSet<>(CitationChecker.idsIn(message));
        toolOutputs.forEach(o -> ids.addAll(CitationChecker.idsIn(o.output())));
        return Set.copyOf(ids);
    }

    /** Reserves the next step slot, so a tool call is listed before the guard steps it produces. */
    public synchronized int reserveStep() {
        steps.add(null);
        return steps.size() - 1;
    }

    public synchronized void fillStep(int slot, RunTrace.Step step) {
        steps.set(slot, step);
    }

    public synchronized void addStep(RunTrace.Step step) {
        steps.add(step);
    }

    public void addGuard(GuardDecision d) {
        addStep(RunTrace.GuardStep.of(d));
    }

    public synchronized List<RunTrace.Step> steps() {
        return steps.stream().filter(Objects::nonNull).toList();
    }

    /** A tool may leave a readable one-line summary for its trace step instead of the raw JSON. */
    public synchronized void summarizeLastTool(String summary) {
        this.pendingSummary = summary;
    }

    synchronized String takeSummary() {
        String s = pendingSummary;
        pendingSummary = null;
        return s;
    }
}
