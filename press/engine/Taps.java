package press;

import java.math.BigDecimal;

/**
 * Parts: Jo taps Pay twice with one key, and any of the three things that stop a double payment can be
 * missing. l is the lock each request takes on its key, r is the search for a receipt, k is the database's
 * rule that no two payments share a key. The Java transfer runs as it is and only gets other answers.
 *
 * <p>Tester sends other requests to the same banks. There c can be missing too, the look at what a used key
 * paid for. That bank goes by the key alone and answers as if the first request had come again.
 */
class Taps {
    /** The database refuses the row. */
    private static class Taken extends RuntimeException {}

    private final String out;
    private boolean together;
    private boolean asking;

    private Taps(String out, boolean together) {
        this.out = out;
        this.together = together;
    }

    /**
     * Whether the search can find a saved receipt. Without the lock, two taps at once have both searched
     * before either of them has saved. The app only asks afterwards.
     */
    boolean finds() {
        return !out.contains("r") && (asking || !(together && out.contains("l")));
    }

    void insert(boolean keyTaken) {
        if (keyTaken && !out.contains("k")) throw new Taken();
    }

    static String run(int openingCents, int amount, String out, boolean together) {
        Taps taps = new Taps(out, together);
        Machine bank = Machine.tapped(taps, openingCents);
        StringBuilder output = new StringBuilder();
        for (int i = 0; i < 2; i++) {
            if (i > 0) output.append(";");
            String reply = taps.pay(bank, "A" + amount);
            output.append(reply);
            if (reply.startsWith("error")) {
                taps.asking = true;
                output.append(";").append(bank.ask(amount));
            }
        }
        return output.toString();
    }

    /** Tester: these requests in this order. The first {@code atOnce} of them come at the same time. */
    static String send(int openingCents, String tape, String out, int atOnce) {
        Taps taps = new Taps(out, true);
        Machine bank = Machine.tapped(taps, openingCents);
        StringBuilder output = new StringBuilder();
        String[] requests = tape.split(",");
        for (int i = 0; i < requests.length; i++) {
            if (i > 0) output.append(";");
            taps.together = i < atOnce;
            output.append(taps.pay(bank, out.contains("c") ? bank.sameAsFirst(requests[i]) : requests[i]));
        }
        return output.toString();
    }

    private String pay(Machine bank, String entry) {
        BigDecimal wallet = bank.wallet.getBalance();
        BigDecimal till = bank.till.getBalance();
        try {
            return bank.pay(entry);
        } catch (Taken taken) {
            // Nothing of this payment was saved, the balances included.
            bank.wallet.setBalance(wallet);
            bank.till.setBalance(till);
            return "error,0," + Machine.cents(wallet) + "," + Machine.cents(till) + "," + bank.rows.size() + ",";
        }
    }
}
