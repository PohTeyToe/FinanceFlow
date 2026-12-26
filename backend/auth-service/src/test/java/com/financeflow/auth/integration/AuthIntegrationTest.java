package com.financeflow.auth.integration;

import java.util.Map;

import com.financeflow.auth.dto.LoginRequest;
import com.financeflow.auth.dto.RegisterRequest;
import com.financeflow.auth.model.User;
import com.financeflow.auth.repository.RefreshTokenRepository;
import com.financeflow.auth.repository.UserRepository;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.ResultActions;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Integration tests for the auth service.
 * Uses the full Spring context with H2 in-memory database.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class AuthIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private PasswordEncoder passwordEncoder;

    @Autowired
    private RefreshTokenRepository refreshTokenRepository;

    @BeforeEach
    void setUp() {
        refreshTokenRepository.deleteAll();
        userRepository.deleteAll();
    }

    @Test
    @DisplayName("Full auth flow: register -> login -> access protected endpoint with token")
    void fullAuthFlow_registerLoginAndAccessProtectedEndpoint() throws Exception {
        // 1. Register a new user
        RegisterRequest registerRequest = RegisterRequest.builder()
                .email("integration@test.com")
                .password("securePassword123")
                .firstName("Integration")
                .lastName("Test")
                .phone("+1-555-9999")
                .build();

        MvcResult registerResult = mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(registerRequest)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.accessToken").isNotEmpty())
                .andExpect(jsonPath("$.refreshToken").isNotEmpty())
                .andExpect(jsonPath("$.tokenType").value("Bearer"))
                .andExpect(jsonPath("$.user.email").value("integration@test.com"))
                .andExpect(jsonPath("$.user.firstName").value("Integration"))
                .andReturn();

        // 2. Login with the registered credentials
        LoginRequest loginRequest = LoginRequest.builder()
                .email("integration@test.com")
                .password("securePassword123")
                .build();

        MvcResult loginResult = mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(loginRequest)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.accessToken").isNotEmpty())
                .andExpect(jsonPath("$.user.email").value("integration@test.com"))
                .andReturn();

        // 3. Extract the access token
        String responseBody = loginResult.getResponse().getContentAsString();
        JsonNode jsonNode = objectMapper.readTree(responseBody);
        String accessToken = jsonNode.get("accessToken").asString();

        assertThat(accessToken).isNotBlank();

        // 4. Access protected /me endpoint with the token
        mockMvc.perform(get("/api/auth/me")
                        .header("Authorization", "Bearer " + accessToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.email").value("integration@test.com"))
                .andExpect(jsonPath("$.firstName").value("Integration"))
                .andExpect(jsonPath("$.lastName").value("Test"));
    }

    @Test
    @DisplayName("Refresh token is refused on protected endpoints but still works on /refresh (#28)")
    void refreshToken_onlyWorksOnRefreshEndpoint() throws Exception {
        RegisterRequest registerRequest = RegisterRequest.builder()
                .email("tokentype@test.com")
                .password("securePassword123")
                .firstName("Token")
                .lastName("Type")
                .build();

        MvcResult registerResult = mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(registerRequest)))
                .andExpect(status().isCreated())
                .andReturn();
        JsonNode tokens = objectMapper.readTree(registerResult.getResponse().getContentAsString());
        String accessToken = tokens.get("accessToken").asString();
        String refreshToken = tokens.get("refreshToken").asString();

        mockMvc.perform(get("/api/auth/me").header("Authorization", "Bearer " + refreshToken))
                .andExpect(status().isUnauthorized());

        mockMvc.perform(get("/api/auth/me").header("Authorization", "Bearer " + accessToken))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/auth/refresh")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("refreshToken", refreshToken))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.accessToken").isNotEmpty());
    }

    @Test
    @DisplayName("Register with duplicate email returns 400")
    void register_duplicateEmail_returns400() throws Exception {
        RegisterRequest request = RegisterRequest.builder()
                .email("duplicate@test.com")
                .password("securePassword123")
                .firstName("First")
                .lastName("User")
                .build();

        // First registration succeeds
        mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isCreated());

        // Second registration with same email fails
        mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isBadRequest());
    }

    @Test
    @DisplayName("Login with wrong password returns 401")
    void login_wrongPassword_returns401() throws Exception {
        // Register first
        RegisterRequest registerRequest = RegisterRequest.builder()
                .email("wrongpass@test.com")
                .password("correctPassword123")
                .firstName("Wrong")
                .lastName("Pass")
                .build();

        mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(registerRequest)))
                .andExpect(status().isCreated());

        // Login with wrong password
        LoginRequest loginRequest = LoginRequest.builder()
                .email("wrongpass@test.com")
                .password("wrongPassword123")
                .build();

        mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(loginRequest)))
                .andExpect(status().isUnauthorized());
    }

    @Test
    @DisplayName("Accessing protected endpoint without token returns 401")
    void protectedEndpoint_noToken_returns401() throws Exception {
        mockMvc.perform(get("/api/auth/me"))
                .andExpect(status().isUnauthorized());
    }

    /** The test key is 64 bytes, which gives the longest signature. */
    @Test
    @DisplayName("Emails up to the limit can register and sign in, longer ones get a 400")
    void longEmails() throws Exception {
        String longest = "a".repeat(64) + "@" + "b".repeat(51) + ".com";
        assertThat(longest).hasSize(120);
        register(longest).andExpect(status().isCreated());
        login(longest).andExpect(status().isOk());

        register("a" + longest.substring(1).replace(".com", "b.com")).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value("Email is too long"));
        // 85 characters, but three bytes for most of them
        register("\u4e2d".repeat(60) + "@example.com").andExpect(status().isBadRequest());
    }

    /** Quotes and backslashes double in JSON, so this is the longest token a permitted email can make. */
    @Test
    @DisplayName("The most awkward email within the limit still fits the column")
    void awkwardEmailFits() throws Exception {
        String awkward = "\"" + "\\\"".repeat(31) + "\"@" + "b".repeat(51) + ".com";
        assertThat(awkward).hasSize(120);
        register(awkward).andExpect(status().isCreated());
        assertThat(refreshTokenRepository.findAll()).allMatch(t -> t.getToken().length() <= 500);
    }

    /** Registration had no limit before, and 185 characters is the longest that could sign in with this key. */
    @Test
    @DisplayName("A customer who registered with a long email before the limit can still sign in and refresh")
    void existingLongEmailStillWorks() throws Exception {
        String old = "a".repeat(64) + "@" + "b".repeat(60) + "." + "c".repeat(55) + ".com";
        assertThat(old).hasSize(185);
        userRepository.save(User.builder().email(old).passwordHash(passwordEncoder.encode("securePassword123"))
                .firstName("Old").lastName("Customer").isActive(true).emailVerified(false).build());

        String body = login(old).andExpect(status().isOk()).andReturn().getResponse().getContentAsString();

        mockMvc.perform(post("/api/auth/refresh").contentType(MediaType.APPLICATION_JSON).content(objectMapper
                        .writeValueAsString(Map.of("refreshToken", objectMapper.readTree(body).get("refreshToken").asString()))))
                .andExpect(status().isOk());
    }

    private ResultActions register(String email) throws Exception {
        return mockMvc.perform(post("/api/auth/register").contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(Map.of("email", email, "password", "securePassword123",
                        "firstName", "Long", "lastName", "Email"))));
    }

    private ResultActions login(String email) throws Exception {
        return mockMvc.perform(post("/api/auth/login").contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(Map.of("email", email, "password", "securePassword123"))));
    }
}
