package com.financeflow.auth.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.postgresql.PostgreSQLContainer;

import com.financeflow.auth.repository.UserRepository;

import tools.jackson.databind.ObjectMapper;

/** Sign-ups for one email arriving together: one account, and the usual answer for everyone else. */
@SpringBootTest
@AutoConfigureMockMvc
class RegisterRacePostgresTest {

    private static final int SIGN_UPS = 50;

    // Same major version as docker-compose.yml
    private static final PostgreSQLContainer POSTGRES = new PostgreSQLContainer("postgres:19-alpine");

    static {
        POSTGRES.start();
    }

    @DynamicPropertySource
    static void postgresProperties(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", POSTGRES::getJdbcUrl);
        registry.add("spring.datasource.username", POSTGRES::getUsername);
        registry.add("spring.datasource.password", POSTGRES::getPassword);
        registry.add("spring.datasource.driver-class-name", POSTGRES::getDriverClassName);
    }

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private JdbcTemplate jdbc;

    @Test
    @DisplayName("Fifty sign-ups at once with one email make one account, and the rest hear it is taken")
    void simultaneousSignUps() throws Exception {
        for (int round = 0; round < 3; round++) {
            String email = "race" + round + "@example.com";
            long before = userRepository.count();

            List<MockHttpServletResponse> answers = registerTogether(Collections.nCopies(SIGN_UPS, email));

            assertOneCreatedAndTheRestTaken(answers);
            assertThat(userRepository.count()).isEqualTo(before + 1);
        }
    }

    @Test
    @DisplayName("An email that differs only in capitals is the same email")
    void capitalsDoNotMakeANewEmail() throws Exception {
        List<MockHttpServletResponse> answers = new ArrayList<>();
        for (String email : List.of("capitals@example.com", "Capitals@Example.com")) {
            answers.add(register(email, "Test"));
        }

        assertOneCreatedAndTheRestTaken(answers);
    }

    @Test
    void aNullCharacterInThePhoneNumberIsAValidationError() throws Exception {
        long before = userRepository.count();
        var request = Map.of("email", "phone@example.com", "password", "securePassword123",
                "firstName", "Test", "lastName", "User", "phone", "555\u00000123");
        var answer = mockMvc.perform(post("/api/auth/register").contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(request))).andReturn().getResponse();
        assertThat(answer.getStatus()).isEqualTo(400);
        assertThat(answer.getContentAsString()).contains("null character");
        assertThat(userRepository.count()).isEqualTo(before);
    }

    @Test
    @DisplayName("A null character in a name is refused before it reaches PostgreSQL")
    void nullCharactersAreNotATakenEmail() throws Exception {
        long before = userRepository.count();
        MockHttpServletResponse answer = register("zero@example.com", "Ze\u0000ro");

        assertThat(answer.getStatus()).isEqualTo(400);
        assertThat(answer.getContentAsString()).contains("null character").doesNotContain("already registered");
        assertThat(userRepository.count()).isEqualTo(before);
    }

    @Test
    @DisplayName("Another broken rule on the users table is not reported as a taken email either")
    void otherConstraintsAreNotATakenEmail() throws Exception {
        jdbc.execute("ALTER TABLE users ADD CONSTRAINT no_robots CHECK (first_name <> 'Robot')");
        try {
            MockHttpServletResponse answer = register("robot@example.com", "Robot");

            assertThat(answer.getStatus()).isEqualTo(500);
            assertThat(answer.getContentAsString()).doesNotContain("already registered");
        } finally {
            jdbc.execute("ALTER TABLE users DROP CONSTRAINT no_robots");
        }
    }

    @Test
    @DisplayName("Capitals are folded the same way whatever language the server runs in")
    void capitalsFoldTheSameInTurkish() throws Exception {
        Locale before = Locale.getDefault();
        Locale.setDefault(Locale.of("tr"));
        try {
            assertThat(register("ISMAIL@EXAMPLE.COM", "Test").getContentAsString())
                    .contains("\"email\":\"ismail@example.com\"");
            assertThat(mockMvc.perform(post("/api/auth/login").contentType(MediaType.APPLICATION_JSON)
                            .content("{\"email\":\"ISMAIL@EXAMPLE.COM\",\"password\":\"securePassword123\"}"))
                    .andReturn().getResponse().getStatus()).isEqualTo(200);
        } finally {
            Locale.setDefault(before);
        }
    }

    private void assertOneCreatedAndTheRestTaken(List<MockHttpServletResponse> answers) throws Exception {
        assertThat(answers).filteredOn(answer -> answer.getStatus() == 201).hasSize(1);
        for (MockHttpServletResponse answer : answers) {
            if (answer.getStatus() != 201) {
                assertThat(answer.getStatus()).isEqualTo(400);
                assertThat(objectMapper.readTree(answer.getContentAsString()).get("message").asString())
                        .isEqualTo("Email already registered");
            }
        }
    }

    private List<MockHttpServletResponse> registerTogether(List<String> emails) throws Exception {
        CountDownLatch start = new CountDownLatch(1);
        try (ExecutorService pool = Executors.newFixedThreadPool(emails.size())) {
            List<Future<MockHttpServletResponse>> pending = new ArrayList<>();
            for (String email : emails) {
                pending.add(pool.submit(() -> {
                    start.await();
                    return register(email, "Test");
                }));
            }
            start.countDown();
            List<MockHttpServletResponse> answers = new ArrayList<>();
            for (Future<MockHttpServletResponse> answer : pending) {
                answers.add(answer.get());
            }
            return answers;
        }
    }

    private MockHttpServletResponse register(String email, String firstName) throws Exception {
        return mockMvc.perform(post("/api/auth/register").contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("email", email, "password", "securePassword123",
                                "firstName", firstName, "lastName", "User"))))
                .andReturn().getResponse();
    }
}
