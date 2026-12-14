package com.financeflow.gateway;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.cloud.gateway.route.Route;
import org.springframework.cloud.gateway.route.RouteLocator;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;

@SpringBootTest
@ActiveProfiles("test")
@TestPropertySource(properties = {
    "spring.datasource.url=",
    "spring.datasource.username=",
    "spring.datasource.password="
})
class ApiGatewayApplicationTest {

    @Autowired
    private RouteLocator routeLocator;

    @Test
    void contextLoads() {
        // Verify that the application context loads successfully
    }

    @Test
    void routesAreLoadedFromConfiguration() {
        // Routes are bound from spring.cloud.gateway.server.webflux.routes; a wrong prefix
        // is ignored silently and leaves the gateway with no routes.
        assertThat(routeLocator.getRoutes().map(Route::getId).collectList().block())
                .containsExactlyInAnyOrder(
                        "auth-service", "account-service", "transaction-service", "analytics-service");
    }
}
