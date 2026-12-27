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

    public Instant plus(Duration more) {
        return new Instant(millis + more.millis());
    }

    public Instant minus(Duration less) {
        return new Instant(millis - less.millis());
    }

    // The timeline has whole milliseconds, so there is nothing finer to cut.
    public Instant truncatedTo(ChronoUnit unit) {
        return this;
    }

    public boolean isAfter(Instant other) {
        return millis > other.millis;
    }

    public boolean isBefore(Instant other) {
        return millis < other.millis;
    }

    // Second thoughts starts at noon, the same made-up day as the assistant's own tests.
    @Override
    public String toString() {
        long minutes = millis / 60000;
        return "2026-12-01T" + (12 + minutes / 60) + ":" + (minutes % 60 < 10 ? "0" : "") + minutes % 60 + ":00Z";
    }
}
