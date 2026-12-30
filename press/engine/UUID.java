package press;

// TeaVM lacks java.util.UUID. The adapters use fixed IDs, and the receipt check reads them from text.
public record UUID(long high, long low) implements Comparable<UUID> {
    public static UUID fromString(String text) {
        String hex = text.replace("-", "");
        return new UUID(Long.parseUnsignedLong(hex.substring(0, 16), 16), Long.parseUnsignedLong(hex.substring(16), 16));
    }

    private static String hex(long half) {
        String digits = Long.toHexString(half);
        return "0".repeat(16 - digits.length()) + digits;
    }

    @Override
    public String toString() {
        String a = hex(high), b = hex(low);
        return a.substring(0, 8) + "-" + a.substring(8, 12) + "-" + a.substring(12) + "-" + b.substring(0, 4) + "-" + b.substring(4);
    }

    @Override
    public int compareTo(UUID other) {
        int result = Long.compare(high, other.high);
        return result != 0 ? result : Long.compare(low, other.low);
    }
}
