package press;

import java.math.BigDecimal;

/**
 * Locks: Jo pays Sam while Sam pays Jo, one step at a time. The Java transfer stops before each account
 * lock and before it moves the money. It can't be paused halfway here, so each step runs it again from the
 * start with what it had already read, up to where it may go now. Nothing counts until it reaches the end.
 */
class Crossing {
    /** Thrown where a payment has to stop for now. */
    private static class Stop extends RuntimeException {}

    private static class Payment {
        final char name;
        final int amount;
        int turns;
        int waitsFor = -1;
        String receipt = "";
        BigDecimal[] read = new BigDecimal[2];

        Payment(char name, int amount) {
            this.name = name;
            this.amount = amount;
        }
    }

    // t: today, the lower account id first. o: before #9, the payer's own account first. n: no locks.
    private final char order;
    private final Payment jo;
    private final Payment sam;
    // Jo's account, then Sam's. What everyone can see, and whose payment holds the lock.
    private final BigDecimal[] saved = new BigDecimal[2];
    private final Payment[] holder = new Payment[2];
    private int receipts;
    // The payment running now, and how far it got this time.
    private Payment current;
    private int passed;
    private boolean[] asked;
    private boolean saving;

    private Crossing(int openingCents, int joCents, int samCents, char order) {
        this.order = order;
        jo = new Payment('j', joCents);
        sam = new Payment('s', samCents);
        saved[0] = saved[1] = BigDecimal.valueOf(openingCents, 2);
    }

    /** The service asks for an account. */
    void ask(Machine bank, UUID id) {
        if (order == 'o') {
            int own = current == jo ? 0 : 1;
            take(bank, own);
            take(bank, 1 - own);
        } else {
            take(bank, id.equals(bank.wallet.getId()) ? 0 : 1);
        }
    }

    private void take(Machine bank, int account) {
        if (asked[account]) return;
        asked[account] = true;
        pause();
        if (current.read[account] == null) {
            if (order != 'n') {
                if (holder[account] != null && holder[account] != current) {
                    current.waitsFor = account;
                    throw new Stop();
                }
                holder[account] = current;
            }
            current.read[account] = saved[account];
        }
        (account == 0 ? bank.wallet : bank.till).setBalance(current.read[account]);
    }

    /** The service has checked everything and starts to move the money. */
    void save() {
        if (saving) return;
        saving = true;
        pause();
    }

    private void pause() {
        if (++passed > current.turns) throw new Stop();
    }

    private void run(Payment payment) {
        current = payment;
        passed = 0;
        asked = new boolean[2];
        saving = false;
        payment.waitsFor = -1;
        Machine bank = Machine.crossing(this, Machine.cents(saved[0]), Machine.cents(saved[1]), receipts);
        String[] reply;
        try {
            reply = bank.cross(payment == jo, payment.amount).split(",");
        } catch (Stop stop) {
            return;
        }
        if (!reply[0].equals("paid")) throw new IllegalStateException(reply[0]);
        receipts++;
        payment.receipt = reply[1] + ":" + reply[5];
        saved[0] = bank.wallet.getBalance();
        saved[1] = bank.till.getBalance();
        release(payment);
    }

    private void release(Payment payment) {
        for (int i = 0; i < 2; i++) if (holder[i] == payment) holder[i] = null;
    }

    // l: it took its step. w: it has to wait. c: both waited for each other, so the database cancelled it. p: paid.
    private char step(Payment payment) {
        Payment other = payment == jo ? sam : jo;
        payment.turns++;
        run(payment);
        char event = payment.waitsFor >= 0 ? 'w' : payment.receipt.isEmpty() ? 'l' : 'p';
        if (event == 'w' && other.waitsFor >= 0) {
            // The first one to wait looked for a circle after a second and found none. This one finds it.
            payment.turns = 0;
            payment.waitsFor = -1;
            payment.read = new BigDecimal[2];
            release(payment);
            event = 'c';
        }
        // Whoever stood in line gets the lock as soon as it's free.
        if (other.waitsFor >= 0 && holder[other.waitsFor] == null) run(other);
        return event;
    }

    private String show(Payment p) {
        return "," + p.turns + "," + p.waitsFor + "," + p.receipt + "," + (p.read[0] == null ? "" : Machine.cents(p.read[0]))
                + "," + (p.read[1] == null ? "" : Machine.cents(p.read[1]));
    }

    private String show(int account) {
        return "," + Machine.cents(saved[account]) + "," + (holder[account] == null ? "" : holder[account].name);
    }

    // One letter per step: whose payment moves. A payment that's waiting or done has no step to take.
    static String run(int openingCents, int joCents, int samCents, String order, String tape) {
        Crossing crossing = new Crossing(openingCents, joCents, samCents, order.charAt(0));
        StringBuilder output = new StringBuilder();
        for (int i = 0; i < tape.length(); i++) {
            Payment payment = tape.charAt(i) == 'j' ? crossing.jo : crossing.sam;
            if (payment.waitsFor >= 0 || !payment.receipt.isEmpty()) continue;
            char event = crossing.step(payment);
            if (output.length() > 0) output.append(";");
            output.append(payment.name).append(",").append(event).append(crossing.show(0)).append(crossing.show(1))
                    .append(crossing.show(crossing.jo)).append(crossing.show(crossing.sam));
        }
        return output.toString();
    }
}
