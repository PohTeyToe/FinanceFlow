import source from '../engine/target/source.json' with { type: 'json' }
import { WORLDS, nameOn, serve } from './again.js'

// Again for real: the same taps in the same order, over HTTP through the controllers on PostgreSQL with the
// production schema. Accounts live in account-service and sign-ups in auth-service, so a run is for one of them.
// Payments use the machine's own test.
const SERVICES = {
  account:{ imports:`import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;`,
  more:`import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import com.financeflow.account.config.JwtAuthFilter.AuthenticatedUser;

`,
  body:`    private final UUID jo = UUID.randomUUID();
    private String savings;

    /** Jo, and for a rename or a close also the account to do it to. */
    private void start(boolean hasOne) throws Exception {
        db.update("INSERT INTO users (id, email, password_hash, first_name, last_name) VALUES (?, ?, 'x', 'Jo', 'Example')", jo, jo + "@example.test");
        if (!hasOne) return;
        open(0);
        savings = db.queryForObject("SELECT id::text FROM accounts WHERE user_id = ?", String.class, jo);
    }

    private MockHttpServletResponse send(MockHttpServletRequestBuilder request) throws Exception {
        var user = new UsernamePasswordAuthenticationToken(new AuthenticatedUser(jo, jo + "@example.test"), null, List.of());
        return http.perform(request.with(authentication(user)).contentType(MediaType.APPLICATION_JSON)).andReturn().getResponse();
    }

    /** The app sends no retry key here. This one shows that a key wouldn't help: the service doesn't read it. */
    private void open(int cents) throws Exception {
        var reply = send(post("/api/accounts").header("Idempotency-Key", "A").content(json.writeValueAsString(
                Map.of("accountType", "SAVINGS", "accountName", "Savings", "initialDeposit", BigDecimal.valueOf(cents, 2)))));
        assertThat(reply.getStatus()).isEqualTo(201);
    }

    private void rename(String name) throws Exception {
        var reply = send(put("/api/accounts/" + savings).content(json.writeValueAsString(Map.of("accountName", name))));
        assertThat(reply.getStatus()).isEqualTo(200);
        assertThat(json.readTree(reply.getContentAsString()).get("accountName").asString()).isEqualTo(name);
    }

    private void close(boolean found) throws Exception {
        var reply = send(delete("/api/accounts/" + savings));
        assertThat(reply.getStatus()).isEqualTo(found ? 204 : 404);
        if (!found) assertThat(json.readTree(reply.getContentAsString()).get("message").asString()).isEqualTo("Account not found");
    }

    /** What Jo would see on the list, and what PostgreSQL has. No opening deposit has a payment behind it. */
    private void has(String... accounts) throws Exception {
        var list = new ArrayList<String>();
        for (var row : json.readTree(send(get("/api/accounts")).getContentAsString())) {
            list.add(row.get("accountName").asString() + ":" + row.get("balance").decimalValue().movePointRight(2).intValueExact());
        }
        assertThat(list).containsExactly(accounts);
        assertThat(db.queryForList("SELECT account_name || ':' || (balance * 100)::int FROM accounts WHERE user_id = ? AND is_active ORDER BY created_at, id", String.class, jo))
                .containsExactly(accounts);
        assertThat(db.queryForObject("SELECT count(*) FROM transactions t JOIN accounts a ON a.id = t.account_id WHERE a.user_id = ?", Integer.class, jo)).isZero();
    }` },
  auth:{ imports:'import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;', more:'',
  body:`    private final String jo = UUID.randomUUID() + "@example.test";

    private void start(boolean ignored) {}

    private MockHttpServletResponse send(String path, Map<String, String> body) throws Exception {
        return http.perform(post("/api/auth/" + path).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(body))).andReturn().getResponse();
    }

    private void signUp(boolean isNew) throws Exception {
        var reply = send("register", Map.of("email", jo, "password", "made-up-password", "firstName", "Jo", "lastName", "Example"));
        assertThat(reply.getStatus()).isEqualTo(isNew ? 201 : 400);
        if (!isNew) assertThat(json.readTree(reply.getContentAsString()).get("message").asString()).isEqualTo("Email already registered");
    }

    /** How many logins Jo has, and whether signing in works. */
    private void logins(int count) throws Exception {
        assertThat(db.queryForObject("SELECT count(*) FROM users WHERE email = ?", Integer.class, jo)).isEqualTo(count);
        assertThat(send("login", Map.of("email", jo, "password", "made-up-password")).getStatus()).isEqualTo(count == 0 ? 401 : 200);
    }` }
}

export const serviceOf = ({ settings:{ act } }) => act === 's' ? 'auth' : act === 'p' ? null : 'account'

