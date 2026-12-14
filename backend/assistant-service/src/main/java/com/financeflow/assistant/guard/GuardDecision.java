package com.financeflow.assistant.guard;

/** One rule's verdict. Recorded in the trace and returned to the caller. */
public record GuardDecision(String rule, Decision decision, String reason) {

    public enum Decision {
        ALLOWED, BLOCKED
    }

    public static GuardDecision allowed(String rule, String reason) {
        return new GuardDecision(rule, Decision.ALLOWED, reason);
    }

    public static GuardDecision blocked(String rule, String reason) {
        return new GuardDecision(rule, Decision.BLOCKED, reason);
    }

    public boolean isBlocked() {
        return decision == Decision.BLOCKED;
    }
}
