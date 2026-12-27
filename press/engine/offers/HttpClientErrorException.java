package press;

import java.util.Map;

/** A 4xx from transaction-service, the way Spring's RestClient reports it. */
public class HttpClientErrorException extends RuntimeException {
    public record Code(int value) {}

    /** The fields of the JSON reply, read the way the assistant reads them with Jackson. */
    public record Json(Map<String, String> fields, String text) {
        public Json path(String name) { return new Json(Map.of(), fields.get(name)); }
        public boolean isString() { return text != null; }
        public String asString() { return text; }
        public String asString(String other) { return text == null ? other : text; }
    }

    private final int status;
    private final Json body;

    public HttpClientErrorException(int status, Map<String, String> body) {
        this.status = status;
        this.body = new Json(body, null);
    }

    public Code getStatusCode() { return new Code(status); }
    public Json getResponseBodyAsByteArray() { return body; }
}
