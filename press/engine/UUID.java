package press;

// TeaVM lacks java.util.UUID. The adapter uses only fixed numeric IDs.
public record UUID(long high, long low) implements Comparable<UUID> {
    @Override
    public int compareTo(UUID other) {
        int result = Long.compare(high, other.high);
        return result != 0 ? result : Long.compare(low, other.low);
    }
}
