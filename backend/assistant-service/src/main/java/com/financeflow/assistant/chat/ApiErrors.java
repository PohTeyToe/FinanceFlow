package com.financeflow.assistant.chat;

import java.util.Map;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

import com.financeflow.assistant.model.ClaudeCliChatModel.ClaudeCliException;

@RestControllerAdvice
class ApiErrors {

    @ExceptionHandler(ClaudeCliException.class)
    ResponseEntity<Map<String, String>> cli(ClaudeCliException e) {
        return ResponseEntity.status(HttpStatus.BAD_GATEWAY).body(Map.of("error", "Model back end failed: " + e.getMessage()));
    }
}
