package com.financeflow.assistant.chat;

import java.io.InterruptedIOException;
import java.util.Map;
import java.util.UUID;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.ai.model.tool.ToolCallLimitExceededException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

import com.anthropic.errors.AnthropicException;
import com.financeflow.assistant.model.ClaudeCliChatModel.ClaudeCliException;
import com.financeflow.assistant.model.RequestDeadline;

/**
 * Model back end failures. The detail (CLI stderr, raw output) is logged with a request id; the client gets a
 * generic message and the same id.
 */
@RestControllerAdvice
class ApiErrors {

    private static final Logger log = LoggerFactory.getLogger(ApiErrors.class);

    @ExceptionHandler(ClaudeCliException.class)
    ResponseEntity<Map<String, String>> cli(ClaudeCliException e) {
        return error(HttpStatus.BAD_GATEWAY, "The model back end failed. Try again later.", e);
    }

    @ExceptionHandler(RequestDeadline.Exceeded.class)
    ResponseEntity<Map<String, String>> deadline(RequestDeadline.Exceeded e) {
        return error(HttpStatus.GATEWAY_TIMEOUT, "The assistant ran out of time for this request. Try again.", e);
    }

    /** The Anthropic API refused, broke or didn't answer, or the model called tools past the limit. */
    @ExceptionHandler({ AnthropicException.class, ToolCallLimitExceededException.class })
    ResponseEntity<Map<String, String>> model(RuntimeException e) {
        for (Throwable t = e; t != null; t = t.getCause()) {
            if (t instanceof InterruptedIOException) { // includes SocketTimeoutException
                return error(HttpStatus.GATEWAY_TIMEOUT, "The model took too long to answer. Try again.", e);
            }
        }
        return error(HttpStatus.BAD_GATEWAY, "The model back end failed. Try again later.", e);
    }

    private static ResponseEntity<Map<String, String>> error(HttpStatus status, String message, Exception e) {
        String requestId = UUID.randomUUID().toString();
        log.warn("Request {} failed with {}: {}", requestId, status.value(), e.getMessage(), e);
        return ResponseEntity.status(status).body(Map.of("error", message, "requestId", requestId));
    }
}
