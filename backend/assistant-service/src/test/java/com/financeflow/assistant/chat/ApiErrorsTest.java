package com.financeflow.assistant.chat;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;

import com.financeflow.assistant.model.ClaudeCliChatModel.ClaudeCliException;
import com.financeflow.assistant.support.IntegrationTestBase;

import tools.jackson.databind.JsonNode;

/** Back end failures reach the client as a generic message and a request id; the detail stays in the log. */
class ApiErrorsTest extends IntegrationTestBase {

    private static final String DETAIL = "claude CLI exited 1: stderr with /home/owner/.claude/credentials and raw output";

    @Test
    void cliFailureDetailIsNotSentToTheClient() throws Exception {
        model.reset(List.of(p -> {
            throw new ClaudeCliException(DETAIL);
        }));

        var res = mvc.perform(MockMvcRequestBuilders.post("/api/assistant/chat")
                .header(HttpHeaders.AUTHORIZATION, bearer(mayaToken)).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("message", "hi")))).andReturn().getResponse();

        assertThat(res.getStatus()).isEqualTo(502);
        JsonNode body = json.readTree(res.getContentAsString());
        assertThat(res.getContentAsString()).doesNotContain("stderr").doesNotContain("credentials")
                .doesNotContain("exited");
        assertThat(body.path("error").asString()).isNotBlank();
        assertThat(body.path("requestId").asString()).matches("[0-9a-f-]{36}");
    }

    @Test
    void requestDeadlineIs504WithoutDetail() throws Exception {
        model.reset(List.of(p -> {
            throw new com.financeflow.assistant.model.RequestDeadline.Exceeded("deadline passed while running the CLI");
        }));

        var res = mvc.perform(MockMvcRequestBuilders.post("/api/assistant/chat")
                .header(HttpHeaders.AUTHORIZATION, bearer(mayaToken)).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("message", "hi")))).andReturn().getResponse();

        assertThat(res.getStatus()).isEqualTo(504);
        assertThat(res.getContentAsString()).doesNotContain("CLI").contains("requestId");
    }
}
