package com.financeflow.assistant.chat;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.financeflow.assistant.security.AuthenticatedUser;
import com.financeflow.assistant.trace.RunTrace;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

@RestController
@RequestMapping("/api/assistant")
public class ChatController {

    /** {@code title} is optional and only labels the recorded trace. */
    public record ChatRequest(@NotBlank @Size(max = 4000) String message, @Size(max = 120) String title) {
    }

    public record ToolCallView(String name, Object args, String result, long latencyMs) {
    }

    public record GuardView(String rule, String decision, String reason) {
    }

    public record ProposalView(UUID proposalId, UUID fromAccountId, UUID toAccountId, BigDecimal amount, String memo,
            String status, Instant expiresAt) {
    }

    public record ChatResponseBody(UUID traceId, String backend, String model, String answer, List<UUID> citations,
            List<ToolCallView> toolCalls, List<GuardView> guardDecisions, List<ProposalView> proposals) {

        static ChatResponseBody from(RunTrace t) {
            return new ChatResponseBody(t.id(), t.backend(), t.model(), t.answer(), t.citations(),
                    t.stepsOf(RunTrace.ToolCallStep.class).stream()
                            .map(s -> new ToolCallView(s.tool(), s.args(), s.result(), s.latencyMs())).toList(),
                    t.stepsOf(RunTrace.GuardStep.class).stream()
                            .map(s -> new GuardView(s.rule(), s.decision().name(), s.reason())).toList(),
                    t.stepsOf(RunTrace.ProposalStep.class).stream()
                            .map(s -> new ProposalView(s.proposalId(), s.fromAccountId(), s.toAccountId(), s.amount(),
                                    s.memo(), s.status(), s.expiresAt())).toList());
        }
    }

    private final AssistantService assistant;

    public ChatController(AssistantService assistant) {
        this.assistant = assistant;
    }

    @PostMapping("/chat")
    public ResponseEntity<ChatResponseBody> chat(@Valid @RequestBody ChatRequest request,
            @AuthenticationPrincipal AuthenticatedUser user) {
        return ResponseEntity.ok(ChatResponseBody.from(assistant.chat(user, request.message(), request.title())));
    }
}
