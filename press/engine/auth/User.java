package com.financeflow.auth.model;

import press.Instant;
import press.UUID;

import lombok.Data;

/** The fields AuthService and UserDto read. The production class also carries Spring Security. */
@Data
public class User {
    private final UUID id;
    private final String email;
    private String firstName;
    private String lastName;
    private String phone;
    private Instant createdAt;
}
