package com.financeflow.assistant.support;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.function.Function;

import org.springframework.ai.chat.messages.AssistantMessage;
import org.springframework.ai.chat.messages.Message;
import org.springframework.ai.chat.messages.ToolResponseMessage;
import org.springframework.ai.chat.metadata.ChatResponseMetadata;
import org.springframework.ai.chat.model.ChatModel;
import org.springframework.ai.chat.model.ChatResponse;
import org.springframework.ai.chat.model.Generation;
import org.springframework.ai.chat.prompt.ChatOptions;
import org.springframework.ai.chat.prompt.Prompt;
import org.springframework.ai.model.tool.ToolCallingChatOptions;

/**
 * A fake ChatModel that plays back a script, one entry per model round, and
 * keeps every prompt it was sent. Spring AI's real tool loop runs between
 * rounds, so the tools, guards and HTTP calls are the production code.
 */
public final class ScriptedChatModel implements ChatModel {

    private final List<Function<Prompt, AssistantMessage>> script = new CopyOnWriteArrayList<>();
    private final List<Prompt> prompts = new CopyOnWriteArrayList<>();

    public void reset(List<Function<Prompt, AssistantMessage>> rounds) {
        script.clear();
        script.addAll(rounds);
        prompts.clear();
    }

    public List<Prompt> prompts() {
        return List.copyOf(prompts);
    }

    @Override
    public ChatOptions getOptions() {
        return ToolCallingChatOptions.builder().model("scripted").build();
    }

    @Override
    public ChatResponse call(Prompt prompt) {
        int round = prompts.size();
        prompts.add(prompt);
        if (round >= script.size()) {
            throw new IllegalStateException("Script has no round " + (round + 1));
        }
        return new ChatResponse(List.of(new Generation(script.get(round).apply(prompt))),
                ChatResponseMetadata.builder().model("scripted").build());
    }

    // ---- helpers to write scripts ----

    public static Function<Prompt, AssistantMessage> callTool(String name, String jsonArgs) {
        return p -> AssistantMessage.builder().content("")
                .toolCalls(List.of(new AssistantMessage.ToolCall("call_" + UUID.randomUUID(), "function", name, jsonArgs)))
                .build();
    }

    public static Function<Prompt, AssistantMessage> answer(String text) {
        return p -> AssistantMessage.builder().content(text).build();
    }

    public static Function<Prompt, AssistantMessage> answer(Function<Prompt, String> text) {
        return p -> AssistantMessage.builder().content(text.apply(p)).build();
    }

    /** The data the given tool returned in this prompt's history, as the model saw it. */
    public static List<String> toolResults(Prompt prompt, String toolName) {
        List<String> out = new ArrayList<>();
        for (Message m : prompt.getInstructions()) {
            if (m instanceof ToolResponseMessage t) {
                t.getResponses().stream().filter(r -> r.name().equals(toolName))
                        .forEach(r -> out.add(r.responseData()));
            }
        }
        return out;
    }
}
