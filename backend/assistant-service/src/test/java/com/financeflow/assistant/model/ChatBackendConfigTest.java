package com.financeflow.assistant.model;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import org.junit.jupiter.api.Test;

class ChatBackendConfigTest {

    private final ChatBackendConfig config = new ChatBackendConfig();

    @Test
    void anthropicBackendRefusesToStartWithoutAKey() {
        assertThatThrownBy(() -> config.anthropicBackend("", "claude-sonnet-5-5"))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("ANTHROPIC_API_KEY");
        assertThatThrownBy(() -> config.anthropicBackend(null, "claude-sonnet-5-5"))
                .isInstanceOf(IllegalStateException.class);
    }

    @Test
    void anthropicBackendIsLabelledForTraces() {
        assertThat(config.anthropicBackend("sk-ant-test", "claude-sonnet-5-5"))
                .isEqualTo(new ChatBackend("anthropic-api", "claude-sonnet-5-5"));
    }
}
