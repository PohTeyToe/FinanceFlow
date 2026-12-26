package com.financeflow.assistant.chat;

import org.springframework.ai.chat.client.ChatClient;
import org.springframework.ai.chat.client.advisor.ToolCallingAdvisor;
import org.springframework.ai.chat.model.ChatModel;
import org.springframework.ai.model.tool.ToolCallingManager;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import com.financeflow.assistant.config.AssistantProperties;
import com.financeflow.assistant.model.RequestDeadline;

import io.micrometer.observation.ObservationRegistry;

@Configuration
public class ChatClientConfig {

    /** The model called a tool that doesn't exist. */
    static final class UnknownToolException extends RuntimeException {

        UnknownToolException(String name) {
            super("The model called an unknown tool: " + name);
        }
    }

    /**
     * Spring AI's standard tool loop (ToolCallingAdvisor + DefaultToolCallingManager)
     * with a cap on total tool calls per request. Inside the loop, once per model round: the request deadline and
     * the model-step recorder.
     */
    @Bean
    ChatClient assistantChatClient(ChatModel chatModel, AssistantProperties props) {
        // Spring AI asks the fallback only for a name that isn't one of the request's tools. This one runs nothing:
        // it turns a made-up name into a model failure that ApiErrors can tell from a bug.
        ToolCallingManager manager = ToolCallingManager.builder().maxTotalToolCalls(props.maxToolCalls())
                .resolutionFallbackEnabled(true)
                .toolCallbackResolver(name -> {
                    throw new UnknownToolException(name);
                })
                .build();
        return ChatClient.builder(chatModel, ObservationRegistry.NOOP, null, null,
                        ToolCallingAdvisor.builder().toolCallingManager(manager))
                .defaultAdvisors(new RequestDeadline.Advisor(), new ModelStepAdvisor())
                .build();
    }
}
