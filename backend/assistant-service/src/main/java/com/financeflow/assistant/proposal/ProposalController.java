package com.financeflow.assistant.proposal;

import java.util.UUID;

import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.financeflow.assistant.security.AuthenticatedUser;

/** The person's side of a proposal. These endpoints are not tools. */
@RestController
@RequestMapping("/api/assistant/proposals")
public class ProposalController {

    private final ProposalConfirmationService service;

    public ProposalController(ProposalConfirmationService service) {
        this.service = service;
    }

    @PostMapping("/{id}/confirm")
    public ResponseEntity<ProposalConfirmationService.Decision> confirm(@PathVariable UUID id,
            @AuthenticationPrincipal AuthenticatedUser user) {
        var d = service.confirm(user, id);
        return ResponseEntity.status(d.status()).body(d);
    }

    @PostMapping("/{id}/reject")
    public ResponseEntity<ProposalConfirmationService.Decision> reject(@PathVariable UUID id,
            @AuthenticationPrincipal AuthenticatedUser user) {
        var d = service.reject(user, id);
        return ResponseEntity.status(d.status()).body(d);
    }
}
