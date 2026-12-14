package com.financeflow.assistant.chat;

import java.util.List;

import org.springframework.ai.chat.client.ChatClientRequest;
import org.springframework.ai.chat.client.ChatClientResponse;
import org.springframework.ai.chat.client.advisor.ToolCallingAdvisor;
import org.springframework.ai.chat.client.advisor.api.CallAdvisor;
import org.springframework.ai.chat.client.advisor.api.CallAdvisorChain;
import org.springframework.ai.chat.messages.AssistantMessage;

import com.financeflow.assistant.trace.RunTrace;

/**
 * Sits inside the tool-calling loop (ordered after {@link ToolCallingAdvisor}),
 * so it sees every model round and records its text, requested tools and latency.
 */
final class ModelStepAdvisor implements CallAdvisor {

    static final int ORDER = ToolCallingAdvisor.DEFAULT_ORDER + 100;

    @Override
    public String getName() {
        return "model-step-recorder";
    }

    @Override
    public int getOrder() {
        return ORDER;
    }

    @Override
    public ChatClientResponse adviseCall(ChatClientRequest request, CallAdvisorChain chain) {
        long start = System.nanoTime();
        ChatClientResponse response = chain.nextCall(request);
        if (request.context().get(RunContext.KEY) instanceof RunContext ctx) {
            long ms = (System.nanoTime() - start) / 1_000_000;
            var cr = response.chatResponse();
            AssistantMessage out = cr == null || cr.getResult() == null ? null : cr.getResult().getOutput();
            String text = out == null || out.getText() == null ? "" : out.getText();
            List<String> tools = out == null ? List.of() : out.getToolCalls().stream().map(AssistantMessage.ToolCall::name).toList();
            ctx.addStep(new RunTrace.ModelStep(text, tools, ms));
        }
        return response;
    }
}
