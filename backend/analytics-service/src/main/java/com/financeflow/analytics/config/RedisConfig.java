package com.financeflow.analytics.config;

import java.time.Duration;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.cache.Cache;
import org.springframework.cache.CacheManager;
import org.springframework.cache.annotation.CachingConfigurer;
import org.springframework.cache.annotation.EnableCaching;
import org.springframework.cache.interceptor.CacheErrorHandler;
import org.springframework.cache.interceptor.SimpleCacheErrorHandler;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.data.redis.cache.RedisCacheConfiguration;
import org.springframework.data.redis.cache.RedisCacheManager;
import org.springframework.data.redis.connection.RedisConnectionFactory;
import org.springframework.data.redis.core.RedisTemplate;
import org.springframework.data.redis.serializer.GenericJacksonJsonRedisSerializer;
import org.springframework.data.redis.serializer.RedisSerializationContext;
import org.springframework.data.redis.serializer.StringRedisSerializer;

import tools.jackson.databind.jsontype.BasicPolymorphicTypeValidator;

@Configuration
@EnableCaching
@ConditionalOnProperty(name = "spring.cache.type", havingValue = "redis", matchIfMissing = true)
public class RedisConfig implements CachingConfigurer {

    private static final Logger log = LoggerFactory.getLogger(RedisConfig.class);

    /**
     * JSON values with an "@class" type hint so cached DTOs read back as their own types.
     * Whoever can write to Redis controls that hint, so it may only name the cached DTOs and the JDK
     * types they carry with a hint: ArrayList, the lists Stream.toList() returns, and BigDecimal. UUID,
     * LocalDate and the boxed numbers are final, so they carry no hint. Anything else fails to read.
     */
    private static final GenericJacksonJsonRedisSerializer JSON_SERIALIZER =
            GenericJacksonJsonRedisSerializer.builder()
                    .enableDefaultTyping(BasicPolymorphicTypeValidator.builder()
                            .allowIfSubType("com.financeflow.analytics.dto.")
                            .allowIfSubType(java.util.ArrayList.class)
                            .allowIfSubType("java.util.ImmutableCollections$")
                            .allowIfSubType(java.math.BigDecimal.class)
                            .build())
                    .enableSpringCacheNullValueSupport()
                    .build();

    @Bean
    public RedisTemplate<String, Object> redisTemplate(RedisConnectionFactory connectionFactory) {
        RedisTemplate<String, Object> template = new RedisTemplate<>();
        template.setConnectionFactory(connectionFactory);
        template.setKeySerializer(new StringRedisSerializer());
        template.setValueSerializer(JSON_SERIALIZER);
        template.setHashKeySerializer(new StringRedisSerializer());
        template.setHashValueSerializer(JSON_SERIALIZER);
        template.afterPropertiesSet();
        return template;
    }

    @Bean
    public CacheManager cacheManager(RedisConnectionFactory connectionFactory) {
        RedisCacheConfiguration defaultConfig = RedisCacheConfiguration.defaultCacheConfig()
                .entryTtl(Duration.ofMinutes(5))
                .serializeKeysWith(
                        RedisSerializationContext.SerializationPair.fromSerializer(new StringRedisSerializer()))
                .serializeValuesWith(
                        RedisSerializationContext.SerializationPair.fromSerializer(JSON_SERIALIZER))
                .disableCachingNullValues();

        RedisCacheConfiguration analyticsConfig = RedisCacheConfiguration.defaultCacheConfig()
                .entryTtl(Duration.ofMinutes(10))
                .serializeKeysWith(
                        RedisSerializationContext.SerializationPair.fromSerializer(new StringRedisSerializer()))
                .serializeValuesWith(
                        RedisSerializationContext.SerializationPair.fromSerializer(JSON_SERIALIZER))
                .disableCachingNullValues();

        RedisCacheConfiguration summaryConfig = RedisCacheConfiguration.defaultCacheConfig()
                .entryTtl(Duration.ofMinutes(3))
                .serializeKeysWith(
                        RedisSerializationContext.SerializationPair.fromSerializer(new StringRedisSerializer()))
                .serializeValuesWith(
                        RedisSerializationContext.SerializationPair.fromSerializer(JSON_SERIALIZER))
                .disableCachingNullValues();

        return RedisCacheManager.builder(connectionFactory)
                .cacheDefaults(defaultConfig)
                .withCacheConfiguration("spending-by-category", analyticsConfig)
                .withCacheConfiguration("monthly-trend", analyticsConfig)
                .withCacheConfiguration("income-vs-expenses", analyticsConfig)
                .withCacheConfiguration("account-summary", summaryConfig)
                .build();
    }

    /**
     * An entry that won't read back (refused type hint, old format) is treated as a miss: it is
     * logged and evicted, and the method runs, instead of every request failing until it expires.
     */
    @Override
    public CacheErrorHandler errorHandler() {
        return new SimpleCacheErrorHandler() {
            @Override
            public void handleCacheGetError(RuntimeException exception, Cache cache, Object key) {
                log.warn("Unreadable {} cache entry for key {}; evicting it", cache.getName(), key, exception);
                try {
                    cache.evict(key);
                } catch (RuntimeException evictFailure) {
                    log.warn("Could not evict {} cache entry for key {}", cache.getName(), key, evictFailure);
                }
            }
        };
    }
}
