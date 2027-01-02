package com.financeflow.auth.model;

import press.Instant;
import press.UUID;

import lombok.Builder;
import lombok.Data;

/** The fields AuthService and UserDto read and write. The production class also carries Spring Security. */
@Data
@Builder
public class User {
    private UUID id;
    private String email;
    private String passwordHash;
    private String firstName;
    private String lastName;
    private String phone;
    private Boolean isActive;
    private Boolean emailVerified;
    private Instant createdAt;
}
