package press;

/** A 4xx from transaction-service, the way Spring's RestClient reports it. */
public class HttpClientErrorException extends RuntimeException {
    public record Code(int value) {}

    private final int status;
    private final String body;

    public HttpClientErrorException(int status, String body) {
        this.status = status;
        this.body = body;
    }

    public Code getStatusCode() { return new Code(status); }
    public String getResponseBodyAsString() { return body; }
}
