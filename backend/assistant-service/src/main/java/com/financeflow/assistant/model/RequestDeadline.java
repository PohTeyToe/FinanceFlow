package com.financeflow.assistant.model;

import java.time.Duration;
import java.util.Optional;

import org.springframework.ai.chat.client.ChatClientRequest;
import org.springframework.ai.chat.client.ChatClientResponse;
import org.springframework.ai.chat.client.advisor.ToolCallingAdvisor;
import org.springframework.ai.chat.client.advisor.api.CallAdvisor;
import org.springframework.ai.chat.client.advisor.api.CallAdvisorChain;

/**
 * One deadline for a whole chat request, across every model round of the tool loop.
 *
 * <p>The caller puts a deadline in the advisor context under {@link #KEY}. {@link Advisor} sits inside the tool
 * loop, so it runs before each model round: it refuses to start a round once the deadline has passed, and binds the
 * deadline for the round so a back end that can bound its own work (the claude CLI) stops at it too.
 */
public record RequestDeadline(long nanoTime) {

    /** Advisor-context key for the request's deadline. */
    public static final String KEY = RequestDeadline.class.getName();

    private static final ScopedValue<RequestDeadline> CURRENT = ScopedValue.newInstance();

    public static RequestDeadline in(Duration budget) {
        return new RequestDeadline(System.nanoTime() + budget.toNanos());
    }

    /** The deadline of the request whose model round is running on this thread, if any. */
    public static Optional<RequestDeadline> current() {
        return CURRENT.isBound() ? Optional.of(CURRENT.get()) : Optional.empty();
    }

    public long remainingNanos() {
        return nanoTime - System.nanoTime();
    }

    public boolean passed() {
        return remainingNanos() <= 0;
    }

    /** The request ran out of time. */
    public static final class Exceeded extends RuntimeException {

        public Exceeded(String message) {
            super(message);
        }
    }

    public static final class Advisor implements CallAdvisor {

        /** Inside ToolCallingAdvisor's loop, so it runs once per model round. */
        public static final int ORDER = ToolCallingAdvisor.DEFAULT_ORDER + 50;

        @Override
        public String getName() {
            return "request-deadline";
        }

        @Override
        public int getOrder() {
            return ORDER;
        }

        @Override
        public ChatClientResponse adviseCall(ChatClientRequest request, CallAdvisorChain chain) {
            if (!(request.context().get(KEY) instanceof RequestDeadline deadline)) {
                return chain.nextCall(request);
            }
            if (deadline.passed()) {
                throw new Exceeded("The request deadline passed before the next model round.");
            }
            return ScopedValue.where(CURRENT, deadline).call(() -> chain.nextCall(request));
        }
    }
}