export function againJunit(runs, revision) {
  if (!/^[0-9a-f]{40}$/.test(revision)) throw Error('Missing source revision')
  const name = serviceOf(runs[0]), { imports, more, body } = SERVICES[name] ?? {}
  if (!body || runs.some(run => serviceOf(run) !== name)) throw Error('A test is for one service')
  const cases = runs.flatMap((run, i) => run.lanes.map((lane, j) => `    // ${run.path}. ${WORLDS[lane.world][+(run.settings.taps > 2)]}.
    @Test
    void run${i + 1}${'abc'[j]}() throws Exception {
${lines(run, lane).map(line => '        '+line).join('\n')}
    }`))
  return `package com.financeflow.${name}.service;

// Generated by FinanceFlow. To reproduce, use a clean clone with Docker and Java ${source.java}.
// git switch --detach ${revision}
// Put this file in backend/${name}-service/src/test/java/com/financeflow/${name}/service/
// Then run mvn -Dtest=PressAgainPostgresTest test in backend/${name}-service.
import static org.assertj.core.api.Assertions.assertThat;
${imports}

${name === 'account' ? 'import java.math.BigDecimal;\n' : ''}import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
${more && '\n'+more.trimEnd()+'\n'}
import tools.jackson.databind.ObjectMapper;

/**
 * Jo taps the same button again after no answer. Each test is one thing that could have happened to the earlier
 * taps: they never arrived, only their answers got lost, or they arrive after the last one. The test sends what
 * reached the bank in that order and checks each answer and what is saved after it.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class PressAgainPostgresTest {
    private static final String URL = startPostgres();

    // ${name}-service's other tests may run without PostgreSQL, so this asks Docker directly.
    private static String startPostgres() {
        String id = docker("run", "--rm", "-d", "-e", "POSTGRES_PASSWORD=press", "-p", "127.0.0.1::5432", "postgres:19-alpine");
        try {
            String port = docker("port", id, "5432/tcp").lines().findFirst().orElseThrow();
            String url = "jdbc:postgresql://127.0.0.1:" + port.substring(port.lastIndexOf(':') + 1) + "/postgres";
            createSchema(url);
            Runtime.getRuntime().addShutdownHook(new Thread(() -> docker("rm", "-f", id)));
            return url;
        } catch (RuntimeException e) {
            // This class never finishes loading, so a shutdown hook couldn't call docker().
            docker("rm", "-f", id);
            throw e;
        }
    }

    /** The schema FinanceFlow's own database starts with, and its rules. */
    private static void createSchema(String url) {
        long deadline = System.nanoTime() + 60_000_000_000L;
        while (true) {
            try (var connection = DriverManager.getConnection(url, "postgres", "press"); var statement = connection.createStatement()) {
                statement.execute(Files.readString(Path.of(System.getProperty("press.schema", "../init-db.sql"))));
                return;
            } catch (java.io.IOException e) {
                throw new IllegalStateException("Run this in backend/${name}-service", e);
            } catch (SQLException e) {
                if (System.nanoTime() > deadline) throw new IllegalStateException("PostgreSQL did not start", e);
                try {
                    Thread.sleep(100);
                } catch (InterruptedException stop) {
                    throw new IllegalStateException(stop);
                }
            }
        }
    }

    private static String docker(String... arguments) {
        List<String> command = new ArrayList<>(List.of("docker"));
        command.addAll(List.of(arguments));
        try {
            Process process = new ProcessBuilder(command).redirectError(ProcessBuilder.Redirect.INHERIT).start();
            String output = new String(process.getInputStream().readAllBytes(), StandardCharsets.UTF_8).strip();
            if (process.waitFor() != 0) throw new IllegalStateException("docker " + arguments[0] + " failed");
            return output;
        } catch (java.io.IOException e) {
            throw new IllegalStateException("This test needs Docker", e);
        } catch (InterruptedException e) {
            throw new IllegalStateException(e);
        }
    }

    @DynamicPropertySource
    static void settings(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", () -> URL);
        registry.add("spring.datasource.username", () -> "postgres");
        registry.add("spring.datasource.password", () -> "press");
        registry.add("spring.datasource.driver-class-name", () -> "org.postgresql.Driver");
        registry.add("spring.jpa.hibernate.ddl-auto", () -> "validate");
    }

    @Autowired MockMvc http;
    @Autowired ObjectMapper json;
    @Autowired JdbcTemplate db;
${body}

${cases.join('\n\n')}
}
`
}

function lines(run, { order, steps, gone, looked }) {
  const { act, amount } = run.settings, before = serve(run.settings, [])[0], last = order.length - 1
  const has = ({ accounts, logins }) => act === 's' ? 'logins('+logins+');' : 'has('+accounts.map(({ name, cents }) => '"'+name+':'+cents+'"').join(', ')+');'
  const sends = { o:() => 'open('+amount+');', c:({ status }) => 'close('+(status === 'closed')+');', s:({ status }) => 'signUp('+(status === 'joined')+');' }
  const code = ['start('+(act === 'c' || act === 'r' || act === 'm')+');', has(before)+(looked === 'nothing' ? ' // Jo looks. Nothing yet.' : '')]
  if (gone.length) code.push('// '+(gone.length === 1 ? 'Tap 1 never arrived.' : 'Taps 1 to '+gone.length+' never arrived.'))
  steps.forEach((step, i) => {
    code.push((sends[act] ?? (() => 'rename("'+nameOn(run.settings, step.tap)+'");'))(step)+' // tap '+step.tap+(step.heard ? ', the one Jo hears about' : ''))
    code.push(has(step)+(looked === 'there' && i === last ? ' // Jo looks. It’s there, so Jo stops.' : ''))
  })
  return code
}
