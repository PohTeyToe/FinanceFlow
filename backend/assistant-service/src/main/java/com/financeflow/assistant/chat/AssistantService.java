package com.financeflow.assistant.chat;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.LocalDate;
import java.util.Arrays;
import java.util.List;

import org.springframework.ai.chat.client.ChatClient;
import org.springframework.ai.chat.model.ChatResponse;
import org.springframework.ai.support.ToolCallbacks;
import org.springframework.ai.tool.ToolCallback;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.Resource;
import org.springframework.stereotype.Service;

import com.financeflow.assistant.bank.BankReadClient;
import com.financeflow.assistant.config.AssistantProperties;
import com.financeflow.assistant.guard.CitationChecker;
import com.financeflow.assistant.model.ChatBackend;
import com.financeflow.assistant.model.RequestDeadline;
import com.financeflow.assistant.proposal.TransferProposer;
import com.financeflow.assistant.security.AuthenticatedUser;
import com.financeflow.assistant.trace.RunTrace;
import com.financeflow.assistant.trace.TraceRecorder;

/** Runs one chat request: model plus tools, then the citation check, then the trace. */
@Service
public class AssistantService {

    private final ChatClient chatClient;
    private final ChatBackend backend;
    private final BankReadClient bank;
    private final TransferProposer proposer;
    private final TraceRecorder recorder;
    private final AssistantProperties props;
    private final Clock clock;
    private final String systemPrompt;

    public AssistantService(ChatClient chatClient, ChatBackend backend, BankReadClient bank, TransferProposer proposer,
            TraceRecorder recorder, AssistantProperties props, Clock clock,
            @Value("classpath:prompts/system.md") Resource systemPrompt) {
        this.chatClient = chatClient;
        this.backend = backend;
        this.bank = bank;
        this.proposer = proposer;
        this.recorder = recorder;
        this.props = props;
        this.clock = clock;
        try {
            this.systemPrompt = systemPrompt.getContentAsString(StandardCharsets.UTF_8);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    /** Builds the per-request tool set, wrapped so each call is recorded. Package-visible for ToolRegistryTest. */
    List<ToolCallback> toolsFor(RunContext ctx) {
        var tools = new AssistantTools(ctx, bank, proposer, recorder.mapper(), clock);
        return Arrays.stream(ToolCallbacks.from(tools))
                .<ToolCallback>map(cb -> new RecordingToolCallback(cb, ctx, recorder.mapper()))
                .toList();
    }

    public RunTrace chat(AuthenticatedUser user, String message, String title) {
        RunContext ctx = new RunContext(user, message, clock.instant());
        ChatResponse response = chatClient.prompt()
                .system(systemPrompt.replace("{today}", LocalDate.now(clock).toString()))
                .user(message)
                .toolCallbacks(toolsFor(ctx))
                .advisors(a -> a.param(RunContext.KEY, ctx)
                        .param(RequestDeadline.KEY, RequestDeadline.in(props.requestTimeout())))
                .call()
                .chatResponse();

        String text = response == null || response.getResult() == null ? ""
                : response.getResult().getOutput().getText();
        CitationChecker.Result cited = CitationChecker.check(text, ctx.returnedTransactionIds());
        cited.decisions().forEach(ctx::addGuard);

        String model = response != null && response.getMetadata() != null && response.getMetadata().getModel() != null
                && !response.getMetadata().getModel().isBlank() ? response.getMetadata().getModel() : backend.model();
        RunTrace trace = new RunTrace(ctx.id(), title == null || title.isBlank() ? defaultTitle(message) : title,
                ctx.startedAt(), backend.name(), model, props.trace() == null ? null : props.trace().dataset(), message,
                ctx.steps(), cited.answer(), cited.citations(), null);
        recorder.write(trace);
        return trace;
    }

    private static String defaultTitle(String message) {
        String m = message.strip().replaceAll("\\s+", " ");
        return m.length() <= 60 ? m : m.substring(0, 57) + "...";
    }
}
