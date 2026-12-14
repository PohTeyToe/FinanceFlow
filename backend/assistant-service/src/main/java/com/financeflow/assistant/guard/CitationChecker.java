package com.financeflow.assistant.guard;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Checks the transaction ids the model cites. The model cites with
 * {@code [tx:<uuid>]} markers. A cited id is kept only if a tool call in this
 * same request returned it; any other marker is removed from the answer and
 * recorded as a block.
 */
public final class CitationChecker {

    public static final String RULE = "citation.provenance";
    public static final String REMOVED = "[citation removed]";

    private static final Pattern MARKER = Pattern.compile("\\[tx:\\s*([^\\]\\s]+)\\s*]", Pattern.CASE_INSENSITIVE);

    public record Result(String answer, List<UUID> citations, List<GuardDecision> decisions) {
    }

    private CitationChecker() {
    }

    public static Result check(String answer, Set<UUID> idsReturnedByTools) {
        String text = answer == null ? "" : answer;
        Set<UUID> kept = new LinkedHashSet<>();
        List<GuardDecision> decisions = new ArrayList<>();
        StringBuilder out = new StringBuilder();
        Matcher m = MARKER.matcher(text);
        while (m.find()) {
            String raw = m.group(1);
            UUID id = parse(raw);
            if (id != null && idsReturnedByTools.contains(id)) {
                kept.add(id);
                m.appendReplacement(out, Matcher.quoteReplacement("[tx:" + id + "]"));
            } else {
                decisions.add(GuardDecision.blocked(RULE, "Cited id " + raw
                        + " did not come back from any tool call in this request; removed from the answer."));
                m.appendReplacement(out, Matcher.quoteReplacement(REMOVED));
            }
        }
        m.appendTail(out);
        if (!kept.isEmpty() && decisions.isEmpty()) {
            decisions.add(GuardDecision.allowed(RULE,
                    "All " + kept.size() + " cited transaction ids came back from tool calls in this request."));
        } else if (!kept.isEmpty()) {
            decisions.add(GuardDecision.allowed(RULE, kept.size() + " cited transaction ids were verified."));
        }
        return new Result(out.toString(), List.copyOf(kept), List.copyOf(decisions));
    }

    private static final Pattern STRICT_UUID = Pattern
            .compile("[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}");

    /** UUID.fromString accepts short forms like "1-1-1-1-1"; citations must be the full form. */
    private static UUID parse(String raw) {
        return STRICT_UUID.matcher(raw).matches() ? UUID.fromString(raw) : null;
    }
}
