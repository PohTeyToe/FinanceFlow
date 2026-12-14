package com.financeflow.assistant.bank;

import java.net.http.HttpClient;
import java.time.Duration;

import org.springframework.boot.restclient.RestClientCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.client.JdkClientHttpRequestFactory;

@Configuration
public class BankHttpConfig {

    /**
     * HTTP/1.1 with timeouts for calls to the other services. The JDK client's
     * default h2c upgrade attempt on POST bodies gets reset by some servers.
     */
    @Bean
    RestClientCustomizer bankHttpClient() {
        HttpClient http = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1)
                .connectTimeout(Duration.ofSeconds(5)).build();
        JdkClientHttpRequestFactory factory = new JdkClientHttpRequestFactory(http);
        factory.setReadTimeout(Duration.ofSeconds(30));
        return builder -> builder.requestFactory(factory);
    }
}
