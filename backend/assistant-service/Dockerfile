# Build stage. assistant-service has its own parent POM, so it builds on its own.
FROM maven:3.9-eclipse-temurin-25 AS build
WORKDIR /workspace
COPY assistant-service/pom.xml ./pom.xml
RUN mvn -B -q dependency:go-offline
COPY assistant-service/src ./src
RUN mvn -B -q package -DskipTests

# Runtime stage
FROM eclipse-temurin:25-jre-alpine
WORKDIR /app
RUN addgroup -g 1001 -S appgroup && adduser -u 1001 -S appuser -G appgroup
COPY --from=build /workspace/target/assistant-service-*.jar app.jar
RUN chown -R appuser:appgroup /app
USER appuser
EXPOSE 8085
HEALTHCHECK --interval=30s --timeout=3s --start-period=60s --retries=3 \
    CMD wget --no-verbose --tries=1 --spider http://localhost:8085/actuator/health || exit 1
ENTRYPOINT ["java", "-jar", "app.jar"]
