package press;

/** The statuses AuthService and the assistant's confirm and reject reply with. */
public enum HttpStatus {
    OK(200), UNAUTHORIZED(401), NOT_FOUND(404), CONFLICT(409), GONE(410), UNPROCESSABLE_ENTITY(422),
    BAD_GATEWAY(502), SERVICE_UNAVAILABLE(503);

    private final int code;

    HttpStatus(int code) { this.code = code; }

    public int value() { return code; }
}
