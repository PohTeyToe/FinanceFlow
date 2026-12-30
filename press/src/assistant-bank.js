// The bank behind the assistant's downloaded tests: transaction-service in its own process, on the same
// PostgreSQL as assistant-service, with the production schema.
export const BANK_FIELDS = `    private static final Duration READ_TIMEOUT = Duration.ofSeconds(3);
    private static final PostgreSQLContainer POSTGRES = new PostgreSQLContainer("postgres:19-alpine")
            .withCopyFileToContainer(MountableFile.forHostPath(System.getProperty("press.schema", "../init-db.sql")),
                    "/docker-entrypoint-initdb.d/init-db.sql");
    private static final HttpClient HTTP = HttpClient.newHttpClient();
    private static Process bank;
    private static String bankUrl;`

export const BANK_MEMBERS = `    static {
        POSTGRES.start();
        // The production schema ties accounts to users and comes with demo payments. The assistant's
        // fixtures reset the accounts and add their own.
        try (var db = DriverManager.getConnection(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword());
                var insert = db.prepareStatement("INSERT INTO users (id, email, password_hash, first_name, last_name) VALUES (?::uuid, ?, 'none', 'Made', 'Up')")) {
            db.createStatement().executeUpdate("DELETE FROM transactions");
            for (int i = 1; i <= 3; i++) {
                insert.setString(1, "5eed0000-0000-4000-8000-00000000000" + i);
                insert.setString(2, "press-" + i + "@example.test");
                insert.executeUpdate();
            }
        } catch (java.sql.SQLException e) {
            throw new ExceptionInInitializerError(e);
        }
    }

    @DynamicPropertySource
    static void settings(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", POSTGRES::getJdbcUrl);
        registry.add("spring.datasource.username", POSTGRES::getUsername);
        registry.add("spring.datasource.password", POSTGRES::getPassword);
        registry.add("assistant.services.read-timeout", READ_TIMEOUT::toString);
    }

    @BeforeAll
    static void startBank() throws Exception {
        File jar = new File(System.getProperty("press.bank", "../transaction-service/target/transaction-service-1.0.0-SNAPSHOT.jar"));
        assertThat(jar).as("Build it first: mvn -pl transaction-service -DskipTests package").exists();
        int port;
        try (ServerSocket free = new ServerSocket(0)) {
            port = free.getLocalPort();
        }
        bankUrl = "http://localhost:" + port;
        File log = new File("target/press-bank.log");
        var builder = new ProcessBuilder(System.getProperty("java.home") + "/bin/java", "-Xmx384m", "-jar", jar.getPath(), "--server.port=" + port)
                .redirectErrorStream(true).redirectOutput(log);
        builder.environment().putAll(Map.of("JWT_SECRET", SECRET, "SPRING_DATASOURCE_URL", POSTGRES.getJdbcUrl(),
                "SPRING_DATASOURCE_USERNAME", POSTGRES.getUsername(), "SPRING_DATASOURCE_PASSWORD", POSTGRES.getPassword()));
        bank = builder.start();
        long deadline = System.nanoTime() + 90_000_000_000L;
        while (true) {
            assertThat(bank.isAlive()).as("transaction-service, see " + log).isTrue();
            try {
                HTTP.send(HttpRequest.newBuilder(URI.create(bankUrl + "/api/transactions")).build(), HttpResponse.BodyHandlers.discarding());
                return;
            } catch (IOException e) {
                if (System.nanoTime() > deadline) throw new IllegalStateException("transaction-service did not start, see " + log, e);
                Thread.sleep(200);
            }
        }
    }

    @AfterAll
    static void stopBank() throws Exception {
        if (bank != null) bank.destroyForcibly().waitFor();
    }`
