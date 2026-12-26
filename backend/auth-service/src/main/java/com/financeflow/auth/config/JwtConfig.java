package com.financeflow.auth.config;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.context.annotation.Configuration;
import org.springframework.validation.annotation.Validated;

import jakarta.validation.constraints.NotBlank;
import lombok.Data;

@Data
@Configuration
@ConfigurationProperties(prefix = "jwt")
@Validated
public class JwtConfig {

    /** Base64, at least 32 bytes, the same in every service. There is no default, so no service runs on a public key. */
    @NotBlank(message = "is empty: set JWT_SECRET")
    private String secret;
    private long accessTokenExpiration;
    private long refreshTokenExpiration;
}
