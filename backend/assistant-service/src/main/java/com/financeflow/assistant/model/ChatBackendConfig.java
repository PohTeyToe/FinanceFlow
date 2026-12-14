package com.financeflow.assistant.model;

import java.time.Clock;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import com.financeflow.assistant.config.AssistantProperties;

import tools.jackson.databind.json.JsonMapper;

/**
 * Picks the ChatModel back end from {@code spring.ai.model.chat}, the same
 * switch Spring AI's own auto-configuration reads:
 * <ul>
 * <li>{@code anthropic} (default): Spring AI's AnthropicChatModel. Refuses to start without an API key, so the
 * service never calls api.anthropic.com unauthenticated.</li>
 * <li>{@code claude-cli}: {@link ClaudeCliChatModel}, on the owner's Claude subscription.</li>
 * <li>anything else (tests use {@code scripted}): the application provides its own ChatModel and ChatBackend.</li>
 * </ul>
 */
@Configuration
public class ChatBackendConfig {

    @Bean
    @ConditionalOnProperty(name = "spring.ai.model.chat", havingValue = "anthropic", matchIfMissing = true)
    ChatBackend anthropicBackend(@Value("${spring.ai.anthropic.api-key:}") String apiKey,
            @Value("${spring.ai.anthropic.chat.options.model}") String model) {
        if (apiKey == null || apiKey.isBlank()) {
            throw new IllegalStateException("spring.ai.model.chat=anthropic needs ANTHROPIC_API_KEY. "
                    + "Set it, or run with ASSISTANT_BACKEND=claude-cli to use the Claude Code CLI instead.");
        }
        return new ChatBackend("anthropic-api", model);
    }

    @Bean
    @ConditionalOnProperty(name = "spring.ai.model.chat", havingValue = "claude-cli")
    ClaudeCliChatModel claudeCliChatModel(AssistantProperties props) {
        return new ClaudeCliChatModel(props.cli(), JsonMapper.builder().build());
    }

    @Bean
    @ConditionalOnProperty(name = "spring.ai.model.chat", havingValue = "claude-cli")
    ChatBackend claudeCliBackend(AssistantProperties props) {
        return new ChatBackend("claude-cli", props.cli().model());
    }

    @Bean
    Clock clock() {
        return Clock.systemUTC();
    }
}
