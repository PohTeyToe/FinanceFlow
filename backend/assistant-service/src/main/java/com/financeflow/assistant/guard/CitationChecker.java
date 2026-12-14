package com.financeflow.assistant.guard;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Checks the ids in an answer against what this request's tools returned.
 *
 * <ul>
 * <li>A {@code [tx:<uuid>]} citation is kept only if a tool call in this request returned that transaction id. Any
 * other marker is removed and recorded as a {@value #RULE} block.</li>
 * <li>Any other UUID in the text must have appeared in a tool result or in the customer's own message; otherwise it
 * is removed and recorded as an {@value #UNKNOWN_ID} block.</li>
 * <li>If tools returned transactions and no citation survives, {@link Result#missingCitations()} is true. The caller
 * decides what to do about it ({@value #MISSING}).</li>
 * </ul>
 */
public final class CitationChecker {

    public static final String RULE = "citation.provenance";
    public static final String MISSING = "citation.missing";
    public static final String UNKNOWN_ID = "answer.id-provenance";
    public static final String REMOVED = "[citation removed]";
    public static final String ID_REMOVED = "[id removed]";

    private static final String UUID_FORM = "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}";

    /**
     * A citation marker, or anything UUID-shaped anywhere else. There are deliberately no word-boundary lookarounds:
     * with them, an unknown id glued to more text ({@code <uuid>-OUT}, {@code <uuid>f}) was not a match and so was
     * never checked.
     */
    private static final Pattern MARKER_OR_ID = Pattern.compile("\\[tx:\\s*([^\\]\\s]+)\\s*]|(" + UUID_FORM + ")",
            Pattern.CASE_INSENSITIVE);

    private static final Pattern UUID_PATTERN = Pattern.compile(UUID_FORM);

    /**
     * @param missingCitations tools returned transactions but the answer cites none of them
     */
    public record Result(String answer, List<UUID> citations, List<GuardDecision> decisions, boolean missingCitations) {
    }

    private CitationChecker() {
    }

    /**
     * @param transactionIds transaction ids tools returned in this request; the only valid citations
     * @param knownIds every UUID that appeared in this request's tool results or the customer's message
     */
    public static Result check(String answer, Set<UUID> transactionIds, Set<UUID> knownIds) {
        String text = answer == null ? "" : answer;
        Set<UUID> kept = new LinkedHashSet<>();
        List<GuardDecision> decisions = new ArrayList<>();
        StringBuilder out = new StringBuilder();
        Matcher m = MARKER_OR_ID.matcher(text);
        while (m.find()) {
            String replacement;
            if (m.group(1) != null) {
                String raw = m.group(1);
                UUID id = parse(raw);
                if (id != null && transactionIds.contains(id)) {
                    kept.add(id);
                    replacement = "[tx:" + id + "]";
                } else {
                    decisions.add(GuardDecision.blocked(RULE, "Cited id " + raw
                            + " did not come back from any tool call in this request; removed from the answer."));
                    replacement = REMOVED;
                }
            } else {
                UUID id = UUID.fromString(m.group(2));
                if (knownIds.contains(id) || transactionIds.contains(id)) {
                    replacement = m.group(2);
                } else {
                    decisions.add(GuardDecision.blocked(UNKNOWN_ID, "Id " + m.group(2)
                            + " is not in any tool result or the customer's message; removed from the answer."));
                    replacement = ID_REMOVED;
                }
            }
            m.appendReplacement(out, Matcher.quoteReplacement(replacement));
        }
        m.appendTail(out);
        if (!kept.isEmpty()) {
            decisions.add(GuardDecision.allowed(RULE, decisions.stream().anyMatch(d -> d.rule().equals(RULE))
                    ? kept.size() + " cited transaction ids were verified."
                    : "All " + kept.size() + " cited transaction ids came back from tool calls in this request."));
        }
        return new Result(out.toString(), List.copyOf(kept), List.copyOf(decisions),
                !transactionIds.isEmpty() && kept.isEmpty());
    }

    /** Every UUID in {@code text}, for building the known-id set. */
    public static Set<UUID> idsIn(String text) {
        Set<UUID> ids = new LinkedHashSet<>();
        if (text != null) {
            Matcher m = UUID_PATTERN.matcher(text);
            while (m.find()) {
                ids.add(UUID.fromString(m.group()));
            }
        }
        return ids;
    }

    /** UUID.fromString accepts short forms like "1-1-1-1-1"; citations must be the full form. */
    private static UUID parse(String raw) {
        return UUID_PATTERN.matcher(raw).matches() ? UUID.fromString(raw) : null;
    }
}
