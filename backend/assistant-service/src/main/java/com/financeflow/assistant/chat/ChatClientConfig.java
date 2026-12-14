package com.financeflow.assistant.chat;

import org.springframework.ai.chat.client.ChatClient;
import org.springframework.ai.chat.client.advisor.ToolCallingAdvisor;
import org.springframework.ai.chat.model.ChatModel;
import org.springframework.ai.model.tool.ToolCallingManager;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import com.financeflow.assistant.config.AssistantProperties;

import io.micrometer.observation.ObservationRegistry;

@Configuration
public class ChatClientConfig {

    /**
     * Spring AI's standard tool loop (ToolCallingAdvisor + DefaultToolCallingManager)
     * with a cap on total tool calls per request, plus the model-step recorder inside the loop.
     */
    @Bean
    ChatClient assistantChatClient(ChatModel chatModel, AssistantProperties props) {
        ToolCallingManager manager = ToolCallingManager.builder().maxTotalToolCalls(props.maxToolCalls()).build();
        return ChatClient.builder(chatModel, ObservationRegistry.NOOP, null, null,
                        ToolCallingAdvisor.builder().toolCallingManager(manager))
                .defaultAdvisors(new ModelStepAdvisor())
                .build();
    }
}
