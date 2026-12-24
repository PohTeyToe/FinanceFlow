package com.financeflow.gateway;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.util.Map;
import java.util.TreeSet;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;

import io.github.resilience4j.circuitbreaker.CircuitBreaker;
import io.github.resilience4j.circuitbreaker.CircuitBreakerConfig;
import io.github.resilience4j.circuitbreaker.CircuitBreakerRegistry;
import io.github.resilience4j.timelimiter.TimeLimiterRegistry;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * Timed out models Resilience4j in the browser. This runs the same calls through the version and
 * the settings the gateway starts with, and compares every permission, state and count of answers.
 */
@SpringBootTest(properties = "jwt.secret=cHJlc3MtdGVzdC1vbmx5LXNlY3JldC1wcmVzcy10ZXN0LW9ubHktc2VjcmV0")
class PressBreakerTest {
    private static final String NAME = "transactionServiceCircuitBreaker";
    private static final Map<String, CircuitBreaker.State> STATES = Map.of("closed", CircuitBreaker.State.CLOSED,
            "open", CircuitBreaker.State.OPEN, "testing", CircuitBreaker.State.HALF_OPEN);

    @Autowired CircuitBreakerRegistry breakers;
    @Autowired TimeLimiterRegistry limiters;

    @Test
    void theBrowserAgreesWithResilience4j() throws Exception {
        JsonNode input;
        try (var file = getClass().getResourceAsStream("/press-breaker.json")) {
            input = JsonMapper.shared().readTree(file);
        }
        JsonNode limits = input.get("limits");
        CircuitBreakerConfig config = breakers.circuitBreaker(NAME).getCircuitBreakerConfig();
        assertThat(limiters.timeLimiter(NAME).getTimeLimiterConfig().getTimeoutDuration()).isEqualTo(Duration.ofSeconds(limits.get("timeout").asInt()));
        assertThat(config.getSlidingWindowType()).isEqualTo(CircuitBreakerConfig.SlidingWindowType.COUNT_BASED);
        assertThat(config.getWaitIntervalFunctionInOpenState().apply(1)).isEqualTo(limits.get("wait").asLong() * 1000);
        assertThat(config.isAutomaticTransitionFromOpenToHalfOpenEnabled()).isTrue();
        assertThat(config.getSlowCallDurationThreshold()).isGreaterThan(Duration.ofSeconds(limits.get("timeout").asInt()));

        // The trace says when the breaker tests itself, so its own clock stays out of it.
        config = CircuitBreakerConfig.from(config).automaticTransitionFromOpenToHalfOpenEnabled(false)
                .waitDurationInOpenState(Duration.ofHours(1)).build();
        var seen = new TreeSet<String>();
        int number = 0;
        for (JsonNode trace : input.get("traces")) {
            CircuitBreaker breaker = CircuitBreaker.of("trace" + number, config);
            int step = 0;
            for (JsonNode event : trace) {
                String at = "trace " + number + ", step " + step++, before = breaker.getState().name(), name = event.get("step").asString();
                switch (name) {
                    case "call" -> assertThat(breaker.tryAcquirePermission()).as(at).isEqualTo(event.get("allowed").asBoolean());
                    case "answer" -> breaker.onSuccess(1, TimeUnit.MILLISECONDS);
                    // What Spring Cloud's breaker does when its time limit cancels the call.
                    case "timeout" -> {
                        breaker.releasePermission();
                        breaker.onError(limits.get("timeout").asLong(), TimeUnit.SECONDS, new TimeoutException());
                    }
                    case "test" -> breaker.transitionToHalfOpenState();
                    default -> throw new IllegalStateException(name);
                }
                assertThat(breaker.getState()).as(at).isEqualTo(STATES.get(event.get("state").asString()));
                assertThat(breaker.getMetrics().getNumberOfBufferedCalls()).as(at + ", answers").isEqualTo(event.get("calls").asInt());
                assertThat(breaker.getMetrics().getNumberOfFailedCalls()).as(at + ", timed out").isEqualTo(event.get("failed").asInt());
                if (!before.equals(breaker.getState().name())) seen.add(before + " to " + breaker.getState());
            }
            number++;
        }
        assertThat(number).isGreaterThan(1000);
        assertThat(seen).containsExactly("CLOSED to OPEN", "HALF_OPEN to CLOSED", "HALF_OPEN to OPEN", "OPEN to HALF_OPEN");
    }
}
