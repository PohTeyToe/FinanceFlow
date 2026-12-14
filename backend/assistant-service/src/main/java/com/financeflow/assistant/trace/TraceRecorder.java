package com.financeflow.assistant.trace;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Optional;
import java.util.UUID;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import com.financeflow.assistant.config.AssistantProperties;

import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;

/**
 * Writes each run to {@code <assistant.trace.dir>/<id>.json}. With no dir set,
 * recording is off and nothing touches the disk.
 */
@Component
public class TraceRecorder {

    private static final Logger log = LoggerFactory.getLogger(TraceRecorder.class);

    private final Path dir;
    private final ObjectMapper mapper;

    public TraceRecorder(AssistantProperties props) {
        this.dir = props.trace() == null ? null : props.trace().dir();
        this.mapper = JsonMapper.builder().build();
    }

    public boolean enabled() {
        return dir != null && !dir.toString().isBlank();
    }

    public void write(RunTrace trace) {
        if (!enabled()) {
            return;
        }
        try {
            Files.createDirectories(dir);
            Files.writeString(file(trace.id()), mapper.writerWithDefaultPrettyPrinter().writeValueAsString(trace) + "\n");
        } catch (IOException e) {
            log.warn("Could not write trace {}: {}", trace.id(), e.getMessage());
        }
    }

    public Optional<RunTrace> read(UUID id) {
        if (!enabled() || id == null || !Files.exists(file(id))) {
            return Optional.empty();
        }
        try {
            return Optional.of(mapper.readValue(Files.readString(file(id)), RunTrace.class));
        } catch (IOException | RuntimeException e) {
            log.warn("Could not read trace {}: {}", id, e.getMessage());
            return Optional.empty();
        }
    }

    /** Compact mapper, shared with the tools so results sent to the model carry no whitespace. */
    public ObjectMapper mapper() {
        return mapper;
    }

    private Path file(UUID id) {
        return dir.resolve(id + ".json");
    }
}
