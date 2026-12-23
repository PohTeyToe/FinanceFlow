package press;

/** java.time.Instant on the timeline's clock. */
public record Instant(long millis) {
    static long clock;

    public static Instant now() {
        return new Instant(clock);
    }

    public Instant plusMillis(long more) {
        return new Instant(millis + more);
    }

    public boolean isAfter(Instant other) {
        return millis > other.millis;
    }
}
