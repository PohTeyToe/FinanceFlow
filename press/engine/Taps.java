package press;

import java.math.BigDecimal;

/**
 * Parts: Jo taps Pay twice with one key, and any of the three things that stop a double payment can be
 * missing. l is the lock each request takes on its key, r is the search for a receipt, k is the database's
 * rule that no two payments share a key. The Java transfer runs as it is and only gets other answers.
 */
class Taps {
    /** The database refuses the row. */
    private static class Taken extends RuntimeException {}

    private final String out;
    private final boolean together;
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
            BigDecimal wallet = bank.wallet.getBalance();
            BigDecimal till = bank.till.getBalance();
            try {
                output.append(bank.pay("A" + amount));
            } catch (Taken taken) {
                // Nothing of this payment was saved, the balances included.
                bank.wallet.setBalance(wallet);
                bank.till.setBalance(till);
                output.append("error,0,").append(Machine.cents(wallet)).append(",").append(Machine.cents(till))
                        .append(",").append(bank.rows.size()).append(",");
                taps.asking = true;
                output.append(";").append(bank.ask(amount));
            }
        }
        return output.toString();
    }
}
