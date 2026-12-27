package press;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;
import com.financeflow.transaction.model.Account;
import com.financeflow.transaction.model.Transaction;

/**
 * Power cut: what the bank still has after each try. The Java transfer runs to its end on a copy,
 * and this notes its writes in the order Hibernate sends them: a flush inserts both new rows, then
 * updates the accounts in the order they were locked. The disk then keeps only the writes that
 * were saved before the power went.
 */
class Power {
    private static class Write {
        final Transaction row;
        final boolean wallet;
        final BigDecimal balance;

        Write(Transaction row, boolean wallet, BigDecimal balance) {
            this.row = row;
            this.wallet = wallet;
            this.balance = balance;
        }

        String line() {
            String name = row == null ? (wallet ? "jo" : "cafe") : (wallet ? "out" : "in");
            return name + ":" + Machine.cents(balance);
        }
    }

    BigDecimal wallet;
    BigDecimal till = BigDecimal.valueOf(0, 2);
    final List<Transaction> rows = new ArrayList<>();
    private final List<Write> writes = new ArrayList<>();
    private BigDecimal sentWallet;
    private BigDecimal sentTill;

    private Power(int openingCents) {
        wallet = BigDecimal.valueOf(openingCents, 2);
    }

    void insert(Transaction row, boolean fromWallet) {
        writes.add(new Write(row, fromWallet, row.getBalanceAfter()));
    }

    // Jo's account has the lower id, so it is locked, loaded and updated first.
    void flush(Account jo, Account cafe) {
        if (jo.getBalance().compareTo(sentWallet) != 0) writes.add(new Write(null, true, jo.getBalance()));
        if (cafe.getBalance().compareTo(sentTill) != 0) writes.add(new Write(null, false, cafe.getBalance()));
        sentWallet = jo.getBalance();
        sentTill = cafe.getBalance();
    }

    // Lines: 0 Jo taps, 1 the bank looks everything up, then each write, then the save if it is one transaction.
    private String attempt(int amount, String key, boolean together, int cut) {
        writes.clear();
        sentWallet = wallet;
        sentTill = till;
        String reply = Machine.restarted(this).pay((key == null ? "_" : key) + amount);
        int last = 1 + writes.size() + (together && !writes.isEmpty() ? 1 : 0);
        boolean answered = cut < 0;
        int reached = answered ? last : Math.min(cut, last);
        int kept = together ? (reached == last ? writes.size() : 0) : Math.max(0, reached - 1);
        StringBuilder lines = new StringBuilder();
        for (int i = 0; i < writes.size(); i++) {
            Write write = writes.get(i);
            if (i > 0) lines.append(".");
            lines.append(write.line());
            if (i >= kept) continue;
            if (write.row != null) rows.add(write.row);
            else if (write.wallet) wallet = write.balance;
            else till = write.balance;
        }
        int out = 0;
        for (Transaction row : rows) if (row.getReferenceNumber().endsWith("-OUT")) out++;
        String[] parts = reply.split(",");
        return parts[0] + "," + parts[1] + "," + (parts.length > 5 ? parts[5] : "") + "," + (answered ? -1 : reached)
                + "," + lines + "," + Machine.cents(wallet) + "," + Machine.cents(till) + "," + out + "," + (rows.size() - out);
    }

    // Each digit is the last line written before the power went. Jo tries again until the bank answers.
    static String run(int openingCents, int amount, String key, boolean together, String cuts) {
        Power power = new Power(openingCents);
        StringBuilder output = new StringBuilder();
        for (int i = 0; i < cuts.length(); i++) {
            output.append(power.attempt(amount, key, together, cuts.charAt(i) - '0')).append(";");
        }
        return output.append(power.attempt(amount, key, together, -1)).toString();
    }
}
