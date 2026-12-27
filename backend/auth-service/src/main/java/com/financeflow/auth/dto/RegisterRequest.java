package com.financeflow.auth.dto;

import java.nio.charset.StandardCharsets;

import com.fasterxml.jackson.annotation.JsonIgnore;

import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class RegisterRequest {

    /**
     * The email goes into the refresh token, which must fit a VARCHAR(500) column. In bytes, because one character
     * can take four. 120 leaves room for the longest signature and for a quoted name full of escapes.
     */
    private static final int MAX_EMAIL_BYTES = 120;

    @NotBlank(message = "Email is required")
    @Email(message = "Invalid email format")
    private String email;

    @NotBlank(message = "Password is required")
    @Size(min = 8, message = "Password must be at least 8 characters")
    private String password;

    @NotBlank(message = "First name is required")
    @Size(min = 2, max = 100, message = "First name must be between 2 and 100 characters")
    @Pattern(regexp = "[^\\x00]*", message = "A name cannot contain a null character")
    private String firstName;

    @NotBlank(message = "Last name is required")
    @Size(min = 2, max = 100, message = "Last name must be between 2 and 100 characters")
    @Pattern(regexp = "[^\\x00]*", message = "A name cannot contain a null character")
    private String lastName;

    @Size(max = 20, message = "Phone number cannot exceed 20 characters")
    @Pattern(regexp = "[^\\x00]*", message = "A phone number cannot contain a null character")
    private String phone;

    @JsonIgnore
    @AssertTrue(message = "Email is too long")
    public boolean isEmailShortEnough() {
        return email == null || email.getBytes(StandardCharsets.UTF_8).length <= MAX_EMAIL_BYTES;
    }
}
