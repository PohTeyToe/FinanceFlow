package com.financeflow.analytics.cache;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.cache.CacheManager;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Import;
import org.springframework.data.redis.connection.RedisStandaloneConfiguration;
import org.springframework.data.redis.connection.lettuce.LettuceConnectionFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.context.junit.jupiter.SpringJUnitConfig;
import org.testcontainers.containers.GenericContainer;

import com.financeflow.analytics.config.RedisConfig;
import com.financeflow.analytics.model.Account;
import com.financeflow.analytics.model.AccountType;
import com.financeflow.analytics.repository.AccountRepository;
import com.financeflow.analytics.repository.TransactionRepository;
import com.financeflow.analytics.service.AnalyticsService;

/**
 * Every @Cacheable analytics method, called twice against real Redis with the production
 * RedisConfig: the first call writes the entry, the second must read it back as an equal DTO
 * without touching the repositories again. #20 was a 500 on the write for spending-by-category.
 */
@SpringJUnitConfig(AnalyticsRedisCacheTest.Context.class)
class AnalyticsRedisCacheTest {

    // Same major version as docker-compose.yml
    @SuppressWarnings("resource")
    static final GenericContainer<?> REDIS = new GenericContainer<>("redis:8-alpine").withExposedPorts(6379);

    static {
        REDIS.start();
    }

    @Configuration
    @Import({RedisConfig.class, AnalyticsService.class})
    static class Context {
        @Bean
        LettuceConnectionFactory redisConnectionFactory() {
            return new LettuceConnectionFactory(
                    new RedisStandaloneConfiguration(REDIS.getHost(), REDIS.getMappedPort(6379)));
        }
    }

    @Autowired
    private AnalyticsService analyticsService;

    @Autowired
    private CacheManager cacheManager;

    @Autowired
    private LettuceConnectionFactory connectionFactory;

    @MockitoBean
    private TransactionRepository transactionRepository;

    @MockitoBean
    private AccountRepository accountRepository;

    private final UUID userId = UUID.randomUUID();
    private final LocalDate start = LocalDate.of(2026, 10, 1);
    private final LocalDate end = LocalDate.of(2026, 10, 31);

    @Test
    void spendingByCategoryIsServedFromRedis() {
        when(transactionRepository.getSpendingByCategoryForUser(eq(userId), any(), any()))
                .thenReturn(List.<Object[]>of(new Object[] {"Groceries", new BigDecimal("120.50"), 3L}));
        when(transactionRepository.getTotalSpendingForUser(eq(userId), any(), any()))
                .thenReturn(new BigDecimal("241.00"));

        var first = analyticsService.getSpendingByCategory(userId, null, start, end);
        var second = analyticsService.getSpendingByCategory(userId, null, start, end);

        assertThat(second).isEqualTo(first);
        assertThat(second.getStartDate()).isEqualTo(start);
        verify(transactionRepository, times(1)).getSpendingByCategoryForUser(eq(userId), any(), any());
    }

    @Test
    void incomeVsExpensesIsServedFromRedis() {
        when(transactionRepository.getIncomeVsExpensesForUser(eq(userId), any(), any()))
                .thenAnswer(inv -> new Object[] {new BigDecimal("3000.00"), new BigDecimal("1250.75")});

        var first = analyticsService.getIncomeVsExpenses(userId, null, start, end);
        var second = analyticsService.getIncomeVsExpenses(userId, null, start, end);

        assertThat(second).isEqualTo(first);
        assertThat(second.getEndDate()).isEqualTo(end);
        verify(transactionRepository, times(1)).getIncomeVsExpensesForUser(eq(userId), any(), any());
    }

    @Test
    void monthlyTrendIsServedFromRedis() {
        when(transactionRepository.getMonthlyTrendForUser(eq(userId), any()))
                .thenReturn(List.<Object[]>of(new Object[] {2026, 11, new BigDecimal("3000.00"), new BigDecimal("1250.75")}));

        var first = analyticsService.getMonthlyTrend(userId, null, 6);
        var second = analyticsService.getMonthlyTrend(userId, null, 6);

        assertThat(second).isEqualTo(first);
        assertThat(second.getMonths()).hasSize(1);
        verify(transactionRepository, times(1)).getMonthlyTrendForUser(eq(userId), any());
    }

    @Test
    void accountSummaryIsServedFromRedis() {
        when(accountRepository.findByUserIdAndIsActiveTrue(userId)).thenReturn(List.of(Account.builder()
                .id(UUID.randomUUID())
                .userId(userId)
                .accountName("Everyday")
                .accountType(AccountType.CHECKING)
                .balance(new BigDecimal("1749.25"))
                .build()));
        when(accountRepository.getTotalBalanceByUserId(userId)).thenReturn(new BigDecimal("1749.25"));

        var first = analyticsService.getAccountSummary(userId);
        var second = analyticsService.getAccountSummary(userId);

        assertThat(second).isEqualTo(first);
        assertThat(second.getAccounts()).hasSize(1);
        verify(accountRepository, times(1)).findByUserIdAndIsActiveTrue(userId);
    }

    @ParameterizedTest
    @ValueSource(strings = {"{\"@class\":\"org.springframework.util.StopWatch\"}", "[\"java.io.File\",\"/tmp\"]"})
    void cacheEntryNamingAClassOutsideTheAllowListIsRefused(String planted) {
        String key = "planted-" + userId + "-" + planted.hashCode();
        StringRedisTemplate raw = new StringRedisTemplate(connectionFactory);
        // Anyone who can write to Redis controls the "@class" hint, so it must not name arbitrary classes
        raw.opsForValue().set("spending-by-category::" + key, planted);

        assertThatThrownBy(() -> cacheManager.getCache("spending-by-category").get(key))
                .hasStackTraceContaining("denied resolution");
    }
}
